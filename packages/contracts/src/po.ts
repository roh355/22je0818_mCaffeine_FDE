import { z } from 'zod';

export const roleSchema = z.enum(['CREATOR', 'APPROVER', 'ADMIN']);
export const poStatusSchema = z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']);
export const poActionSchema = z.enum([
  'CREATED',
  'UPDATED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'RESUBMITTED',
]);
export const rejectionInputSchema = z.object({
  reason: z.string().trim().min(1, 'A rejection reason is required').max(2000),
});

export type Role = z.infer<typeof roleSchema>;
export type PoStatus = z.infer<typeof poStatusSchema>;
export type PoAction = z.infer<typeof poActionSchema>;
