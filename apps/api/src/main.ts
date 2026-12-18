import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule, configure } from './app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {rawBody:true});
  configure(app);
  // Render is the only trusted proxy in production; local development trusts none.
  if (process.env.NODE_ENV === 'production') app.getHttpAdapter().getInstance().set('trust proxy', 1);
  await app.listen(Number(process.env.PORT ?? 3001), '0.0.0.0');
}
bootstrap().catch(error => { console.error(error); process.exitCode = 1; });
