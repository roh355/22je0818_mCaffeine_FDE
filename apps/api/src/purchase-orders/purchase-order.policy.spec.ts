import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { Principal } from '../auth/principal.js';
import { PurchaseOrderPolicy } from './purchase-order.policy.js';

const creator: Principal = { id: 'creator', roles: ['CREATOR'] };
const secondCreator: Principal = { id: 'creator-2', roles: ['CREATOR'] };
const approver: Principal = { id: 'approver', roles: ['APPROVER'] };
const lead: Principal = { id: 'lead', roles: ['CREATOR', 'APPROVER'] };
const admin: Principal = { id: 'admin', roles: ['ADMIN'] };
const policy = new PurchaseOrderPolicy();

describe('purchase order authorization policy', () => {
  it('lets a creator read and edit only their own draft or rejected orders', () => {
    expect(() =>
      policy.assertReadable(creator, { createdById: creator.id, status: 'DRAFT' }),
    ).not.toThrow();
    expect(() =>
      policy.assertEditable(creator, { createdById: creator.id, status: 'DRAFT' }),
    ).not.toThrow();
    expect(() =>
      policy.assertEditable(creator, { createdById: creator.id, status: 'REJECTED' }),
    ).not.toThrow();
    expect(() =>
      policy.assertReadable(creator, { createdById: secondCreator.id, status: 'DRAFT' }),
    ).toThrow(NotFoundException);
    expect(() =>
      policy.assertEditable(creator, { createdById: secondCreator.id, status: 'DRAFT' }),
    ).toThrow(NotFoundException);
    expect(() =>
      policy.assertEditable(creator, { createdById: creator.id, status: 'SUBMITTED' }),
    ).toThrow(ConflictException);
  });

  it('allows an approver to read submitted orders and only decisions they made', () => {
    expect(() =>
      policy.assertReadable(approver, { createdById: creator.id, status: 'SUBMITTED' }),
    ).not.toThrow();
    expect(() =>
      policy.assertReadable(approver, {
        createdById: creator.id,
        status: 'APPROVED',
        actions: [{ actorId: approver.id, action: 'APPROVED' }],
      }),
    ).not.toThrow();
    expect(() =>
      policy.assertReadable(approver, { createdById: creator.id, status: 'DRAFT' }),
    ).toThrow(NotFoundException);
    expect(() =>
      policy.assertReadable(approver, {
        createdById: creator.id,
        status: 'REJECTED',
        actions: [{ actorId: secondCreator.id, action: 'REJECTED' }],
      }),
    ).toThrow(NotFoundException);
  });

  it('prevents a lead from deciding their own purchase order even with both roles', () => {
    expect(() =>
      policy.assertDecidable(lead, { createdById: lead.id, status: 'SUBMITTED' }),
    ).toThrow(ForbiddenException);
    expect(() =>
      policy.assertDecidable(approver, { createdById: creator.id, status: 'SUBMITTED' }),
    ).not.toThrow();
    expect(() =>
      policy.assertDecidable(creator, { createdById: secondCreator.id, status: 'SUBMITTED' }),
    ).toThrow(ForbiddenException);
    expect(() =>
      policy.assertDecidable(approver, { createdById: creator.id, status: 'APPROVED' }),
    ).toThrow(ConflictException);
  });

  it('denies Admin draft access without granting creator or approver actions', () => {
    expect(() =>
      policy.assertReadable(admin, { createdById: creator.id, status: 'DRAFT' }),
    ).toThrow(NotFoundException);
    expect(() =>
      policy.assertEditable(admin, { createdById: creator.id, status: 'DRAFT' }),
    ).toThrow(NotFoundException);
    expect(() =>
      policy.assertDecidable(admin, { createdById: creator.id, status: 'SUBMITTED' }),
    ).toThrow(ForbiddenException);
  });
});
