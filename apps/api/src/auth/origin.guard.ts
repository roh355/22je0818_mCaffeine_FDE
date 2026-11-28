import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

// Cookie authentication requires CSRF protection on every mutation, including login/logout.
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
    if (request.get('origin') !== this.config.getOrThrow<string>('APP_ORIGIN')) {
      throw new ForbiddenException('This request must come from the application.');
    }
    return true;
  }
}
