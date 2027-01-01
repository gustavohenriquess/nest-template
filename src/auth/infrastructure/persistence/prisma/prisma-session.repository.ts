import { Injectable } from '@nestjs/common';
import type { Session as PrismaSession } from '@prisma/client';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Session } from '@/auth/domain/entities';
import {
  CleanableRepository,
  type CreatedWithinLimit,
  type CreateSessionInput,
  SessionRepository,
  type SessionLimit,
  type UpdateSessionActivityInput,
} from '@/auth/domain/repositories';
import { sessionRevocationKey } from '@/auth/domain/repositories/blacklist.repository';

@Injectable()
export class PrismaSessionRepository
  implements SessionRepository, CleanableRepository
{
  constructor(private readonly prisma: PrismaService) {}

  private mapToDomain(record: PrismaSession): Session {
    return Session.create(
      {
        userId: record.userId,
        currentJti: record.currentJti,
        deviceName: record.deviceName,
        ipAddress: record.ipAddress,
        userAgent: record.userAgent,
        lastUsedAt: record.lastUsedAt,
        expiresAt: record.expiresAt,
        revokedAt: record.revokedAt,
        createdAt: record.createdAt,
      },
      new UniqueEntityId(record.id),
    );
  }

  async create(input: CreateSessionInput): Promise<Session> {
    const record = await this.prisma.session.create({
      data: toCreateData(input),
    });

    return this.mapToDomain(record);
  }

  async createWithinLimit(
    input: CreateSessionInput,
    {
      maxActiveSessions,
      revokedAccessExpiresAt,
      verifiedPasswordHash,
    }: SessionLimit,
  ): Promise<CreatedWithinLimit | null> {
    return this.prisma.$transaction(async (tx) => {
      // One login per user at a time: without the lock two logins read the
      // same count and both create, passing the limit. Released on commit
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`;
      // FOR SHARE makes a password or status update wait for this commit, so
      // the revocation that follows it sees the new session; an update that
      // committed first shows here as another hash or status
      const [user] = await tx.$queryRaw<{ password: string | null }[]>`
        SELECT "password" FROM "auth"."users"
        WHERE "id" = ${input.userId} AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
        FOR SHARE`;
      if (
        !user ||
        (verifiedPasswordHash !== undefined &&
          user.password !== verifiedPasswordHash)
      ) {
        return null;
      }
      const now = new Date();
      const active = await tx.session.findMany({
        where: {
          userId: input.userId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { lastUsedAt: 'desc' },
        select: { id: true, currentJti: true },
      });
      // Keeps the maxActiveSessions - 1 most recently used, room for the new one
      const evicted = active.slice(maxActiveSessions - 1);
      const evictedSessionIds = evicted.map(({ id }) => id);

      if (evicted.length > 0) {
        // Blacklist (as BlacklistRepository.revokeMany) and revocation of the
        // refresh tokens and sessions, in this transaction
        await tx.blacklistedToken.createMany({
          data: evicted.flatMap(({ id, currentJti }) => [
            { jti: currentJti, expiresAt: revokedAccessExpiresAt },
            {
              jti: sessionRevocationKey(id),
              expiresAt: revokedAccessExpiresAt,
            },
          ]),
          skipDuplicates: true,
        });
        await tx.refreshToken.updateMany({
          where: { sessionId: { in: evictedSessionIds }, isRevoked: false },
          data: { isRevoked: true },
        });
        await tx.session.updateMany({
          where: { id: { in: evictedSessionIds }, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      const record = await tx.session.create({ data: toCreateData(input) });
      return { session: this.mapToDomain(record), evictedSessionIds };
    });
  }

  async findById(sessionId: string): Promise<Session | null> {
    const record = await this.prisma.session.findUnique({
      where: { id: sessionId },
    });

    return record ? this.mapToDomain(record) : null;
  }

  async findActiveByUserId(userId: string): Promise<Session[]> {
    const records = await this.prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastUsedAt: 'desc' },
    });

    return records.map((record) => this.mapToDomain(record));
  }

  async updateActivity(
    sessionId: string,
    input: UpdateSessionActivityInput,
  ): Promise<void> {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: {
        currentJti: input.currentJti,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        expiresAt: input.expiresAt,
        lastUsedAt: input.lastUsedAt ?? new Date(),
      },
    });
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeByCurrentJti(jti: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { currentJti: jti, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllForUser(
    userId: string,
    exceptSessionId?: string,
  ): Promise<void> {
    await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
  }

  async cleanupExpired(): Promise<number> {
    const result = await this.prisma.session.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }
}

function toCreateData(input: CreateSessionInput) {
  return {
    id: input.id,
    userId: input.userId,
    currentJti: input.currentJti,
    deviceName: input.deviceName ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
    expiresAt: input.expiresAt,
  };
}
