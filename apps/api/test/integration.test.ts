import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { AppModule, configure } from '../dist/app';
import { Db } from '../dist/db';
import { Mail } from '../dist/mail';

test('PostgreSQL API: authentication, tenancy, roles, issue lifecycle, concurrency', { skip: process.env.TEST_DATABASE !== '1' }, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.match(url.pathname, /_test$/, 'Integration tests require a database whose name ends with _test.');
  process.env.JWT_SECRET ??= 'test-only-secret-with-at-least-32-characters';
  const app = await NestFactory.create(AppModule, { logger: false });
  configure(app);
  await app.init();
  const server = app.getHttpServer();
  const db = app.get(Db);
  const mail=app.get(Mail), jobs:string[]=[], enqueue=mail.enqueue.bind(mail);
  mail.enqueue=async(tx,message)=>{const job=await enqueue(tx,message);jobs.push(job.id);return job;};
  const suffix = randomUUID();
  const password = 'a-strong-test-password-123';
  const emails: string[] = [];
  const workspaceIds: string[] = [];
  async function account(name: string) {
    const email = name.toLowerCase() + '-' + suffix + '@example.com'; emails.push(email);
    const result = await request(server).post('/api/auth/register').send({ email, name, password }).expect(201);
    assert.equal(result.body.user.passwordHash, undefined);
    return { ...result.body.user, token: result.body.token };
  }
  const auth = (token: string) => ({ Authorization: 'Bearer ' + token });
  try {
    const owner = await account('Owner');
    const member = await account('Member');
    const viewer = await account('Viewer');
    const outsider = await account('Outsider');
    await t.test('health, sessions, duplicate accounts, malformed data', async () => {
      await request(server).get('/api/health').expect(200);
      await request(server).get('/api/workspaces').expect(401);
      await request(server).get('/api/workspaces').set(auth('forged')).expect(401);
      await request(server).post('/api/auth/login').send({ email: owner.email, password: 'incorrect-password' }).expect(401);
      await request(server).post('/api/auth/login').send({ email: owner.email.toUpperCase(), password }).expect(201);
      await request(server).post('/api/auth/register').send({ email: owner.email, name: 'Duplicate', password }).expect(409);
      await request(server).post('/api/auth/register').send({ email: 'bad', password: 'short', name: 'X' }).expect(400);
    });
    const ws = await request(server).post('/api/workspaces').set(auth(owner.token)).send({ name: 'Integration workspace' }).expect(201);
    workspaceIds.push(ws.body.id);
    const ws2 = await request(server).post('/api/workspaces').set(auth(outsider.token)).send({ name: 'Private workspace' }).expect(201);
    workspaceIds.push(ws2.body.id);
    const base = '/api/workspaces/' + ws.body.id;
    await request(server).post(base + '/members').set(auth(owner.token)).send({ email: member.email, role: 'MEMBER' }).expect(201);
    await request(server).post(base + '/members').set(auth(owner.token)).send({ email: viewer.email, role: 'VIEWER' }).expect(201);
    const project = await request(server).post(base + '/projects').set(auth(owner.token)).send({ name: 'Platform', key: 'APP' }).expect(201);
    const projectUrl = '/api/projects/' + project.body.id + '/issues';
    await t.test('workspace isolation and role boundaries', async () => {
      await request(server).get(base + '/projects').set(auth(outsider.token)).expect(404);
      await request(server).get(projectUrl).set(auth(outsider.token)).expect(404);
      const visible = await request(server).get('/api/workspaces').set(auth(member.token)).expect(200);
      assert.equal(visible.body.length, 1);
      await request(server).post(base + '/projects').set(auth(member.token)).send({ name: 'Nope', key: 'NO' }).expect(403);
      await request(server).post(base + '/members').set(auth(member.token)).send({ email: outsider.email, role: 'ADMIN' }).expect(403);
      await request(server).post(base + '/members').set(auth(owner.token)).send({ email: outsider.email, role: 'OWNER' }).expect(400);
      await request(server).post(base + '/members').set(auth(owner.token)).send({ email: owner.email, role: 'MEMBER' }).expect(400);
      await request(server).delete(base + '/members/' + owner.id).set(auth(owner.token)).expect(400);
      await request(server).post(projectUrl).set(auth(viewer.token)).send({ title: 'Denied' }).expect(403);
      await request(server).post(projectUrl).set(auth(member.token)).send({ title: '   ' }).expect(400);
      await request(server).post(projectUrl).set(auth(member.token)).send({ title: 'No outsider assignment', assigneeId: outsider.id }).expect(400);
      await request(server).post(base + '/projects').set(auth(owner.token)).send({ name: 'Duplicate', key: 'APP' }).expect(409);
    });
    let issueId = '';
    await t.test('issue CRUD, assignments, comments, and concurrent numbering', async () => {
      const results = await Promise.all(Array.from({ length: 5 }, (_, index) =>
        request(server).post(projectUrl).set(auth(member.token)).send({ title: 'Issue ' + index, assigneeId: member.id }).expect(201)));
      assert.equal(new Set(results.map(r => r.body.number)).size, 5);
      issueId = results[0]!.body.id;
      const issueUrl = '/api/issues/' + issueId;
      await request(server).patch(issueUrl).set(auth(viewer.token)).send({ status: 'DONE' }).expect(403);
      await request(server).patch(issueUrl).set(auth(outsider.token)).send({ status: 'DONE' }).expect(404);
      await request(server).patch(issueUrl).set(auth(member.token)).send({ priority: 'INVALID' }).expect(400);
      await request(server).patch(issueUrl).set(auth(member.token)).send({ title: null }).expect(400);
      await request(server).patch(issueUrl).set(auth(member.token)).send({ status: null }).expect(400);
      await request(server).patch(issueUrl).set(auth(member.token)).send({ reporterId: outsider.id }).expect(400);
      const updated = await request(server).patch(issueUrl).set(auth(member.token)).send({ status: 'DONE', priority: 'HIGH', assigneeId: null }).expect(200);
      assert.equal(updated.body.status, 'DONE'); assert.equal(updated.body.assigneeId, null);
      await request(server).post(issueUrl + '/comments').set(auth(viewer.token)).send({ body: 'Denied' }).expect(403);
      await request(server).post(issueUrl + '/comments').set(auth(member.token)).send({ body: 'Context for the team' }).expect(201);
      const comments = await request(server).get(issueUrl + '/comments').set(auth(viewer.token)).expect(200);
      assert.equal(comments.body.length, 1);
      assert.equal(comments.body[0].author.passwordHash, undefined);
      await request(server).get(issueUrl + '/comments').set(auth(outsider.token)).expect(404);
      await request(server).delete(issueUrl).set(auth(member.token)).expect(403);
      await request(server).delete(issueUrl).set(auth(owner.token)).expect(200);
      assert.equal(await db.comment.count({ where: { issueId } }), 0);
    });
    await t.test('member removal clears assignments and immediately revokes access', async () => {
      await request(server).delete(base + '/members/' + member.id).set(auth(owner.token)).expect(200);
      await request(server).get(projectUrl).set(auth(member.token)).expect(404);
      const remaining = await request(server).get(projectUrl).set(auth(owner.token)).expect(200);
      assert.ok(remaining.body.every((issue: { assigneeId: string | null }) => issue.assigneeId === null));
    });
  } finally {
    await db.mailJob.deleteMany({where:{id:{in:jobs}}});
    await db.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
    await db.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  }
});
