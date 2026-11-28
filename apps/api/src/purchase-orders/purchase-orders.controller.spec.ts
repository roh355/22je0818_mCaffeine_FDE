import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { Principal } from '../auth/principal.js';
import { OriginGuard } from '../auth/origin.guard.js';
import { REQUIRED_ROLES, RolesGuard } from '../auth/roles.guard.js';
import { PurchaseOrdersController } from './purchase-orders.controller.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';

const id = '20000000-0000-4000-8000-000000000001';
const origin = 'https://purchase-orders.example';
const approveHandler = PurchaseOrdersController.prototype.approve;
const rejectHandler = PurchaseOrdersController.prototype.reject;

function roleContext(user: Principal, handler: Function): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => PurchaseOrdersController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function originContext(method: string, requestOrigin?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        method,
        get: (header: string) => (header === 'origin' ? requestOrigin : undefined),
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('purchase order mutation routes', () => {
  it('attaches the Approver role guard to both decision endpoints', () => {
    const reflector = new Reflector();
    for (const handler of [approveHandler, rejectHandler]) {
      expect(reflector.get(REQUIRED_ROLES, handler)).toEqual(['APPROVER']);
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(RolesGuard);
    }
  });

  it('blocks Creators from direct approve/reject requests and accepts an Approver', () => {
    const guard = new RolesGuard(new Reflector());
    const creator: Principal = { id: 'creator', roles: ['CREATOR'] };
    const approver: Principal = { id: 'approver', roles: ['APPROVER'] };
    for (const handler of [approveHandler, rejectHandler]) {
      expect(() => guard.canActivate(roleContext(creator, handler))).toThrow(ForbiddenException);
      expect(guard.canActivate(roleContext(approver, handler))).toBe(true);
    }
  });

  it('requires the configured Origin on mutations', () => {
    const guard = new OriginGuard({ getOrThrow: () => origin } as never);
    expect(() => guard.canActivate(originContext('POST'))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(originContext('POST', 'https://attacker.example'))).toThrow(
      ForbiddenException,
    );
    expect(guard.canActivate(originContext('POST', origin))).toBe(true);
    expect(guard.canActivate(originContext('GET'))).toBe(true);
  });

  it('validates a rejection reason before invoking the service', async () => {
    const service = { reject: vi.fn().mockResolvedValue({ status: 'REJECTED' }) };
    const controller = new PurchaseOrdersController(service as unknown as PurchaseOrdersService);
    const request = { user: { id: 'approver', roles: ['APPROVER'] } } as never;
    expect(() => controller.reject(request, id, { reason: '   ' })).toThrow(BadRequestException);
    expect(service.reject).not.toHaveBeenCalled();

    await controller.reject(request, id, { reason: 'Please correct the tax details.' });
    expect(service.reject).toHaveBeenCalledWith(
      { id: 'approver', roles: ['APPROVER'] },
      id,
      'Please correct the tax details.',
    );
  });
});
