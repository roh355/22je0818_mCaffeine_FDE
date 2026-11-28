import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PoAction, PoStatus } from '@po/contracts';
import type { Principal } from '../auth/principal.js';

export interface PurchaseOrderResource {
  createdById: string;
  status: PoStatus;
  // Load from persisted history when evaluating Reviewed access. Never accept from a body.
  actions?: readonly { actorId: string; action: PoAction }[];
}

// Call again with the current row inside each write transaction. Route guards alone
// cannot decide ownership or protect against concurrent state changes.
export class PurchaseOrderPolicy {
  canRead(actor: Principal, po: PurchaseOrderResource): boolean {
    return (
      (actor.roles.includes('ADMIN') && po.status !== 'DRAFT') ||
      (actor.roles.includes('CREATOR') && po.createdById === actor.id) ||
      (actor.roles.includes('APPROVER') &&
        (po.status === 'SUBMITTED' ||
          ((po.status === 'APPROVED' || po.status === 'REJECTED') &&
            !!po.actions?.some(
              (action) =>
                action.actorId === actor.id &&
                (action.action === 'APPROVED' || action.action === 'REJECTED'),
            ))))
    );
  }

  assertReadable(actor: Principal, po: PurchaseOrderResource): void {
    if (!this.canRead(actor, po)) throw new NotFoundException('Purchase order not found');
  }

  assertEditable(actor: Principal, po: PurchaseOrderResource): void {
    this.assertOwnCreator(actor, po);
    if (po.status !== 'DRAFT' && po.status !== 'REJECTED') {
      throw new ConflictException('Only draft or rejected purchase orders can be edited');
    }
  }

  assertSubmittable(actor: Principal, po: PurchaseOrderResource): void {
    this.assertEditable(actor, po);
  }

  assertDecidable(actor: Principal, po: PurchaseOrderResource): void {
    if (!actor.roles.includes('APPROVER') || actor.id === po.createdById) {
      throw new ForbiddenException('You cannot approve or reject this purchase order');
    }
    if (po.status !== 'SUBMITTED') {
      throw new ConflictException('Only submitted purchase orders can be approved or rejected');
    }
  }

  private assertOwnCreator(actor: Principal, po: PurchaseOrderResource): void {
    if (!actor.roles.includes('CREATOR') || po.createdById !== actor.id) {
      throw new NotFoundException('Purchase order not found');
    }
  }
}
