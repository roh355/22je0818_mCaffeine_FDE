import { z } from 'zod';
import { roleSchema } from './po.js';

export const userStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export const loginInputSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Enter your username')
    .max(80)
    .regex(
      /^[a-z0-9][a-z0-9_.-]+$/,
      'Use letters, numbers, dots, underscores or hyphens in your username',
    ),
  password: z
    .string()
    .min(1, 'Enter your password')
    .refine(
      (value) => new TextEncoder().encode(value).length <= 72,
      'Password must be at most 72 bytes',
    ),
});
export const currentUserSchema = z.strictObject({
  id: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  roles: z.array(roleSchema),
  status: userStatusSchema,
});
export const authSessionSchema = z.strictObject({
  user: currentUserSchema,
  accessExpiresAt: z.iso.datetime(),
  sessionExpiresAt: z.iso.datetime(),
});
export const managedUserSchema = currentUserSchema.extend({
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const usersListQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  perPage: z.coerce.number().int().min(1).max(50).default(20),
  search: z.string().trim().max(80).default(''),
});
export const usersListResponseSchema = z.strictObject({
  items: z.array(managedUserSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  perPage: z.number().int().positive(),
});
export const updateUserInputSchema = z.strictObject({
  roles: z
    .array(roleSchema)
    .max(3)
    .refine((roles) => new Set(roles).size === roles.length, 'Roles must be unique'),
  status: userStatusSchema,
  expectedVersion: z.number().int().positive(),
});
export const createUserInputSchema = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Enter a username')
    .max(80)
    .regex(
      /^[a-z0-9][a-z0-9_.-]+$/,
      'Use letters, numbers, dots, underscores or hyphens in the username',
    ),
  displayName: z.string().trim().min(1, 'Enter a display name').max(120),
  initialPassword: z
    .string()
    .min(12, 'Use at least 12 characters for the initial password')
    .refine(
      (value) => new TextEncoder().encode(value).length <= 72,
      'Password must be at most 72 bytes',
    ),
  roles: z
    .array(roleSchema)
    .min(1, 'Select at least one role')
    .max(3)
    .refine((roles) => new Set(roles).size === roles.length, 'Roles must be unique'),
});
export type LoginInput = z.infer<typeof loginInputSchema>;
export type CurrentUser = z.infer<typeof currentUserSchema>;
export type AuthSession = z.infer<typeof authSessionSchema>;
export type ManagedUser = z.infer<typeof managedUserSchema>;
export type UsersListResponse = z.infer<typeof usersListResponseSchema>;
export type UpdateUserInput = z.infer<typeof updateUserInputSchema>;
export type CreateUserInput = z.infer<typeof createUserInputSchema>;
