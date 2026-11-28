import { ForbiddenException } from '@nestjs/common';
import { PO_TABS, type PoTab } from '@po/contracts';
import type { Prisma } from '../generated/prisma/client.js';
import type { Principal } from '../auth/principal.js';

const reviewedScope = (actorId: string): Prisma.PurchaseOrderWhereInput => ({
  status: { in: ['APPROVED', 'REJECTED'] },
  actions: { some: { actorId, action: { in: ['APPROVED', 'REJECTED'] } } },
});

// Query scopes enforce visibility before pagination/counts, including original/history lookups.
// These helpers prepare the policy; PO list/detail HTTP endpoints are not implemented yet.
export function purchaseOrderReadScope(actor: Principal): Prisma.PurchaseOrderWhereInput {
  if (actor.roles.includes('ADMIN')) return {};
  const scopes: Prisma.PurchaseOrderWhereInput[] = [];
  if (actor.roles.includes('CREATOR')) scopes.push({ createdById: actor.id });
  if (actor.roles.includes('APPROVER'))
    scopes.push({ status: 'SUBMITTED' }, reviewedScope(actor.id));
  return scopes.length ? { OR: scopes } : { id: { in: [] } };
}

export function purchaseOrderTabScope(
  actor: Principal,
  tab: PoTab,
): Prisma.PurchaseOrderWhereInput {
  const definition = PO_TABS.find((candidate) => candidate.key === tab);
  if (!definition || !actor.roles.includes(definition.role))
    throw new ForbiddenException('You do not have access to this purchase order tab.');
  switch (tab) {
    case 'ALL':
      return {};
    case 'MINE':
      return { createdById: actor.id };
    case 'PENDING_REVIEW':
      return { status: 'SUBMITTED' };
    case 'REVIEWED':
      return reviewedScope(actor.id);
  }
}
