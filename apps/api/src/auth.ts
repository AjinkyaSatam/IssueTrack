import {
  Body, CanActivate, Controller, ExecutionContext, Get, Injectable,
  Patch, Post, Req, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { Db, publicUser } from './db';
import { ChangePasswordDto, LoginDto, ProfileDto, RegisterDto } from './dto';
import { hashPassword, verifyPassword } from './password';
import { Security } from './security';

export type AuthRequest = Request & { userId: string; authMethod?: string; authTime?: number; sessionVersion: number };
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly db: Db) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Please sign in.');
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; ver?: number; mfa?: boolean; method?: string; authTime?: number }>(header.slice(7), {
        algorithms: ['HS256'], issuer: 'issuetrack', audience: 'issuetrack-web',
      });
      if (typeof payload.sub !== 'string') throw new Error('Invalid subject');
      const user = await this.db.user.findUnique({ where: { id: payload.sub }, select: { tokenVersion: true, mfaEnabled: true } });
      if (!user || user.tokenVersion !== (payload.ver ?? 0)) throw new Error('Session revoked');
      if (user.mfaEnabled && payload.mfa !== true) throw new Error('MFA required');
      req.authMethod = payload.method; req.authTime = payload.authTime;
      req.userId = payload.sub;
      req.sessionVersion = user.tokenVersion;
      return true;
    } catch { throw new UnauthorizedException('Your session expired. Please sign in again.'); }
  }
}
@Injectable()
export class AuthService {
  private readonly dummyHash = hashPassword('a-dummy-password-never-used');
  constructor(private readonly db: Db, private readonly security: Security) {}
  async register(dto: RegisterDto) {
    const user = await this.db.user.create({
      data: { email: dto.email.toLowerCase(), name: dto.name, passwordHash: await hashPassword(dto.password) },
    });
    return this.security.finish(user);
  }
  async login(dto: LoginDto) {
    const user = await this.db.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    const valid = await verifyPassword(dto.password, user?.passwordHash ?? await this.dummyHash);
    if (!user || !valid) throw new UnauthorizedException('Email or password is incorrect.');
    return this.security.finish(user);
  }
}
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly db: Db, private readonly security: Security) {}
  @Post('register') @Throttle({ default: { limit: 10, ttl: 60000 } })
  register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('login') @Throttle({ default: { limit: 10, ttl: 60000 } })
  login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Get('me') @UseGuards(AuthGuard)
  me(@Req() req: AuthRequest) {
    return this.db.user.findUniqueOrThrow({ where: { id: req.userId }, select: publicUser });
  }
  @Patch('me') @UseGuards(AuthGuard)
  update(@Req() req: AuthRequest, @Body() dto: ProfileDto) {
    return this.db.user.update({ where: { id: req.userId }, data: { name: dto.name }, select: publicUser });
  }
  @Post('change-password') @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  changePassword(@Req() req: AuthRequest, @Body() dto: ChangePasswordDto) {
    return this.security.changePassword(req.userId, req.sessionVersion, dto);
  }
}
