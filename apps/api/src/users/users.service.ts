import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { hash } from 'bcrypt';
import type { CreateUserInput, ManagedUser, UpdateUserInput } from '@po/contracts';
import { PinoLogger } from 'nestjs-pino';
import { DatabaseService } from '../database/database.service.js';
import { safeUser } from '../auth/auth.service.js';

const userSelect = {
  id: true,
  username: true,
  displayName: true,
  roles: true,
  status: true,
  version: true,
  createdAt: true,
  updatedAt: true,
} as const;
type UserRecord = Omit<ManagedUser, 'createdAt' | 'updatedAt'> & {
  createdAt: Date;
  updatedAt: Date;
};
const serialize = (user: UserRecord): ManagedUser => ({
  ...safeUser(user),
  version: user.version,
  createdAt: user.createdAt.toISOString(),
  updatedAt: user.updatedAt.toISOString(),
});

@Injectable()
export class UsersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly logger: PinoLogger,
  ) {}

  async list(query: { page: number; perPage: number; search: string }) {
    const where = query.search
      ? {
          OR: [
            { username: { contains: query.search, mode: 'insensitive' as const } },
            { displayName: { contains: query.search, mode: 'insensitive' as const } },
          ],
        }
      : {};
    const [total, users] = await this.db.client.$transaction(
      [
        this.db.client.user.count({ where }),
        this.db.client.user.findMany({
          where,
          select: userSelect,
          orderBy: { username: 'asc' },
          skip: (query.page - 1) * query.perPage,
          take: query.perPage,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { items: users.map(serialize), total, page: query.page, perPage: query.perPage };
  }

  async create(actorId: string, input: CreateUserInput) {
    const passwordHash = await hash(input.initialPassword, 12);
    let created: UserRecord;
    try {
      created = await this.db.client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${actorId}::uuid FOR UPDATE`;
        const actor = await tx.user.findUnique({ where: { id: actorId }, select: userSelect });
        if (!actor || actor.status !== 'ACTIVE' || !actor.roles.includes('ADMIN'))
          throw new ForbiddenException('An active Admin role is required.');
        return tx.user.create({
          data: {
            username: input.username,
            displayName: input.displayName,
            passwordHash,
            roles: [...input.roles].sort(),
          },
          select: userSelect,
        });
      });
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          message: 'That username is already in use.',
          fields: { username: 'Choose another username.' },
        });
      }
      throw error;
    }
    this.logger.info(
      { actorId, targetId: created.id, roles: created.roles },
      'User account created',
    );
    return serialize(created);
  }

  async update(actorId: string, targetId: string, input: UpdateUserInput) {
    if (actorId === targetId)
      throw new ForbiddenException('Another administrator must update your account.');
    const result = await this.db.client.$transaction(async (tx) => {
      // A consistent lock order also serializes two administrators editing each other.
      await tx.$queryRaw`SELECT id FROM users WHERE id IN (${actorId}::uuid, ${targetId}::uuid) ORDER BY id FOR UPDATE`;
      const actor = await tx.user.findUnique({ where: { id: actorId }, select: userSelect });
      if (!actor || actor.status !== 'ACTIVE' || !actor.roles.includes('ADMIN'))
        throw new ForbiddenException('An active Admin role is required.');
      const target = await tx.user.findUnique({ where: { id: targetId }, select: userSelect });
      if (!target) throw new NotFoundException('User not found.');
      if (target.version !== input.expectedVersion)
        throw new ConflictException(
          'This account was changed by another administrator. Reload the row before saving.',
        );
      const roles = [...input.roles].sort();
      const changed =
        target.status !== input.status || [...target.roles].sort().join(',') !== roles.join(',');
      if (!changed) return target;
      const updated = await tx.user.update({
        where: { id: targetId },
        data: { roles, status: input.status, version: { increment: 1 } },
        select: userSelect,
      });
      if (input.status === 'INACTIVE')
        await tx.authSession.updateMany({
          where: { userId: targetId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      return updated;
    });
    this.logger.info(
      { actorId, targetId, status: result.status, roles: result.roles },
      'User permissions saved',
    );
    return serialize(result);
  }
}
