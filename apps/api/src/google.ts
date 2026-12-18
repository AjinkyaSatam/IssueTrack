import { BadRequestException, Body, Controller, Get, Injectable, Post, Req, ServiceUnavailableException, UnauthorizedException, UseGuards } from '@nestjs/common';
import { IsString, Length, Matches } from 'class-validator';
import { OAuth2Client } from 'google-auth-library';
import { randomBytes } from 'node:crypto';
import { Throttle } from '@nestjs/throttler';
import { Db } from './db';
import { Security, digest } from './security';
import { AuthGuard, AuthRequest } from './auth';
import { hashPassword, verifyPassword } from './password';
export class GoogleDto {
  @IsString() @Length(1,10000) credential!:string;
  @Matches(/^[a-f0-9]{64}$/) nonce!:string;
}
class GoogleLinkDto extends GoogleDto { @IsString() @Length(12,128) password!:string; }
@Injectable()
export class GoogleIdentity {
  private readonly client = new OAuth2Client();
  async verify(credential:string, nonce:string) {
    if (!process.env.GOOGLE_CLIENT_ID) throw new ServiceUnavailableException('Google sign-in is not configured.');
    try {
      const ticket = await this.client.verifyIdToken({idToken:credential,audience:process.env.GOOGLE_CLIENT_ID});
      const p = ticket.getPayload() as ReturnType<typeof ticket.getPayload> & {nonce?:string};
      if (!p?.sub || !p.email || !p.email_verified || p.nonce!==nonce) throw new Error('Invalid identity');
      return {subject:p.sub,email:p.email.toLowerCase(),name:p.name || p.email.split('@')[0]!, authoritative:p.email.endsWith('@gmail.com') || !!p.hd};
    } catch {throw new UnauthorizedException('Google verification failed. Please try again.');}
  }
}
@Injectable()
export class GoogleAuth {
  constructor(private readonly db:Db, private readonly identity:GoogleIdentity, private readonly security:Security) {}
  origin(r:AuthRequest) {
    const origins=(process.env.WEB_ORIGIN || 'http://localhost:5173').split(',').map(s=>s.trim());
    if (process.env.NODE_ENV!=='production') origins.push('http://127.0.0.1:5173');
    if (!r.headers.origin || !origins.includes(r.headers.origin)) throw new UnauthorizedException('Untrusted sign-in origin.');
  }
  async start() {
    if (!process.env.GOOGLE_CLIENT_ID) throw new ServiceUnavailableException('Google sign-in is not configured.');
    const nonce=randomBytes(32).toString('hex');
    await this.db.googleNonce.deleteMany({where:{expiresAt:{lt:new Date()}}});
    await this.db.googleNonce.create({data:{hash:digest(nonce),expiresAt:new Date(Date.now()+300000)}});
    return {nonce,clientId:process.env.GOOGLE_CLIENT_ID};
  }
  private async verified(d:GoogleDto) {
    const identity=await this.identity.verify(d.credential,d.nonce);
    const consumed=await this.db.googleNonce.deleteMany({where:{hash:digest(d.nonce),expiresAt:{gt:new Date()}}});
    if (!consumed.count) throw new UnauthorizedException('Google sign-in expired or was already used.');
    return identity;
  }
  async login(d:GoogleDto) {
    const p=await this.verified(d);
    let user=await this.db.user.findUnique({where:{googleSubject:p.subject}});
    if (!user) {
      if (await this.db.user.findUnique({where:{email:p.email}})) throw new BadRequestException('Sign in with your existing password, then link Google from Security.');
      if (!p.authoritative) throw new BadRequestException('Create an email/password account first, then link this Google account from Security.');
      user=await this.db.user.create({data:{email:p.email,name:p.name,googleSubject:p.subject,passwordHash:await hashPassword(randomBytes(48).toString('hex'))}});
    }
    return this.security.finish(user,'google');
  }
  async link(r:AuthRequest,d:GoogleLinkDto) {
    const user=await this.db.user.findUniqueOrThrow({where:{id:r.userId}});
    if (!await verifyPassword(d.password,user.passwordHash)) throw new UnauthorizedException('Confirm your account password.');
    if (user.mfaEnabled && (!r.authTime || r.authTime<Date.now()/1000-300)) throw new UnauthorizedException('Sign in again with two-step verification before linking Google.');
    const p=await this.verified(d);
    if (p.email!==user.email) throw new BadRequestException('Choose the Google account with the same email address.');
    const existing=await this.db.user.findUnique({where:{googleSubject:p.subject}});
    if (existing && existing.id!==user.id) throw new BadRequestException('This Google account is already linked.');
    await this.db.user.update({where:{id:user.id},data:{googleSubject:p.subject}});
    return {message:'Google account linked.'};
  }
}
@Controller('auth')
export class GoogleController {
  constructor(private readonly google:GoogleAuth) {}
  @Get('config') config() {return {googleClientId:process.env.GOOGLE_CLIENT_ID || null};}
  @Post('google/start') @Throttle({default:{limit:20,ttl:60000}})
  start(@Req() r:AuthRequest) {this.google.origin(r);return this.google.start();}
  @Post('google') @Throttle({default:{limit:10,ttl:60000}})
  login(@Req() r:AuthRequest,@Body() d:GoogleDto) {this.google.origin(r);return this.google.login(d);}
  @Post('google/link') @UseGuards(AuthGuard) @Throttle({default:{limit:10,ttl:60000}})
  link(@Req() r:AuthRequest,@Body() d:GoogleLinkDto) {this.google.origin(r);return this.google.link(r,d);}
}
