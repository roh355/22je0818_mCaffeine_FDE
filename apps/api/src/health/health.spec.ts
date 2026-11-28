import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_ROUTE } from '../auth/public.decorator.js';
import { DatabaseService } from '../database/database.service.js';
import { StorageService } from '../storage/storage.service.js';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

describe('GET /health', () => {
  let app: INestApplication;
  const database = { ping: vi.fn<() => Promise<void>>() };
  const storage = { ping: vi.fn<() => Promise<void>>() };
  const logger = { warn: vi.fn() };

  beforeEach(async () => {
    database.ping.mockReset().mockResolvedValue();
    storage.ping.mockReset().mockResolvedValue();
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: DatabaseService, useValue: database },
        { provide: StorageService, useValue: storage },
        { provide: PinoLogger, useValue: logger },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  it('returns 200 without credentials when both dependencies are up', async () => {
    const response = await request(app.getHttpServer()).get('/health').expect(200);
    expect(response.body).toEqual({
      status: 'ok',
      checkedAt: expect.any(String),
      checks: {
        database: { status: 'up', latencyMs: expect.any(Number) },
        objectStorage: { status: 'up', latencyMs: expect.any(Number) },
      },
    });
    expect(Number.isNaN(Date.parse(response.body.checkedAt))).toBe(false);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(database.ping).toHaveBeenCalledOnce();
    expect(storage.ping).toHaveBeenCalledOnce();
  });

  it.each([
    ['database', 'down', 'up'],
    ['storage', 'up', 'down'],
    ['both', 'down', 'down'],
  ])(
    'returns 503 when %s fails and hides diagnostic details',
    async (failure, dbStatus, storageStatus) => {
      const error = new Error('internal-host secret-password raw-stack-detail');
      if (failure === 'database' || failure === 'both') database.ping.mockRejectedValue(error);
      if (failure === 'storage' || failure === 'both') storage.ping.mockRejectedValue(error);
      const response = await request(app.getHttpServer()).get('/health').expect(503);
      expect(response.body.status).toBe('error');
      expect(response.body.checks.database.status).toBe(dbStatus);
      expect(response.body.checks.objectStorage.status).toBe(storageStatus);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(JSON.stringify(response.body)).not.toMatch(
        /internal-host|secret-password|raw-stack-detail/,
      );
      expect(logger.warn).toHaveBeenCalled();
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('secret-password');
    },
  );

  it('checks dependencies again on the next request and reports recovery', async () => {
    database.ping.mockRejectedValueOnce(new Error('offline'));
    await request(app.getHttpServer()).get('/health').expect(503);
    const response = await request(app.getHttpServer()).get('/health').expect(200);
    expect(response.body.checks.database.status).toBe('up');
    expect(database.ping).toHaveBeenCalledTimes(2);
    expect(storage.ping).toHaveBeenCalledTimes(2);
  });

  it('explicitly marks the controller public for the future global authentication guard', () => {
    const reflector = new Reflector();
    expect(reflector.get(IS_PUBLIC_ROUTE, HealthController)).toBe(true);
  });
});
