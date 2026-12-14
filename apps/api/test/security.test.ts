import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { hashPassword, verifyPassword } from '../dist/password';
import { Access } from '../dist/access';
import { IssueDto, MemberDto, RegisterDto } from '../dist/dto';
import { Db } from '../dist/db';

test('passwords are salted and verified without storing plaintext', async () => {
  const password = 'a-long-test-password-123';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.ok(!first.includes(password));
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('incorrect password', first), false);
  assert.equal(await verifyPassword(password, 'scrypt:invalid:bad'), false);
});
test('workspace access denies outsiders, read-only writes, and member management', async () => {
  for (const [role, read, write, manage] of [
    [null, false, false, false], ['VIEWER', true, false, false],
    ['MEMBER', true, true, false], ['ADMIN', true, true, true], ['OWNER', true, true, true],
  ] as const) {
    const db = { membership: { findUnique: async () => role ? { role } : null } } as unknown as Db;
    const access = new Access(db);
    for (const [action, allowed] of [['read', read], ['write', write], ['manage', manage]] as const) {
      if (allowed) await access.workspace('user', 'workspace', action);
      else await assert.rejects(() => access.workspace('user', 'workspace', action));
    }
  }
});
test('DTO validation blocks blank titles, invalid enums, extra fields, and role escalation', async () => {
  const checks = [
    plainToInstance(IssueDto, { title: '   ' }),
    plainToInstance(IssueDto, { title: 'Valid', priority: 'HIGHEST' }),
    plainToInstance(MemberDto, { email: 'person@example.com', role: 'OWNER' }),
    plainToInstance(RegisterDto, { name: 'Alex', email: 'wrong', password: 'short' }),
    plainToInstance(IssueDto, { title: 'Valid', reporterId: 'forged' }),
    plainToInstance(IssueDto, { title: null }),
  ];
  for (const dto of checks) assert.ok((await validate(dto, { whitelist: true, forbidNonWhitelisted: true })).length > 0);
  assert.equal((await validate(plainToInstance(IssueDto, { title: 'A real issue', assigneeId: null }))).length, 0);
});
