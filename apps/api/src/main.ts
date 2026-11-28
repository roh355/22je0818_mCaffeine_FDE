import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { Request, Response, NextFunction } from 'express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';

function loadDevelopmentOpenAiKey() {
  if (process.env.OPENAI_KEY?.trim() || process.env.NODE_ENV !== 'development') return;
  try {
    const key = readFileSync(join(homedir(), 'codex.api.key'), 'utf8').trim();
    if (key) process.env.OPENAI_KEY = key;
  } catch {
    // OpenAI fallback remains disabled when no local key file is available.
  }
}

async function bootstrap() {
  loadDevelopmentOpenAiKey();
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.use(cookieParser());
  const config = app.get(ConfigService);
  app.enableCors({
    origin: config.getOrThrow<string>('APP_ORIGIN'),
    credentials: true,
  });
  app.use('/api', (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableShutdownHooks();
  const host = config.get<string>('NODE_ENV') === 'production' ? '0.0.0.0' : '127.0.0.1';
  await app.listen(config.getOrThrow<number>('PORT'), host);
}

void bootstrap().catch(() => {
  console.error(
    JSON.stringify({
      level: 'error',
      time: new Date().toISOString(),
      message: 'API startup failed',
    }),
  );
  process.exitCode = 1;
});
