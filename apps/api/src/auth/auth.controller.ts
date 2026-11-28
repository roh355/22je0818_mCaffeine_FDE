import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { loginInputSchema } from '@po/contracts';
import type { Request, Response } from 'express';
import { parseInput } from '../common/parse-input.js';
import { AuthService } from './auth.service.js';
import type { AuthenticatedRequest } from './principal.js';
import { Public } from './public.decorator.js';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  login(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.login(parseInput(loginInputSchema, body), request, response);
  }

  @Get('me')
  me(@Req() request: AuthenticatedRequest) {
    const session = request.authentication!;
    return {
      user: session.user,
      accessExpiresAt: session.accessExpiresAt.toISOString(),
      sessionExpiresAt: session.sessionExpiresAt.toISOString(),
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.auth.refresh(request, response);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(request, response);
  }
}
