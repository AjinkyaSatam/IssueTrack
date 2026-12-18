import 'reflect-metadata';
import {
  ArgumentsHost, Catch, Controller, ExceptionFilter, Get, Module,
  ServiceUnavailableException, ValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import { Response } from 'express';
import { Db } from './db';
import { Access } from './access';
import { AuthController, AuthGuard, AuthService } from './auth';
import { WorkController, WorkService } from './work';
import { Mail } from './mail';
import { Recovery, RecoveryController } from './recovery';
import { Invitations, InvitationsController } from './invitations';
import { Reports, ReportsController } from './reports';
import { Security } from './security';
import { SecurityController } from './security-controller';
import { GoogleAuth, GoogleController, GoogleIdentity } from './google';
import { GithubController } from './github';

@Catch(Prisma.PrismaClientKnownRequestError)
class DatabaseFilter implements ExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error.code === 'P2002') return res.status(409).json({ message: 'This email or project key is already in use.' });
    if (error.code === 'P2025') return res.status(404).json({ message: 'Record not found.' });
    return res.status(500).json({ message: 'Unable to complete the request.' });
  }
}
@Controller('health')
class HealthController {
  constructor(private readonly db: Db) {}
  @Get() async health() {
    try { await this.db.$queryRaw`SELECT 1`; return { status: 'ok' }; }
    catch { throw new ServiceUnavailableException('Database unavailable.'); }
  }
}
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret || secret.length < 32 || secret.startsWith('replace-with'))
          throw new Error('Set JWT_SECRET to a random value of at least 32 characters.');
        return { secret, signOptions: { expiresIn: '8h', algorithm: 'HS256', issuer: 'issuetrack', audience: 'issuetrack-web' } };
      },
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
  ],
  controllers: [AuthController, WorkController, HealthController, RecoveryController, InvitationsController, ReportsController, SecurityController, GoogleController, GithubController],
  providers: [
    Db, Access, AuthGuard, AuthService, WorkService, Mail, Recovery, Invitations, Reports, Security, GoogleAuth, GoogleIdentity,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: DatabaseFilter },
  ],
})
export class AppModule {}
export function configure(app: INestApplication) {
  const origins = (process.env.WEB_ORIGIN ?? 'http://localhost:5173').split(',').map(x => x.trim());
  app.use(helmet());
  app.enableCors({ origin: origins, methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'] });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: false },
  }));
  app.enableShutdownHooks();
}
