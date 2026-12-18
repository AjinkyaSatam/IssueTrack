import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { AppModule, configure } from '../dist/app';
import { Db } from '../dist/db';
import { Mail } from '../dist/mail';
import { Security } from '../dist/security';
import { csvCell } from '../dist/reports';
import { tokenHash } from '../dist/recovery';

test('CSV cells neutralize formulas and preserve quotes/newlines', () => {
  for (const value of ['=SUM(1,1)', '+cmd', '-2+3', '@SUM(A1)', '\t=1+1', ' \n=1+1']) assert.ok(csvCell(value).startsWith('"\''));
  assert.equal(csvCell('plain'), '"plain"');
  assert.equal(csvCell('a,"b"\nc'), '"a,""b""\nc"');
});

test('Reports, password recovery, email invitations and SMTP delivery', { skip: process.env.TEST_DATABASE !== '1' }, async t => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  process.env.JWT_SECRET ??= 'test-only-secret-with-at-least-32-characters';
  process.env.MAIL_WORKER_DISABLED = '1';
  const app = await NestFactory.create(AppModule, { logger: false }); configure(app); await app.init();
  const db = app.get(Db); const mail = app.get(Mail); const server = app.getHttpServer();
  const suffix = randomUUID(); const password = 'test-password-original-123';
  const emails: string[] = []; const workspaces: string[] = []; const jobs: string[] = [];
  const auth = (token: string) => ({ Authorization: 'Bearer ' + token });
  async function account(name: string, email = name + '-' + suffix + '@example.test') {
    emails.push(email);
    const r = await request(server).post('/api/auth/register').send({ name, email, password }).expect(201);
    return { ...r.body.user, token: r.body.token };
  }
  async function latestMail(email: string, action: string) {
    const pending = await db.mailJob.findMany({ where: { sentAt: null } });
    jobs.push(...pending.map(j => j.id));
    await mail.flush();
    const response = await fetch('http://127.0.0.1:8025/api/v1/messages?limit=100');
    assert.ok(response.ok, 'Mailpit must be running for integration tests.');
    const data = await response.json() as { messages: { ID: string; To: { Address: string }[] }[] };
    for (const item of data.messages) {
      if (!item.To.some(to => to.Address === email)) continue;
      const detail = await (await fetch('http://127.0.0.1:8025/api/v1/message/' + item.ID)).json() as { Text: string };
      const token = detail.Text.match(new RegExp('#' + action + '=([a-f0-9]{64})'))?.[1];
      if (token) { assert.ok(pending.every(j => !j.payload?.includes(token)), 'Queued links must be encrypted.'); return token; }
    }
    throw new Error('Expected email link was not delivered to Mailpit.');
  }
  try {
    const owner = await account('Owner'); const member = await account('Member'); const viewer = await account('Viewer'); const outsider = await account('Outsider');
    const ws = await request(server).post('/api/workspaces').set(auth(owner.token)).send({ name: 'Reports and invitations' }).expect(201); workspaces.push(ws.body.id);
    const base = '/api/workspaces/' + ws.body.id;
    await request(server).post(base + '/members').set(auth(owner.token)).send({ email: member.email, role: 'MEMBER' }).expect(201);
    await request(server).post(base + '/members').set(auth(owner.token)).send({ email: viewer.email, role: 'VIEWER' }).expect(201);
    const p = await request(server).post(base + '/projects').set(auth(owner.token)).send({ name: 'Customer platform', key: 'WEB' }).expect(201);
    const issueUrl = '/api/projects/' + p.body.id + '/issues'; const reportUrl = '/api/projects/' + p.body.id + '/reports';
    await request(server).post(issueUrl).set(auth(owner.token)).send({ title: '=SUM(1,1)', description: 'A report with commas, "quotes", and café.\n' + 'Detailed progress notes for the release. '.repeat(240), status: 'DONE', priority: 'HIGH', assigneeId: member.id }).expect(201);
    await request(server).post(issueUrl).set(auth(member.token)).send({ title: 'Open task', status: 'TODO', priority: 'LOW' }).expect(201);
    await t.test('reports obey permissions and filters, escape formulas, and generate multi-page PDFs', async () => {
      await request(server).get(reportUrl + '/csv').expect(401);
      await request(server).get(reportUrl + '/pdf').set(auth(outsider.token)).expect(404);
      await request(server).get(reportUrl + '/csv?priority=INVALID').set(auth(owner.token)).expect(400);
      const csv = await request(server).get(reportUrl + '/csv?priority=HIGH').set(auth(viewer.token)).expect(200);
      assert.match(csv.headers['content-type'], /text\/csv/); assert.match(csv.headers['content-disposition'], /attachment/);
      assert.ok(csv.text.includes('"\'=SUM(1,1)"')); assert.ok(csv.text.includes('café')); assert.ok(!csv.text.includes('Open task'));
      const filtered = await request(server).get(reportUrl + '/csv?q=WEB-2').set(auth(member.token)).expect(200);
      assert.ok(filtered.text.includes('Open task')); assert.ok(!filtered.text.includes('=SUM'));
      const pdf = await request(server).get(reportUrl + '/pdf').set(auth(owner.token)).expect(200);
      assert.ok(Buffer.isBuffer(pdf.body)); assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
      assert.ok((pdf.body.toString('latin1').match(/\/Type \/Page\b/g) || []).length > 1);
      await mkdir('../../artifacts/reports', { recursive: true }); await writeFile('../../artifacts/reports/project-report.pdf', pdf.body);
      const empty = await request(server).get(reportUrl + '/pdf?q=does-not-exist').set(auth(viewer.token)).expect(200);
      assert.equal((empty.body.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1, 'Footers must not create blank pages.');
      await writeFile('../../artifacts/reports/empty-report.pdf', empty.body);
    });
    await t.test('invitations deliver by email, require the recipient, and support resend and one-time acceptance', async () => {
      const email = 'invited-' + suffix + '@example.test';
      await request(server).post(base + '/invitations').set(auth(member.token)).send({ email, role: 'MEMBER' }).expect(403);
      await request(server).get(base + '/invitations').set(auth(viewer.token)).expect(403);
      await request(server).post(base + '/invitations').set(auth(outsider.token)).send({ email, role: 'MEMBER' }).expect(404);
      const invited = await request(server).post(base + '/invitations').set(auth(owner.token)).send({ email, role: 'MEMBER' }).expect(201);
      assert.equal(invited.body.token, undefined);
      const first = await latestMail(email, 'invite');
      const recipient = await account('New user', email);
      const incoming = '/api/invitations/incoming';
      const verified = async (id: string) => auth((await app.get(Security).session(
        await db.user.findUniqueOrThrow({ where: { id } }), 'email-code'
      )).token);
      const recipientAuth = await verified(recipient.id);
      await request(server).get(incoming).set(auth(recipient.token)).expect(200, { count: 1, items: [] });
      const joinPath = async () => {
        const { body } = await request(server).get(incoming).set(recipientAuth).expect(200);
        assert.equal(body.count, 1);
        assert.equal(body.items[0].workspace.name, 'Reports and invitations');
        return incoming + '/' + body.items[0].id + '/' + body.items[0].mailId + '/accept';
      };
      const stale = await joinPath();
      await request(server).post(base + '/invitations').set(auth(owner.token)).send({ email, role: 'MEMBER' }).expect(201);
      const second = await latestMail(email, 'invite'); assert.notEqual(first, second);
      const join = await joinPath();
      await request(server).post(stale).set(recipientAuth).expect(400);
      await request(server).post(join).set(auth(recipient.token)).expect(403);
      await request(server).post(join).set(await verified(outsider.id)).expect(403);
      await request(server).post('/api/invitations/accept').set(auth(recipient.token)).send({ token: first }).expect(400);
      await request(server).post('/api/invitations/accept').set(auth(outsider.token)).send({ token: second }).expect(403);
      await request(server).post(join).set(recipientAuth).expect(201);
      await request(server).post(join).set(recipientAuth).expect(400);
      await request(server).get(incoming).set(recipientAuth).expect(200, { count: 0, items: [] });
      await request(server).get(base + '/projects').set(auth(recipient.token)).expect(200);
      await request(server).post('/api/invitations/accept').set(auth(recipient.token)).send({ token: second }).expect(400);
      await request(server).post(base + '/invitations').set(auth(owner.token)).send({ email: outsider.email, role: 'ADMIN' }).expect(201);
      const preserve = await latestMail(outsider.email, 'invite');
      await request(server).post(base + '/members').set(auth(owner.token)).send({ email: outsider.email, role: 'VIEWER' }).expect(201);
      await request(server).post('/api/invitations/accept').set(auth(outsider.token)).send({ token: preserve }).expect(201);
      assert.equal((await db.membership.findUniqueOrThrow({ where: { userId_workspaceId: { userId: outsider.id, workspaceId: ws.body.id } } })).role, 'VIEWER');
    });
    await t.test('revoked or expired invitations cannot be used; admins cannot invite admins', async () => {
      const email = 'revoked-' + suffix + '@example.test';
      await request(server).post(base + '/members').set(auth(owner.token)).send({ email: member.email, role: 'ADMIN' }).expect(201);
      await request(server).post(base + '/invitations').set(auth(member.token)).send({ email, role: 'ADMIN' }).expect(403);
      await request(server).post(base + '/invitations').set(auth(owner.token)).send({ email, role: 'VIEWER' }).expect(201);
      const revoked = await latestMail(email, 'invite');
      const record = await db.invitation.findUniqueOrThrow({ where: { tokenHash: tokenHash(revoked) } });
      await request(server).delete(base + '/invitations/' + record.id).set(auth(owner.token)).expect(200);
      await request(server).post('/api/invitations/accept').set(auth(owner.token)).send({ token: revoked }).expect(400);
      await request(server).post(base + '/invitations').set(auth(owner.token)).send({ email, role: 'VIEWER' }).expect(201);
      const expired = await latestMail(email, 'invite');
      await db.invitation.update({ where: { tokenHash: tokenHash(expired) }, data: { expiresAt: new Date(0) } });
      await request(server).post('/api/invitations/accept').set(auth(owner.token)).send({ token: expired }).expect(400);
      const adminEmail = 'pending-admin-' + suffix + '@example.test';
      await request(server).post(base + '/invitations').set(auth(owner.token)).send({ email: adminEmail, role: 'ADMIN' }).expect(201);
      await request(server).post(base + '/invitations').set(auth(member.token)).send({ email: adminEmail, role: 'MEMBER' }).expect(403);
      const recipient = await account('Admin invitee', adminEmail);
      const token = await latestMail(adminEmail, 'invite');
      await db.membership.update({ where: { userId_workspaceId: { userId: owner.id, workspaceId: ws.body.id } }, data: { role: 'MEMBER' } });
      await request(server).post('/api/invitations/accept').set(auth(recipient.token)).send({ token }).expect(400);
      assert.equal(await db.membership.count({ where: { userId: recipient.id, workspaceId: ws.body.id } }), 0);
      await db.membership.update({ where: { userId_workspaceId: { userId: owner.id, workspaceId: ws.body.id } }, data: { role: 'OWNER' } });
    });
    await t.test('profile edits validate the name and rotate the session after a password change', async () => {
      const headers = auth(viewer.token);
      await request(server).patch('/api/auth/me').send({ name: 'Changed' }).expect(401);
      await request(server).patch('/api/auth/me').set(headers).send({ name: '   ' }).expect(400);
      const profile = await request(server).patch('/api/auth/me').set(headers).send({ name: ' Updated Viewer ' }).expect(200);
      assert.deepEqual(profile.body, { id: viewer.id, email: viewer.email, name: 'Updated Viewer' });
      const change = (currentPassword: string, newPassword: string) =>
        request(server).post('/api/auth/change-password').set(headers).send({ currentPassword, newPassword });
      const next = 'unique-test-password-5145';
      await change('wrong-password', next).expect(400);
      await change(password, password).expect(400);
      await change(password, 'short').expect(400);
      const result = await change(password, next).expect(201);
      await request(server).get('/api/auth/me').set(headers).expect(401);
      await request(server).get('/api/auth/me').set(auth(result.body.token)).expect(200, profile.body);
      await request(server).post('/api/auth/login').send({ email: viewer.email, password }).expect(401);
      await request(server).post('/api/auth/login').send({ email: viewer.email, password: next }).expect(201);
    });
    await t.test('previously issued reset links remain one-use, expire and revoke sessions', async () => {
      const first=tokenHash(randomUUID()),second=tokenHash(randomUUID()),third=tokenHash(randomUUID());
      await db.passwordReset.create({data:{userId:owner.id,tokenHash:tokenHash(second),expiresAt:new Date(Date.now()+60000)}});
      const next = 'new-test-password-after-reset-123';
      await request(server).post('/api/auth/reset-password').send({ token: first, password: next }).expect(400);
      await db.passwordReset.update({ where: { userId: owner.id }, data: { expiresAt: new Date(0) } });
      await request(server).post('/api/auth/reset-password').send({ token: second, password: next }).expect(400);
      await db.passwordReset.update({where:{userId:owner.id},data:{tokenHash:tokenHash(third),expiresAt:new Date(Date.now()+60000)}});
      const results = await Promise.all([0, 1].map(() => request(server).post('/api/auth/reset-password').send({ token: third, password: next })));
      assert.deepEqual(results.map(r => r.status).sort(), [201, 400]);
      await request(server).get('/api/auth/me').set(auth(owner.token)).expect(401);
      await request(server).post('/api/auth/login').send({ email: owner.email, password }).expect(401);
      const login = await request(server).post('/api/auth/login').send({ email: owner.email, password: next }).expect(201);
      await request(server).get('/api/auth/me').set(auth(login.body.token)).expect(200);
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: owner.id } })).tokenVersion, 1);
    });
  } finally {
    const pending = await db.mailJob.findMany({ where: { sentAt: null } }); jobs.push(...pending.map(j => j.id));
    await db.mailJob.deleteMany({ where: { id: { in: jobs } } });
    await db.workspace.deleteMany({ where: { id: { in: workspaces } } });
    await db.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  }
});
