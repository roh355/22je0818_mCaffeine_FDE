import { Injectable } from '@nestjs/common';
import { healthResponseSchema, type DependencyHealth, type HealthResponse } from '@po/contracts';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseService } from '../database/database.service.js';
import { StorageService } from '../storage/storage.service.js';

@Injectable()
export class HealthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: StorageService,
    private readonly logger: PinoLogger,
  ) {}

  async check(): Promise<HealthResponse> {
    const [database, objectStorage] = await Promise.all([
      this.measure('database', () => this.database.ping()),
      this.measure('objectStorage', () => this.storage.ping()),
    ]);
    return healthResponseSchema.parse({
      status: database.status === 'up' && objectStorage.status === 'up' ? 'ok' : 'error',
      checkedAt: new Date().toISOString(),
      checks: { database, objectStorage },
    });
  }

  private async measure(dependency: string, check: () => Promise<void>): Promise<DependencyHealth> {
    const started = performance.now();
    try {
      await check();
      return { status: 'up', latencyMs: Math.round(performance.now() - started) };
    } catch (error) {
      this.logger.warn(
        {
          dependency,
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'Health dependency check failed',
      );
      return { status: 'down', latencyMs: Math.round(performance.now() - started) };
    }
  }
}
