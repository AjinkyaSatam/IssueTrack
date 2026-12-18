import { Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import { Prisma } from '@prisma/client';
import { Db } from './db';

type Message = { to: string; subject: string; text: string; action?: { kind: 'reset' | 'invite' | 'email-code'; tokenHash: string } };
@Injectable()
export class Mail implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private readonly logger = new Logger(Mail.name);
  constructor(private readonly db: Db) {}
  private key() {
    const secret = process.env.MAIL_ENCRYPTION_KEY || process.env.JWT_SECRET;
    if (!secret || secret.length < 32) throw new Error('Mail encryption requires a secret of at least 32 characters.');
    return createHash('sha256').update('issuetrack-mail-v1:' + secret).digest();
  }
  ensureConfigured() {
    const provider = process.env.EMAIL_PROVIDER || 'smtp';
    if (!['smtp', 'resend'].includes(provider)) throw new ServiceUnavailableException('Unsupported email provider.');
    if (process.env.NODE_ENV === 'production' && (!process.env.MAIL_FROM || !process.env.APP_URL || (provider === 'smtp' ? !process.env.SMTP_HOST : !process.env.RESEND_API_KEY)))
      throw new ServiceUnavailableException('Email is not configured. Please contact the administrator.');
    if (provider === 'resend' && !process.env.RESEND_API_KEY) throw new ServiceUnavailableException('Email is not configured.');
    let url: URL;
    try { url = new URL(process.env.APP_URL || 'http://localhost:5173'); }
    catch { throw new ServiceUnavailableException('Email links are not configured.'); }
    if (!['http:', 'https:'].includes(url.protocol) || (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) throw new ServiceUnavailableException('APP_URL must use HTTPS in production.');
    this.key();
  }
  link(action: 'reset' | 'invite', token: string) {
    this.ensureConfigured();
    const url = new URL(process.env.APP_URL || 'http://localhost:5173');
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new ServiceUnavailableException('APP_URL must use HTTPS.');
    url.hash = action + '=' + token;
    return url.toString();
  }
  async enqueue(tx: Prisma.TransactionClient, message: Message) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const content = Buffer.concat([cipher.update(JSON.stringify(message), 'utf8'), cipher.final()]);
    const payload = [iv.toString('hex'), cipher.getAuthTag().toString('hex'), content.toString('hex')].join('.');
    return tx.mailJob.create({ data: { payload } });
  }
  async signInNotice(user: { email:string; name:string }, method:string) {
    const label = method === 'email-code' ? 'Email code' : method === 'google' ? 'Google' : 'Password';
    await this.db.$transaction(tx => this.enqueue(tx, {
      to:user.email, subject:'New sign-in to IssueTrack',
      text:'Hi ' + user.name + ',\n\nYou signed in to your IssueTrack account at ' + new Date().toUTCString() + '.\nSign-in method: ' + label + '.\n\nIf this was you, no action is needed. If this was not you, secure your email account and contact your workspace administrator.',
    }));
  }
  private decrypt(payload: string): Message {
    const [iv, tag, content] = payload.split('.') as [string, string, string];
    const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(content, 'hex')), decipher.final()]).toString());
  }
  onModuleInit() {
    if (process.env.MAIL_WORKER_DISABLED === '1') return;
    this.timer = setInterval(() => void this.flush().catch(() => this.logger.warn('Mail queue unavailable; retrying.')), 5000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async flush() {
    if (this.busy) return;
    this.busy = true;
    try {
      const jobs = await this.db.mailJob.findMany({ where: { sentAt: null, failedAt: null, nextAttemptAt: { lte: new Date() }, lockedUntil: { lte: new Date() } }, take: 20, orderBy: { createdAt: 'asc' } });
      for (const job of jobs) {
        const claimed = await this.db.mailJob.updateMany({ where: { id: job.id, sentAt: null, failedAt: null, nextAttemptAt: { lte: new Date() }, lockedUntil: { lte: new Date() } }, data: { lockedUntil: new Date(Date.now() + 120000), attempts: { increment: 1 } } });
        if (!claimed.count) continue;
        try {
          this.ensureConfigured();
          if (!job.payload || Date.now() - job.createdAt.getTime() > 30 * 60000) throw new Error('Expired queued message');
          const message = this.decrypt(job.payload);
          // Do not deliver obsolete reset/resend links after a newer request or revocation.
          const action = message.action;
          if (action) {
            const valid = action.kind === 'email-code'
              ? await this.db.emailLoginCode.findFirst({ where: { codeHash: action.tokenHash, usedAt: null, attempts: { lt: 5 }, expiresAt: { gt: new Date() } } })
              : action.kind === 'reset'
              ? await this.db.passwordReset.findFirst({ where: { tokenHash: action.tokenHash, usedAt: null, expiresAt: { gt: new Date() } } })
              : await this.db.invitation.findFirst({ where: { tokenHash: action.tokenHash, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
            if (!valid) {
              await this.db.mailJob.update({ where: { id: job.id }, data: { failedAt: new Date(), payload: null } });
              continue;
            }
          }
          if (process.env.EMAIL_PROVIDER === 'resend') {
            const result = await fetch('https://api.resend.com/emails', {
              method: 'POST', signal: AbortSignal.timeout(20000),
              headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': job.id },
              body: JSON.stringify({ from: process.env.MAIL_FROM, to: [message.to], subject: message.subject, text: message.text }),
            });
            if (!result.ok) throw new Error('Email provider rejected delivery');
          } else {
            const smtp = nodemailer.createTransport({
              host: process.env.SMTP_HOST || '127.0.0.1', port: Number(process.env.SMTP_PORT || 1025),
              secure: process.env.SMTP_SECURE === 'true', requireTLS: process.env.NODE_ENV === 'production',
              ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } } : {}),
              connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
            });
            await smtp.sendMail({ from: process.env.MAIL_FROM || 'IssueTrack <noreply@issuetrack.test>', messageId: '<' + job.id + '@issuetrack.mail>', to: message.to, subject: message.subject, text: message.text });
          }
          await this.db.mailJob.update({ where: { id: job.id }, data: { sentAt: new Date(), payload: null } });
        } catch {
          const failed = job.attempts >= 7 || Date.now() - job.createdAt.getTime() > 30 * 60000;
          await this.db.mailJob.update({ where: { id: job.id }, data: { lockedUntil: new Date(), nextAttemptAt: new Date(Date.now() + Math.min(300000, 5000 * 2 ** job.attempts)), ...(failed ? { failedAt: new Date(), payload: null } : {}) } });
          this.logger.warn('Email delivery failed; message ' + job.id + (failed ? ' exhausted retries.' : ' queued for retry.'));
        }
      }
      // Retain delivery metadata for one week; clear expired payloads even after downtime.
      await this.db.mailJob.updateMany({ where: { sentAt: null, failedAt: null, createdAt: { lt: new Date(Date.now() - 30 * 60000) } }, data: { failedAt: new Date(), payload: null } });
      await this.db.mailJob.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 86400000) } } });
    } finally { this.busy = false; }
  }
}
