import { z } from 'zod';

// Server-created storage metadata. This is not an upload/edit request contract:
// clients must never choose the bucket, object key, hash, or upload timestamp.
export const storedPdfSchema = z.strictObject({
  bucket: z.string().trim().min(1).max(63),
  key: z.string().min(1).max(1024),
  filename: z.string().trim().min(1).max(255),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024),
  contentType: z.literal('application/pdf'),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  uploadedAt: z.iso.datetime(),
});

export type StoredPdf = z.infer<typeof storedPdfSchema>;
