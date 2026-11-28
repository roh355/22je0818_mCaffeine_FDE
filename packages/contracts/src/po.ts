import { z } from 'zod';

export const roleSchema = z.enum(['CREATOR', 'APPROVER', 'ADMIN']);
export const poStatusSchema = z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']);
export const poActionSchema = z.enum(['CREATED', 'UPDATED', 'SUBMITTED', 'APPROVED', 'REJECTED']);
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
export type DuplicatePoNumberIssue = z.infer<typeof duplicatePoNumberIssueSchema>;
export type PoNumberAvailability = z.infer<typeof poNumberAvailabilitySchema>;
