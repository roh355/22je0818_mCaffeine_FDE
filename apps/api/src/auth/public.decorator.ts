import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_ROUTE = 'auth:isPublic';

// The global authentication guard must honor this explicit opt-out.
export const Public = () => SetMetadata(IS_PUBLIC_ROUTE, true);
