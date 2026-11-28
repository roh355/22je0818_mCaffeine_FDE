import type { Role } from '@po/contracts';
import type { Request } from 'express';

// Populated by the JWT guard after verification and an active-user lookup.
// Request bodies and unverified token payloads must never construct this actor.
export interface Principal {
  id: string;
  roles: readonly Role[];
}

export interface AuthenticatedRequest extends Request {
  user?: Principal;
  authentication?: {
    sessionId: string;
    accessExpiresAt: Date;
    sessionExpiresAt: Date;
    user: import('@po/contracts').CurrentUser;
  };
}
