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
        jti: record.jti,
        isRevoked: record.isRevoked,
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
  ): Promise<void> {
    await this.prisma.refreshToken.create({
      data: {
        token: tokenHash,
        userId,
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
        data: { isRevoked: true },
      });

      if (revoked.count !== 1) {
        return false;
      }

      await tx.refreshToken.create({
        data: {
          token: newToken.tokenHash,
          userId: newToken.userId,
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

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, isRevoked: false },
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
