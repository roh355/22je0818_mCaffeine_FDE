import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Principal } from '../auth/principal.js';
import type { DatabaseService } from '../database/database.service.js';
import { PurchaseOrdersService } from './purchase-orders.service.js';

const creatorId = '10000000-0000-4000-8000-000000000001';
const approverId = '10000000-0000-4000-8000-000000000002';
const poId = '20000000-0000-4000-8000-000000000001';
const revision = { id: '30000000-0000-4000-8000-000000000001', number: 1 };

function order(status: 'SUBMITTED' | 'REJECTED', version: number) {
  return {
    id: poId,
    poNumber: 'PO-100',
    poDate: new Date('2026-11-28T00:00:00.000Z'),
    vendorName: 'Example vendor',
    documentTotalPaise: 10_000n,
    currency: 'INR',
    status,
    version,
    createdAt: new Date('2026-11-28T00:00:00.000Z'),
    updatedAt: new Date('2026-11-28T00:00:00.000Z'),
    createdById: creatorId,
    createdBy: { username: 'creator1', displayName: 'Creator One' },
    actions: [],
    extractionStatus: 'PENDING',
    extractionMethod: 'MANUAL',
    extractionDiagnostics: null,
    originalFile: null,
    lineItems: [],
  };
}

function serviceForReject(current = order('SUBMITTED', 3)) {
  const rejected = order('REJECTED', 4);
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    purchaseOrder: {
      findUnique: vi.fn().mockResolvedValue(current),
      update: vi.fn().mockResolvedValue(rejected),
      findUniqueOrThrow: vi.fn().mockResolvedValue(rejected),
    },
    purchaseOrderRevision: { findFirst: vi.fn().mockResolvedValue(revision) },
    purchaseOrderAction: { create: vi.fn().mockResolvedValue({}) },
  };
  const db = {
    client: {
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => unknown) => callback(tx)),
    },
  };
  const logger = { info: vi.fn() };
  const service = new PurchaseOrdersService(
    db as unknown as DatabaseService,
    logger as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, tx, db, logger };
}

describe('purchase order rejection transaction', () => {
  const approver: Principal = { id: approverId, roles: ['APPROVER'] };

  it('locks the order, records a reason against its latest revision, and changes state atomically', async () => {
    const { service, tx, db, logger } = serviceForReject();
    const result = await service.reject(approver, poId, '  Please correct the tax details.  ');
    expect(db.client.$transaction).toHaveBeenCalledOnce();
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.purchaseOrderRevision.findFirst).toHaveBeenCalledWith({
      where: { purchaseOrderId: poId },
      orderBy: { number: 'desc' },
    });
    expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: poId },
      data: { status: 'REJECTED', version: { increment: 1 } },
    });
    expect(tx.purchaseOrderAction.create).toHaveBeenCalledWith({
      data: {
        purchaseOrderId: poId,
        actorId: approverId,
        action: 'REJECTED',
        fromStatus: 'SUBMITTED',
        toStatus: 'REJECTED',
        poVersion: 4,
        revisionId: revision.id,
        remark: 'Please correct the tax details.',
      },
    });
    expect(result.status).toBe('REJECTED');
    expect(logger.info).toHaveBeenCalledOnce();
  });

  it('refuses blank reasons before changing state', async () => {
    const { service, tx } = serviceForReject();
    await expect(service.reject(approver, poId, '  ')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.purchaseOrder.update).not.toHaveBeenCalled();
  });

  it('rechecks the no-self-approval policy inside the transaction', async () => {
    const { service, tx } = serviceForReject(order('SUBMITTED', 3));
    const lead: Principal = { id: creatorId, roles: ['CREATOR', 'APPROVER'] };
    await expect(service.reject(lead, poId, 'Needs correction')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(tx.purchaseOrder.update).not.toHaveBeenCalled();
  });
});
