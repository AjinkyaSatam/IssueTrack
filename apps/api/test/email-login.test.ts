import 'reflect-metadata';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {generateSync} from 'otplib';
import {NestFactory} from '@nestjs/core';
import request from 'supertest';
import {AppModule,configure} from '../dist/app';
import {Db} from '../dist/db';
import {Mail} from '../dist/mail';
import {Recovery} from '../dist/recovery';

test('Email sign-in notifications and one-time email login', {skip:process.env.TEST_DATABASE!=='1'}, async t=>{
  assert.match(new URL(process.env.DATABASE_URL!).pathname,/_test$/);
  process.env.JWT_SECRET??='test-only-secret-at-least-32-characters';
  process.env.MAIL_WORKER_DISABLED='1';
  const app=await NestFactory.create(AppModule,{logger:false});configure(app);await app.init();
  const db=app.get(Db),mail=app.get(Mail),recovery=app.get(Recovery),server=app.getHttpServer();
  const email='email-login-'+randomUUID()+'@example.test',password='Original-email-login-password-123',jobs:string[]=[];
  const enqueue=mail.enqueue.bind(mail);
  mail.enqueue=async(tx,message)=>{const job=await enqueue(tx,message);jobs.push(job.id);return job;};
  const messages=async(subject:string)=>{
    await mail.flush();
    const response=await fetch('http://127.0.0.1:8025/api/v1/messages?limit=100');assert.ok(response.ok);
    const data=await response.json() as {messages:{ID:string;Subject:string;To:{Address:string}[]}[]};
    const matching=data.messages.filter(m=>m.Subject===subject&&m.To.some(to=>to.Address===email));
    return Promise.all(matching.map(async m=>(await (await fetch('http://127.0.0.1:8025/api/v1/message/'+m.ID)).json()) as {Text:string}));
  };
  const latestCode=async()=>{
    const delivered=await messages('Your IssueTrack sign-in code');
    const code=delivered[0]?.Text.replace(/\r\n/g,'\n').match(/\n(\d{6})\n/)?.[1];assert.ok(code,'Code must arrive through real SMTP in Mailpit.');return code;
  };
  const fresh=async()=>{
    await db.emailLoginCode.updateMany({where:{user:{email}},data:{requestedAt:new Date(0)}});
    await recovery.forgot(email);return latestCode();
  };
  const verify=(code:string)=>recovery.verifyCode({email,code});
  const wrong=(code:string)=>String((Number(code)+1)%1000000).padStart(6,'0');
  try {
    const account=await request(server).post('/api/auth/register').send({email,name:'Email demo',password}).expect(201);
    const userId=account.body.user.id;
    const originalHash=(await db.user.findUniqueOrThrow({where:{id:userId}})).passwordHash;
    await t.test('password login delivers a notification; failed login never queues one',async()=>{
      const initial=await messages('New sign-in to IssueTrack');assert.equal(initial.length,1);
      const count=jobs.length;
      await request(server).post('/api/auth/login').send({email,password:'Incorrect-password-123'}).expect(401);
      assert.equal(jobs.length,count);
      await request(server).post('/api/auth/login').send({email,password}).expect(201);
      const notices=await messages('New sign-in to IssueTrack');assert.equal(notices.length,2);
      assert.match(notices[0]!.Text,/You signed in/);assert.match(notices[0]!.Text,/Sign-in method: Password/);
    });
    await t.test('forgot password sends a code, hides account existence, enforces cooldown and signs in once',async()=>{
      const unknown=await request(server).post('/api/auth/forgot-password').send({email:'missing-'+email}).expect(201);
      const known=await request(server).post('/api/auth/forgot-password').send({email:email.toUpperCase()}).expect(201);
      assert.deepEqual(known.body,unknown.body);assert.equal(known.body.code,undefined);
      const code=await latestCode(),record=await db.emailLoginCode.findUniqueOrThrow({where:{userId}});
      assert.notEqual(record.codeHash,code);assert.equal(record.codeHash.length,64);
      const queued=jobs.length;
      const resent=await request(server).post('/api/auth/forgot-password').send({email}).expect(201);
      assert.deepEqual(resent.body,known.body);assert.equal(jobs.length,queued);
      assert.equal((await db.emailLoginCode.findUniqueOrThrow({where:{userId}})).challenge,record.challenge);
      await request(server).post('/api/auth/verify-email-code').send({email,code:wrong(code)}).expect(401);
      await request(server).post('/api/auth/verify-email-code').send({email,code:'abc123'}).expect(400);
      const login=await request(server).post('/api/auth/verify-email-code').send({email,code}).expect(201);
      assert.ok(login.body.token);assert.equal(login.body.user.id,userId);
      await request(server).get('/api/auth/me').set('Authorization','Bearer '+login.body.token).expect(200);
      await request(server).post('/api/auth/verify-email-code').send({email,code}).expect(401);
      assert.equal((await db.user.findUniqueOrThrow({where:{id:userId}})).passwordHash,originalHash);
      assert.match((await messages('New sign-in to IssueTrack'))[0]!.Text,/Sign-in method: Email code/);
    });
    await t.test('expired, superseded and concurrently reused codes cannot authenticate',async()=>{
      const first=await fresh();
      await db.emailLoginCode.update({where:{userId},data:{expiresAt:new Date(0)}});
      await assert.rejects(verify(first),/incorrect or expired/);
      const second=await fresh();
      if(first!==second)await assert.rejects(verify(first),/incorrect or expired/);
      const results=await Promise.allSettled([verify(second),verify(second)]);
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal(results.filter(r=>r.status==='rejected').length,1);
    });
    await t.test('five failures lock the code; immediate resends cannot reset attempts',async()=>{
      const code=await fresh();
      for(let i=0;i<5;i++)await assert.rejects(verify(wrong(code)),/incorrect or expired/);
      await assert.rejects(verify(code),/incorrect or expired/);
      await recovery.forgot(email);
      assert.equal((await db.emailLoginCode.findUniqueOrThrow({where:{userId}})).attempts,5);
      await assert.rejects(verify(code),/incorrect or expired/);
      const next=await fresh();assert.ok('token' in await verify(next));
    });
    await t.test('superseded queued codes are discarded before delivery',async()=>{
      await db.emailLoginCode.update({where:{userId},data:{requestedAt:new Date(0)}});
      await recovery.forgot(email);const obsoleteJob=jobs.at(-1)!;
      await db.emailLoginCode.update({where:{userId},data:{requestedAt:new Date(0)}});
      await recovery.forgot(email);await mail.flush();
      const old=await db.mailJob.findUniqueOrThrow({where:{id:obsoleteJob}});
      assert.ok(old.failedAt);assert.equal(old.sentAt,null);assert.equal(old.payload,null);
    });
    await t.test('email codes preserve enrolled MFA and notify only after full verification',async()=>{
      const auth={Authorization:'Bearer '+account.body.token};
      const setup=await request(server).post('/api/auth/mfa/setup').set(auth).send({password}).expect(201);
      const enabled=await request(server).post('/api/auth/mfa/enable').set(auth).send({password,code:generateSync({secret:setup.body.secret})}).expect(201);
      const code=await fresh(),count=jobs.length;
      const login=await request(server).post('/api/auth/verify-email-code').send({email,code}).expect(201);
      assert.equal(login.body.mfaRequired,true);assert.equal(login.body.token,undefined);assert.equal(jobs.length,count);
      await request(server).post('/api/auth/mfa/verify').send({challenge:login.body.challenge,code:enabled.body.recoveryCodes[0]}).expect(201);
      assert.equal(jobs.length,count+1);
    });
  } finally {
    await db.mailJob.deleteMany({where:{id:{in:jobs}}});
    await db.user.deleteMany({where:{email}});await app.close();
  }
});
