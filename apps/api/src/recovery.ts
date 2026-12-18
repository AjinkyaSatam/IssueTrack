import { BadRequestException, Body, Controller, Injectable, Post, UnauthorizedException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Db } from './db';
import { EmailCodeDto, ForgotPasswordDto, ResetPasswordDto } from './dto';
import { Mail } from './mail';
import { hashPassword } from './password';
import { Security } from './security';

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');
const generic = { message: 'If an account exists for that email, a six-digit sign-in code will be sent. Check your inbox and spam folder. Codes expire in 10 minutes.' };
@Injectable()
export class Recovery {
  constructor(private readonly db: Db, private readonly mail: Mail, private readonly security:Security) {}
  private codeHash(challenge:string, code:string) {
    return createHmac('sha256',process.env.JWT_SECRET!).update('issuetrack-email-login:' + challenge + ':' + code).digest('hex');
  }
  async forgot(email: string) {
    this.mail.ensureConfigured();
    const user = await this.db.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user) {
      await this.db.$transaction(async tx => {
        const current = await tx.user.update({where:{id:user.id},data:{tokenVersion:{increment:0}}});
        const previous = await tx.emailLoginCode.findUnique({where:{userId:user.id}});
        if (previous && previous.requestedAt.getTime() > Date.now()-60000) return;
        const challenge = newToken();
        const code = String(randomInt(0,1000000)).padStart(6,'0');
        const codeHash = this.codeHash(challenge,code);
        const data = {challenge,codeHash,version:current.tokenVersion,attempts:0,requestedAt:new Date(),expiresAt:new Date(Date.now()+600000),usedAt:null};
        await tx.emailLoginCode.upsert({where:{userId:user.id},create:{userId:user.id,...data},update:data});
        await this.mail.enqueue(tx, {
          to:user.email, subject:'Your IssueTrack sign-in code',
          text:'Your IssueTrack sign-in code is:\n\n' + code + '\n\nEnter this code in the app to sign in. It expires in 10 minutes and works once. Your password stays the same. Do not share this code. If you did not request it, ignore this email.',
          action:{kind:'email-code',tokenHash:codeHash},
        });
      });
    }
    return generic;
  }
  async verifyCode(dto:EmailCodeDto) {
    const user = await this.db.$transaction(async tx => {
      const account = await tx.user.findUnique({where:{email:dto.email.toLowerCase()}});
      if (!account) return null;
      const item = await tx.emailLoginCode.findUnique({where:{userId:account.id}});
      if (!item) return null;
      const current = await tx.user.update({where:{id:item.userId},data:{tokenVersion:{increment:0}}});
      const claimed = await tx.emailLoginCode.updateMany({where:{userId:item.userId,challenge:item.challenge,usedAt:null,expiresAt:{gt:new Date()},attempts:{lt:5},version:current.tokenVersion},data:{attempts:{increment:1}}});
      if (!claimed.count) return null;
      if (!timingSafeEqual(Buffer.from(item.codeHash,'hex'),Buffer.from(this.codeHash(item.challenge,dto.code),'hex'))) return null;
      await tx.emailLoginCode.update({where:{userId:item.userId},data:{usedAt:new Date()}});
      return current;
    });
    if (!user) throw new UnauthorizedException('The code is incorrect or expired. Request a new code after five unsuccessful attempts.');
    return this.security.finish(user,'email-code');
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
      await tx.emailLoginCode.deleteMany({where:{userId:user.id}});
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
  @Post('verify-email-code') @Throttle({default:{limit:15,ttl:60000}})
  verify(@Body() dto:EmailCodeDto) { return this.recovery.verifyCode(dto); }
  @Post('reset-password') @Throttle({ default: { limit: 10, ttl: 60000 } })
  reset(@Body() dto: ResetPasswordDto) { return this.recovery.reset(dto); }
}
