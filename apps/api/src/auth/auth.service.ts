import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcrypt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import type { CurrentUser, LoginInput } from '@po/contracts';
import { DatabaseService } from '../database/database.service.js';
import type { User } from '../generated/prisma/client.js';
import { ACCESS_COOKIE, ACCESS_SECONDS, REFRESH_COOKIE, SESSION_MS } from './auth.constants.js';
import type { AuthenticatedRequest } from './principal.js';

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const newRefreshToken = () => randomBytes(32).toString('hex');
export const safeUser = (
  user: Pick<User, 'id' | 'username' | 'displayName' | 'roles' | 'status'>,
): CurrentUser => ({
  id: user.id,
  username: user.username,
  displayName: user.displayName,
  roles: user.roles,
  status: user.status,
});

export function readCookie(request: Request, name: string): string | undefined {
  const value: unknown = request.cookies?.[name];
  return typeof value === 'string' && value.length <= 4096 ? value : undefined;
}

@Injectable()
export class AuthService {
  private readonly dummyHash = hash(randomBytes(32).toString('hex'), 12);
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      sameSite: 'lax',
      path: '/',
    };
  }

  private async issue(
    response: Response,
    user: User,
    session: { id: string; expiresAt: Date },
    refreshToken: string,
  ) {
    const expiresIn = Math.min(
      ACCESS_SECONDS,
      Math.floor((session.expiresAt.getTime() - Date.now()) / 1000),
    );
    if (expiresIn < 1) throw new UnauthorizedException('Your session has expired. Sign in again.');
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, sid: session.id },
      { expiresIn, jwtid: randomUUID() },
    );
    const payload = this.jwt.decode<{ exp: number }>(accessToken);
    const accessExpiresAt = new Date(payload.exp * 1000);
    response.cookie(ACCESS_COOKIE, accessToken, {
      ...this.cookieOptions(),
      expires: accessExpiresAt,
    });
    response.cookie(REFRESH_COOKIE, refreshToken, {
      ...this.cookieOptions(),
      expires: session.expiresAt,
    });
    return {
      user: safeUser(user),
      accessExpiresAt: accessExpiresAt.toISOString(),
      sessionExpiresAt: session.expiresAt.toISOString(),
    };
  }

  async login(input: LoginInput, request: Request, response: Response) {
    const user = await this.db.client.user.findUnique({ where: { username: input.username } });
    const valid = await compare(input.password, user?.passwordHash ?? (await this.dummyHash));
    if (!valid || !user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException(
        'The username or password is incorrect, or the account is inactive.',
      );
    }
    const refreshToken = newRefreshToken();
    const previousRefresh = readCookie(request, REFRESH_COOKIE);
    const result = await this.db.client.$transaction(async (tx) => {
      // Serialize against an Admin deactivating this account during bcrypt verification.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (current.status !== 'ACTIVE') throw new UnauthorizedException('This account is inactive.');
      if (previousRefresh)
        await tx.authSession.updateMany({
          where: { refreshTokenHash: tokenHash(previousRefresh), revokedAt: null },
          data: { revokedAt: new Date() },
        });
      const session = await tx.authSession.create({
        data: {
          userId: user.id,
          refreshTokenHash: tokenHash(refreshToken),
          expiresAt: new Date(Date.now() + SESSION_MS),
        },
      });
      return { user: current, session };
    });
    return this.issue(response, result.user, result.session, refreshToken);
  }

  async authenticate(request: AuthenticatedRequest) {
    const token = readCookie(request, ACCESS_COOKIE);
    if (!token) throw new UnauthorizedException('Sign in to continue.');
    let payload: { sub?: string; sid?: string; exp?: number };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Your session needs to be refreshed.');
    }
    if (
      !payload.sub ||
      !payload.sid ||
      typeof payload.exp !== 'number' ||
      !/^[0-9a-f-]{36}$/i.test(payload.sub) ||
      !/^[0-9a-f-]{36}$/i.test(payload.sid)
    ) {
      throw new UnauthorizedException('Invalid session.');
    }
    const session = await this.db.client.authSession.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });
    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Your session has ended. Sign in again.');
    }
    request.user = { id: session.user.id, roles: session.user.roles };
    request.authentication = {
      sessionId: session.id,
      user: safeUser(session.user),
      accessExpiresAt: new Date(payload.exp * 1000),
      sessionExpiresAt: session.expiresAt,
    };
  }

  async refresh(request: Request, response: Response) {
    const oldToken = readCookie(request, REFRESH_COOKIE);
    if (!oldToken || !/^[a-f0-9]{64}$/.test(oldToken))
      throw new UnauthorizedException('Sign in to continue.');
    const oldHash = tokenHash(oldToken);
    const nextToken = newRefreshToken();
    const result = await this.db.client.$transaction(async (tx) => {
      const existing = await tx.authSession.findUnique({ where: { refreshTokenHash: oldHash } });
      if (!existing) throw new UnauthorizedException('Your session has ended. Sign in again.');
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${existing.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: existing.userId } });
      if (user.status !== 'ACTIVE') throw new UnauthorizedException('This account is inactive.');
      const updated = await tx.authSession.updateMany({
        where: {
          id: existing.id,
          refreshTokenHash: oldHash,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { refreshTokenHash: tokenHash(nextToken) },
      });
      if (updated.count !== 1)
        throw new UnauthorizedException('Your session has ended. Sign in again.');
      return { user, session: existing };
    });
    return this.issue(response, result.user, result.session, nextToken);
  }

  async logout(request: Request, response: Response) {
    const refresh = readCookie(request, REFRESH_COOKIE);
    const access = readCookie(request, ACCESS_COOKIE);
    let sessionId: string | undefined;
    if (access) {
      try {
        const payload = await this.jwt.verifyAsync<{ sid?: string }>(access, {
          ignoreExpiration: true,
        });
        if (payload.sid && /^[0-9a-f-]{36}$/i.test(payload.sid)) sessionId = payload.sid;
      } catch {
        /* Invalid cookies are still cleared, but never trusted for revocation. */
      }
    }
    const conditions = [
      ...(refresh ? [{ refreshTokenHash: tokenHash(refresh) }] : []),
      ...(sessionId ? [{ id: sessionId }] : []),
    ];
    if (conditions.length)
      await this.db.client.authSession.updateMany({
        where: { OR: conditions, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    response.clearCookie(ACCESS_COOKIE, this.cookieOptions());
    response.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }
}
