import { healthResponseSchema } from '@po/contracts';
import { API_BASE_URL } from './http.js';

export async function getHealth() {
  const response = await fetch(`${API_BASE_URL}/health`, { cache: 'no-store' });
  if (response.status !== 200 && response.status !== 503)
    throw new Error('Unable to check system health');
  return healthResponseSchema.parse(await response.json());
}
