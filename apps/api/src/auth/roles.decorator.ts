import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import type { Role } from '@po/contracts';
import { REQUIRED_ROLES, RolesGuard } from './roles.guard.js';

// Multiple arguments mean any listed role. Resource policies add ownership/state rules.
export const Roles = (...roles: [Role, ...Role[]]) =>
  applyDecorators(SetMetadata(REQUIRED_ROLES, roles), UseGuards(RolesGuard));
