import { z } from 'zod';
import { poStatusSchema, poTabSchema } from './po.js';

export const purchaseOrderListQuerySchema = z.strictObject({
  tab: poTabSchema,
  search: z.string().trim().max(120).default(''),
  status: poStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(20),
});

export const purchaseOrderListItemSchema = z.strictObject({
  id: z.uuid(),
  poNumber: z.string(),
  poDate: z.union([z.literal(''), z.iso.date()]),
  vendorName: z.string(),
  documentTotal: z.string().regex(/^(?:|\d+\.\d{2})$/),
  status: poStatusSchema,
  updatedAt: z.iso.datetime(),
  itemCount: z.number().int().nonnegative(),
  createdBy: z.strictObject({ id: z.uuid(), username: z.string(), displayName: z.string() }),
});

export const purchaseOrderListResponseSchema = z.strictObject({
  items: z.array(purchaseOrderListItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  perPage: z.number().int().positive(),
});
export type PurchaseOrderListQuery = z.infer<typeof purchaseOrderListQuerySchema>;
export type PurchaseOrderListItem = z.infer<typeof purchaseOrderListItemSchema>;
