import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User } from '@prisma/client';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { generateSecret, generateURI, verify } from 'otplib';
import QRCode from 'qrcode';
import { Db } from './db';
import { hashPassword, verifyPassword } from './password';
import type { ChangePasswordDto } from './dto';
import { Mail } from './mail';
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export type LoginResult = { user: { id: string; email: string; name: string }; token: string } | { mfaRequired: true; challenge: string };
@Injectable()
export class Security {
  constructor(private readonly db: Db, private readonly jwt: JwtService, private readonly mail: Mail) {}
  private key() {
    const key = process.env.MFA_ENCRYPTION_KEY || (process.env.NODE_ENV !== 'production' ? process.env.JWT_SECRET : '');
    if (!key || key.length < 32) throw new BadRequestException('MFA encryption is not configured by the administrator.');
    return createHash('sha256').update('issuetrack-mfa:' + key).digest();
  }
  encrypt(secret: string) {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.key(), iv);
    const value = Buffer.concat([c.update(secret), c.final()]);
    return [iv, c.getAuthTag(), value].map(b => b.toString('hex')).join('.');
  }
  private decrypt(value: string) {
    const [iv, tag, body] = value.split('.') as [string,string,string];
    const c = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv,'hex')); c.setAuthTag(Buffer.from(tag,'hex'));
    return Buffer.concat([c.update(Buffer.from(body,'hex')), c.final()]).toString();
  }
  session(user: User, method = 'password', mfa = false) {
    return this.jwt.signAsync({ sub: user.id, ver: user.tokenVersion, mfa, method, authTime: Math.floor(Date.now()/1000) })
      .then(token => ({ token, user: { id: user.id, name: user.name, email: user.email } }));
  }
  async finish(user: User, method = 'password'): Promise<LoginResult> {
    if (!user.mfaEnabled) return this.signedIn(user, method);
    const challenge = randomBytes(32).toString('hex');
    await this.db.loginChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.db.loginChallenge.create({ data: { hash: digest(challenge), userId: user.id, version: user.tokenVersion, method, expiresAt: new Date(Date.now()+180000) } });
    return { mfaRequired: true, challenge };
  }
  private async signedIn(user:User, method:string, mfa=false) {
    await this.mail.signInNotice(user,method);
    return this.session(user,method,mfa);
  }
  async changePassword(id: string, version: number, dto: ChangePasswordDto) {
    const updated = await this.db.$transaction(async tx => {
      const user = await this.lock(tx, id);
      if (user.tokenVersion !== version) throw new UnauthorizedException('Please sign in again.');
      if (!await verifyPassword(dto.currentPassword, user.passwordHash))
        throw new BadRequestException('Your current password is incorrect.');
      if (dto.currentPassword === dto.newPassword)
        throw new BadRequestException('Choose a password different from your current one.');
      const result = await tx.user.update({
        where: { id },
        data: {
          passwordHash: await hashPassword(dto.newPassword), tokenVersion: { increment: 1 },
          pendingTotp: null, pendingUntil: null,
        },
      });
      await tx.passwordReset.deleteMany({ where: { userId: id } });
      await tx.emailLoginCode.deleteMany({ where: { userId: id } });
      await tx.loginChallenge.deleteMany({ where: { userId: id } });
      await this.mail.enqueue(tx, {
        to: user.email, subject: 'Your IssueTrack password was changed',
        text: 'Your password was changed in Profile. Other sessions were signed out. If you did not make this change, use Forgot password to sign in with an email code.',
      });
      return result;
    });
    return this.session(updated, 'password', updated.mfaEnabled);
  }
  private lock(tx: Prisma.TransactionClient, id: string) {
    return tx.user.update({ where: { id }, data: { mfaFailures: { increment: 0 } } });
  }
  private async factor(tx: Prisma.TransactionClient, user: User, code: string) {
    if (user.mfaLockedUntil && user.mfaLockedUntil > new Date()) return false;
    let valid = false;
    if (/^\d{6}$/.test(code) && user.totpSecret) {
      const result = await verify({ strategy:'totp', token: code, secret: this.decrypt(user.totpSecret), epochTolerance: [30,0], ...(user.lastTotpStep >= 0 ? { afterTimeStep: user.lastTotpStep } : {}) });
      if (result.valid && 'timeStep' in result) { await tx.user.update({ where: { id: user.id }, data: { lastTotpStep: result.timeStep } }); valid = true; }
    } else if (/^[a-f0-9-]{24,27}$/i.test(code)) {
      const used = await tx.recoveryCode.deleteMany({ where: { userId: user.id, hash: digest(code.replace(/-/g,'').toLowerCase()) } });
      valid = used.count === 1;
    }
    await tx.user.update({ where: { id: user.id }, data: valid ? { mfaFailures: 0, mfaLockedUntil: null } : { mfaFailures: { increment: 1 }, ...(user.mfaFailures >= 4 ? { mfaLockedUntil: new Date(Date.now()+600000) } : {}) } });
    return valid;
  }
  async challenge(challenge: string, code: string) {
    const result = await this.db.$transaction(async tx => {
      const item = await tx.loginChallenge.findUnique({ where: { hash: digest(challenge) } });
      if (!item) return null;
      const user = await this.lock(tx, item.userId);
      const claim = await tx.loginChallenge.updateMany({ where: { hash: item.hash, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } });
      if (!claim.count || user.tokenVersion !== item.version || !user.mfaEnabled) return null;
      if (!await this.factor(tx,user,code)) return null;
      await tx.loginChallenge.update({ where: { hash: item.hash }, data: { usedAt: new Date() } });
      return { user, method: item.method };
    });
    if (!result) throw new UnauthorizedException('Verification failed. Check your code or sign in again. Too many attempts temporarily lock verification.');
    return this.signedIn(result.user,result.method,true);
  }
  async status(id: string) {
    const u = await this.db.user.findUniqueOrThrow({ where: { id } });
    return { mfaEnabled: u.mfaEnabled, googleLinked: !!u.googleSubject, googleAvailable: !!process.env.GOOGLE_CLIENT_ID, recoveryCodes: await this.db.recoveryCode.count({ where: { userId:id } }) };
  }
  async manage(id: string, password: string | undefined, code: string | undefined, action: 'setup'|'enable'|'disable'|'codes', freshGoogle = false) {
    const result = await this.db.$transaction(async tx => {
      const user = await this.lock(tx,id);
      if (!freshGoogle && (!password || !await verifyPassword(password,user.passwordHash))) return { error: 'Confirm your password before changing security settings.' };
      if (user.mfaEnabled && !await this.factor(tx,user,code || '')) return { error: 'Enter an unused authenticator or recovery code. Too many attempts temporarily lock verification.' };
      if (action === 'setup') {
        if (user.mfaEnabled) return { error: 'Two-step verification is already enabled.' };
        const secret = generateSecret();
        await tx.user.update({ where: { id }, data: { pendingTotp: this.encrypt(secret), pendingUntil: new Date(Date.now()+600000) } });
        const uri = generateURI({ issuer:'IssueTrack', label:user.email, secret });
        return { setup: { secret, qrCode: await QRCode.toDataURL(uri), expiresIn:600 } };
      }
      if (action === 'enable') {
        if (user.mfaEnabled || !user.pendingTotp || !user.pendingUntil || user.pendingUntil < new Date()) return { error: 'Start authenticator setup again.' };
        if (user.mfaLockedUntil && user.mfaLockedUntil > new Date()) return { error: 'Verification is temporarily locked.' };
        const checked = /^\d{6}$/.test(code || '')
          ? await verify({ strategy:'totp', token: code!, secret:this.decrypt(user.pendingTotp), epochTolerance:[30,0] })
          : { valid:false as const };
        if (!checked.valid || !('timeStep' in checked)) {
          await tx.user.update({ where:{id},data:{mfaFailures:{increment:1}, ...(user.mfaFailures>=4 ? {mfaLockedUntil:new Date(Date.now()+600000)}:{})} });
          return { error:'The authenticator code is incorrect.' };
        }
        await tx.user.update({where:{id},data:{totpSecret:user.pendingTotp,pendingTotp:null,pendingUntil:null,mfaEnabled:true,lastTotpStep:checked.timeStep,mfaFailures:0,mfaLockedUntil:null}});
      } else if (!user.mfaEnabled) return { error:'Two-step verification is not enabled.' };
      await tx.recoveryCode.deleteMany({where:{userId:id}});
      const codes = action === 'disable' ? [] : Array.from({length:10},()=>randomBytes(12).toString('hex'));
      if (codes.length) await tx.recoveryCode.createMany({data:codes.map(c=>({userId:id,hash:digest(c)}))});
      const updated = await tx.user.update({where:{id},data:{tokenVersion:{increment:1}, ...(action==='disable'?{mfaEnabled:false,totpSecret:null,pendingTotp:null,pendingUntil:null,lastTotpStep:-1}:{})}});
      await tx.loginChallenge.deleteMany({where:{userId:id}});
      return { user:updated, codes:codes.map(c=>c.match(/.{6}/g)!.join('-')) };
    });
    if ('error' in result) throw new BadRequestException(result.error);
    if ('setup' in result) return result.setup;
    return { ...await this.session(result.user, freshGoogle?'google':'password', result.user.mfaEnabled), recoveryCodes:result.codes };
  }
}
