import { Injectable } from '@nestjs/common';
import type { RefreshToken as PrismaRefreshToken } from '@prisma/client';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { RefreshToken } from '@/auth/domain/entities';
import {
  CleanableRepository,
  type RefreshTokenRotationInput,
  RefreshTokenRepository,
} from '@/auth/domain/repositories';

@Injectable()
export class PrismaRefreshTokenRepository
  implements RefreshTokenRepository, CleanableRepository
{
  constructor(private readonly prisma: PrismaService) {}

  private mapToDomain(record: PrismaRefreshToken): RefreshToken {
    return RefreshToken.create(
      {
        token: record.token,
        userId: record.userId,
        sessionId: record.sessionId,
        jti: record.jti,
        isRevoked: record.isRevoked,
        rotatedAt: record.rotatedAt,
        expiresAt: record.expiresAt,
        createdAt: record.createdAt,
      },
      new UniqueEntityId(record.id),
    );
  }

  async create(
    tokenHash: string,
    userId: string,
    jti: string,
    expiresAt: Date,
    sessionId?: string | null,
  ): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        token: tokenHash,
        userId,
        sessionId: sessionId ?? null,
        jti,
        expiresAt,
      },
    });
  }

  async findByToken(tokenHash: string): Promise<RefreshToken | null> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { token: tokenHash },
    });

    return record ? this.mapToDomain(record) : null;
  }

  async rotate(
    oldTokenId: string,
    newToken: RefreshTokenRotationInput,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: oldTokenId, isRevoked: false },
        data: { isRevoked: true, rotatedAt: new Date() },
      });

      if (revoked.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          token: newToken.tokenHash,
          userId: newToken.userId,
          sessionId: newToken.sessionId ?? null,
          jti: newToken.jti,
          expiresAt: newToken.expiresAt,
        },
      });

      return true;
    });
  }

  async issueWithinReuseInterval(
    rotatedTokenId: string,
    newToken: RefreshTokenRotationInput & { sessionId: string },
    rotatedSince: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      // Row-locks the session, so a concurrent logout either commits first
      // (and this fails) or waits for this transaction
      const session = await tx.session.updateMany({
        where: {
          id: newToken.sessionId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { lastUsedAt: now },
      });
      if (session.count !== 1) {
        return false;
      }

      // Consumes the tolerance: clearing rotatedAt means a third
      // presentation of the old token takes the reuse-detection path
      const consumed = await tx.refreshToken.updateMany({
        where: {
          id: rotatedTokenId,
          sessionId: newToken.sessionId,
          isRevoked: true,
          rotatedAt: { gte: rotatedSince },
          expiresAt: { gt: now },
        },
        data: { rotatedAt: null },
      });
      if (consumed.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          token: newToken.tokenHash,
          userId: newToken.userId,
          sessionId: newToken.sessionId,
          jti: newToken.jti,
          expiresAt: newToken.expiresAt,
        },
      });

      return true;
    });
  }

  async revoke(tokenId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { id: tokenId },
      data: { isRevoked: true },
    });
  }

  async revokeByJti(jti: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { jti, isRevoked: false },
      data: { isRevoked: true },
    });
  }

  async revokeBySessionId(sessionId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { sessionId, isRevoked: false },
      data: { isRevoked: true },
    });
  }

  async revokeBySessionIds(sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) {
      return;
    }

    await this.prisma.refreshToken.updateMany({
      where: { sessionId: { in: sessionIds }, isRevoked: false },
      data: { isRevoked: true },
    });
  }

  async revokeAllForUser(
    userId: string,
    exceptSessionId?: string,
  ): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        isRevoked: false,
        ...(exceptSessionId ? { sessionId: { not: exceptSessionId } } : {}),
      },
      data: { isRevoked: true },
    });
  }

  async cleanupExpired(): Promise<number> {
    const result = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }
}
