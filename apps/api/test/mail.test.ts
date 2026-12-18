import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Mail } from '../dist/mail';
import { Db } from '../dist/db';

test('Resend delivery uses HTTPS, a stable idempotency key, encrypted persistence, and retry on failure', async () => {
  const previous = { ...process.env };
  Object.assign(process.env, { JWT_SECRET: 'mail-test-secret-at-least-32-characters', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'test-api-key', MAIL_FROM: 'IssueTrack <test@example.test>', APP_URL: 'https://app.example.test' });
  let job: any;
  const tx = { mailJob: { create: async ({ data }: any) => job = { id: 'test-mail-id', createdAt: new Date(), attempts: 0, nextAttemptAt: new Date(0), lockedUntil: new Date(0), sentAt: null, failedAt: null, ...data } } };
  const db = { passwordReset: { findFirst: async () => null }, mailJob: {
    findMany: async () => job && !job.sentAt && !job.failedAt && job.nextAttemptAt <= new Date() ? [structuredClone(job)] : [],
    updateMany: async ({ where }: any) => where.id ? { count: 1 } : { count: 0 },
    update: async ({ data }: any) => { Object.assign(job, data); return job; }, deleteMany: async () => ({ count: 0 }),
  } } as unknown as Db;
  const mail = new Mail(db);
  try {
    const link = mail.link('reset', 'a'.repeat(64));
    await mail.enqueue(tx as any, { to: 'person@example.test', subject: 'Reset', text: link });
    assert.ok(!job.payload.includes(link)); assert.ok(!job.payload.includes('person@example.test'));
    let calls = 0;
    mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      calls++; assert.equal(url, 'https://api.resend.com/emails');
      assert.equal((options.headers as Record<string, string>)['Idempotency-Key'], 'test-mail-id');
      assert.equal((options.headers as Record<string, string>).Authorization, 'Bearer test-api-key');
      assert.deepEqual(JSON.parse(options.body as string).to, ['person@example.test']);
      return new Response('{}', { status: calls === 1 ? 503 : 200 });
    });
    await mail.flush(); assert.equal(job.sentAt, null); assert.ok(job.payload); assert.ok(job.nextAttemptAt > new Date());
    job.nextAttemptAt = new Date(0); await mail.flush();
    assert.equal(calls, 2); assert.ok(job.sentAt); assert.equal(job.payload, null);
    await mail.enqueue(tx as any, { to: 'person@example.test', subject: 'Obsolete reset', text: link, action: { kind: 'reset', tokenHash: 'a'.repeat(64) } });
    await mail.flush(); assert.equal(calls, 2, 'An invalidated reset must never be sent.');
    assert.ok(job.failedAt); assert.equal(job.payload, null);
    process.env.NODE_ENV = 'production'; process.env.APP_URL = 'http://app.example.test';
    assert.throws(() => mail.ensureConfigured(), /HTTPS/);
    process.env.APP_URL = 'https://app.example.test'; delete process.env.RESEND_API_KEY;
    assert.throws(() => mail.ensureConfigured(), /not configured/);
  } finally { mock.restoreAll(); for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]; Object.assign(process.env, previous); }
});
