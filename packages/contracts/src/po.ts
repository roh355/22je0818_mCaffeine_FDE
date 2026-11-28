import { z } from 'zod';

export const roleSchema = z.enum(['CREATOR', 'APPROVER', 'ADMIN']);
export const poStatusSchema = z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']);
export const poActionSchema = z.enum(['CREATED', 'UPDATED', 'SUBMITTED', 'APPROVED', 'REJECTED']);
export const poTabSchema = z.enum(['ALL', 'MINE', 'PENDING_REVIEW', 'REVIEWED']);
export const PO_TABS = [
  { key: 'ALL', label: 'All', role: 'ADMIN' },
  { key: 'MINE', label: 'Mine', role: 'CREATOR' },
  { key: 'PENDING_REVIEW', label: 'Pending review', role: 'APPROVER' },
  { key: 'REVIEWED', label: 'Reviewed', role: 'APPROVER' },
] as const satisfies readonly { key: PoTab; label: string; role: Role }[];

// The future list query must apply this grouping in SQL before pagination.
// Within a group, order by updatedAt DESC, then id ASC for deterministic pages.
export const MINE_STATUS_PRIORITY: Readonly<Record<PoStatus, number>> = {
  DRAFT: 0,
  REJECTED: 0,
  SUBMITTED: 1,
  APPROVED: 2,
};
export const poNumberSchema = z.string().trim().toUpperCase().min(1).max(100);

export const PO_NUMBER_EXISTS_MESSAGE =
  'A PO with this number already exists. Check the number before saving.';

// Safe for an upload preview: never include the existing PO's ID, owner, or data.
export const duplicatePoNumberIssueSchema = z.strictObject({
  code: z.literal('PO_NUMBER_EXISTS'),
  field: z.literal('poNumber'),
  message: z.literal(PO_NUMBER_EXISTS_MESSAGE),
});
export const poNumberAvailabilitySchema = z.strictObject({
  poNumber: poNumberSchema,
  exists: z.boolean(),
});
export const rejectionInputSchema = z.object({
  reason: z.string().trim().min(1, 'A rejection reason is required').max(2000),
});

export type Role = z.infer<typeof roleSchema>;
export type PoStatus = z.infer<typeof poStatusSchema>;
export type PoAction = z.infer<typeof poActionSchema>;
export type PoTab = z.infer<typeof poTabSchema>;
export type DuplicatePoNumberIssue = z.infer<typeof duplicatePoNumberIssueSchema>;
export type PoNumberAvailability = z.infer<typeof poNumberAvailabilitySchema>;
