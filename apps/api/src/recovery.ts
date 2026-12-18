import { BadRequestException, Body, Controller, Injectable, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash, randomBytes } from 'node:crypto';
import { Db } from './db';
import { ForgotPasswordDto, ResetPasswordDto } from './dto';
import { Mail } from './mail';
import { hashPassword } from './password';

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');
const generic = { message: 'If an account exists for that email, a password reset link will be sent.' };
@Injectable()
export class Recovery {
  constructor(private readonly db: Db, private readonly mail: Mail) {}
  async forgot(email: string) {
    this.mail.ensureConfigured();
    const user = await this.db.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user) {
      const token = newToken();
      const link = this.mail.link('reset', token);
      await this.db.$transaction(async tx => {
        await tx.passwordReset.upsert({ where: { userId: user.id }, create: { userId: user.id, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 30 * 60000) }, update: { tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 30 * 60000), usedAt: null } });
        await this.mail.enqueue(tx, { to: user.email, subject: 'Reset your IssueTrack password', text: 'A password reset was requested for your IssueTrack account.\n\n' + link + '\n\nThis link expires in 30 minutes and works once. If you did not request this, ignore this email. Your password has not changed.', action: { kind: 'reset', tokenHash: tokenHash(token) } });
      });
    }
    return generic;
  }
  async reset(dto: ResetPasswordDto) {
    const passwordHash = await hashPassword(dto.password);
    await this.db.$transaction(async tx => {
      const reset = await tx.passwordReset.findUnique({ where: { tokenHash: tokenHash(dto.token) } });
      if (!reset) throw new BadRequestException('This reset link is invalid or expired. Request a new one.');
      const claimed = await tx.passwordReset.updateMany({ where: { userId: reset.userId, tokenHash: reset.tokenHash, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (!claimed.count) throw new BadRequestException('This reset link is invalid or expired. Request a new one.');
      const user = await tx.user.update({ where: { id: reset.userId }, data: { passwordHash, tokenVersion: { increment: 1 }, pendingTotp: null, pendingUntil: null } });
      await tx.loginChallenge.deleteMany({where:{userId:user.id}});
      await this.mail.enqueue(tx, { to: user.email, subject: 'Your IssueTrack password was changed', text: 'Your password was changed and all existing sessions were signed out. If you did not make this change, use Forgot password to recover your account.' });
    });
    return { message: 'Password changed. Please sign in with your new password.' };
  }
}
@Controller('auth')
export class RecoveryController {
  constructor(private readonly recovery: Recovery) {}
  @Post('forgot-password') @Throttle({ default: { limit: 5, ttl: 60000 } })
  forgot(@Body() dto: ForgotPasswordDto) { return this.recovery.forgot(dto.email); }
  @Post('reset-password') @Throttle({ default: { limit: 10, ttl: 60000 } })
  reset(@Body() dto: ResetPasswordDto) { return this.recovery.reset(dto); }
}
