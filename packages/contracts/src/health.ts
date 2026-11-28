import { z } from 'zod';

export const dependencyHealthSchema = z.object({
  status: z.enum(['up', 'down']),
  latencyMs: z.number().int().nonnegative(),
});

export const healthResponseSchema = z
  .object({
    status: z.enum(['ok', 'error']),
    checkedAt: z.iso.datetime(),
    checks: z.object({
      database: dependencyHealthSchema,
      objectStorage: dependencyHealthSchema,
    }),
  })
  .refine(
    (value) =>
      value.status ===
      (value.checks.database.status === 'up' && value.checks.objectStorage.status === 'up'
        ? 'ok'
        : 'error'),
    { message: 'Overall status must match dependency checks' },
  );

export type DependencyHealth = z.infer<typeof dependencyHealthSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
