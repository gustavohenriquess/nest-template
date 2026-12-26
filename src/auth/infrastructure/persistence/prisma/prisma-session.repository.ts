import { Injectable } from '@nestjs/common';
import type { Session as PrismaSession } from '@prisma/client';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { Session } from '@/auth/domain/entities';
import {
  CleanableRepository,
  type CreateSessionInput,
  SessionRepository,
  type UpdateSessionActivityInput,
} from '@/auth/domain/repositories';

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
      data: {
        id: input.id,
        userId: input.userId,
        currentJti: input.currentJti,
        deviceName: input.deviceName ?? null,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        expiresAt: input.expiresAt,
      },
    });

    return this.mapToDomain(record);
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

  async revokeMany(sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) {
      return;
    }

    await this.prisma.session.updateMany({
      where: { id: { in: sessionIds }, revokedAt: null },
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
