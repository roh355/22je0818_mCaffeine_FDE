import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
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
