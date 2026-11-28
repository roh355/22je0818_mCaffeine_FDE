import { healthResponseSchema } from '@po/contracts';

export async function getHealth() {
  const response = await fetch('/health', { cache: 'no-store' });
  if (response.status !== 200 && response.status !== 503)
    throw new Error('Unable to check system health');
  return healthResponseSchema.parse(await response.json());
}
