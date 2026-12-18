import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GoogleIdentity } from '../dist/google';

test('Google verification enforces audience, nonce, verified email and provider failures', async () => {
  const previous = process.env.GOOGLE_CLIENT_ID;
  process.env.GOOGLE_CLIENT_ID = 'unit-test.apps.googleusercontent.com';
  const identity = new GoogleIdentity();
  let payload: any = { sub:'subject', email:'person@gmail.com', email_verified:true, nonce:'expected-nonce' };
  // Stub only Google's cryptographic verifier; exercise our actual claim validation.
  (identity as any).client.verifyIdToken = async (options: any) => {
    assert.equal(options.audience, process.env.GOOGLE_CLIENT_ID);
    assert.equal(options.idToken, 'provider-credential');
    return { getPayload: () => payload };
  };
  try {
    assert.equal((await identity.verify('provider-credential','expected-nonce')).authoritative,true);
    await assert.rejects(identity.verify('provider-credential','wrong-nonce'), /Google verification failed/);
    payload.email_verified = false;
    await assert.rejects(identity.verify('provider-credential','expected-nonce'), /Google verification failed/);
    payload = { ...payload, email_verified:true, email:'person@example.test' };
    assert.equal((await identity.verify('provider-credential','expected-nonce')).authoritative,false);
    payload.hd = 'example.test';
    assert.equal((await identity.verify('provider-credential','expected-nonce')).authoritative,true);
    delete payload.sub;
    await assert.rejects(identity.verify('provider-credential','expected-nonce'), /Google verification failed/);
    (identity as any).client.verifyIdToken = async () => { throw new Error('Untrusted signature'); };
    await assert.rejects(identity.verify('provider-credential','expected-nonce'), /Google verification failed/);
  } finally {
    if (previous === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = previous;
  }
});
