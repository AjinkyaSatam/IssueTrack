import {
  Body, CanActivate, Controller, ExecutionContext, Get, Injectable,
  Post, Req, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { Db, publicUser } from './db';
import { LoginDto, RegisterDto } from './dto';
import { hashPassword, verifyPassword } from './password';

export type AuthRequest = Request & { userId: string };
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Please sign in.');
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string }>(header.slice(7), {
        algorithms: ['HS256'], issuer: 'issuetrack', audience: 'issuetrack-web',
      });
      if (typeof payload.sub !== 'string') throw new Error('Invalid subject');
      req.userId = payload.sub;
      return true;
    } catch { throw new UnauthorizedException('Your session expired. Please sign in again.'); }
  }
}
@Injectable()
export class AuthService {
  private readonly dummyHash = hashPassword('a-dummy-password-never-used');
  constructor(private readonly db: Db, private readonly jwt: JwtService) {}
  async register(dto: RegisterDto) {
    const user = await this.db.user.create({
      data: { email: dto.email.toLowerCase(), name: dto.name, passwordHash: await hashPassword(dto.password) },
      select: publicUser,
    });
    return { user, token: await this.jwt.signAsync({ sub: user.id }) };
  }
  async login(dto: LoginDto) {
    const user = await this.db.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    const valid = await verifyPassword(dto.password, user?.passwordHash ?? await this.dummyHash);
    if (!user || !valid) throw new UnauthorizedException('Email or password is incorrect.');
    return {
      user: { id: user.id, name: user.name, email: user.email },
      token: await this.jwt.signAsync({ sub: user.id }),
    };
  }
}
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly db: Db) {}
  @Post('register') @Throttle({ default: { limit: 10, ttl: 60000 } })
  register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('login') @Throttle({ default: { limit: 10, ttl: 60000 } })
  login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Get('me') @UseGuards(AuthGuard)
  me(@Req() req: AuthRequest) {
    return this.db.user.findUniqueOrThrow({ where: { id: req.userId }, select: publicUser });
  }
}
