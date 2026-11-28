import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[issue.path.join('.') || 'form'] ??= issue.message;
  throw new BadRequestException({ message: 'Check the submitted fields.', fields });
}
