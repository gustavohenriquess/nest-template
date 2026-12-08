import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { RefreshToken as PrismaRefreshToken } from '@prisma/client';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { RefreshToken } from '@/auth/domain/entities';
import {
  CleanableRepository,
  RefreshTokenRepository,
} from '@/auth/domain/repositories';

@Injectable()
export class PostgresRefreshTokenRepository
  implements RefreshTokenRepository, CleanableRepository
{
  constructor(private readonly prisma: PrismaService) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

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

  async create(userId: string, jti: string, expiresAt: Date): Promise<string> {
    const rawToken = randomBytes(32).toString('hex');
    const hashedToken = this.hashToken(rawToken);

    await this.prisma.refreshToken.create({
      data: {
        token: hashedToken,
        userId,
        jti,
        expiresAt,
      },
    });

    return rawToken;
  }

  async findByToken(token: string): Promise<RefreshToken | null> {
    const hashedToken = this.hashToken(token);
    const record = await this.prisma.refreshToken.findUnique({
      where: { token: hashedToken },
    });

    return record ? this.mapToDomain(record) : null;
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
