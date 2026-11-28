import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { DEPENDENCY_TIMEOUT_MS } from '../config/constants.js';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly pool: Pool;
  readonly client: PrismaClient;

  constructor(config: ConfigService, logger: PinoLogger) {
    this.pool = new Pool({
      connectionString: config.getOrThrow<string>('DATABASE_URL'),
      max: 5,
      connectionTimeoutMillis: DEPENDENCY_TIMEOUT_MS,
      query_timeout: DEPENDENCY_TIMEOUT_MS,
      statement_timeout: DEPENDENCY_TIMEOUT_MS,
      idleTimeoutMillis: 10_000,
    });
    this.pool.on('error', (error) => {
      logger.warn(
        { dependency: 'database', errorType: error.name },
        'Idle database connection failed',
      );
    });
    this.client = new PrismaClient({
      adapter: new PrismaPg(this.pool, { disposeExternalPool: false }),
      errorFormat: 'minimal',
    });
  }

  async ping(): Promise<void> {
    await this.client.$queryRaw`SELECT 1`;
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.client.$disconnect();
    } finally {
      await this.pool.end();
    }
  }
}
