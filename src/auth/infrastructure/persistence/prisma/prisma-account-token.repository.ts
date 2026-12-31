import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import type {
  AccountTokenRepository,
  AccountTokenType,
  CleanableRepository,
} from '@/auth/domain/repositories';

@Injectable()
export class PrismaAccountTokenRepository
  implements AccountTokenRepository, CleanableRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async replace(input: {
    userId: string;
    type: AccountTokenType;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.accountToken.deleteMany({
        where: { userId: input.userId, type: input.type, usedAt: null },
      }),
      this.prisma.accountToken.create({ data: input }),
    ]);
  }

  async consume(
    tokenHash: string,
    type: AccountTokenType,
  ): Promise<string | null> {
    const [token] = await this.prisma.accountToken.updateManyAndReturn({
      where: {
        tokenHash,
        type,
        usedAt: null,
        expiresAt: { gt: new Date() },
        user: { deletedAt: null },
      },
      data: { usedAt: new Date() },
      select: { userId: true },
    });
    return token?.userId ?? null;
  }

  async cleanupExpired(): Promise<number> {
    const result = await this.prisma.accountToken.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { not: null } }],
      },
    });
    return result.count;
  }
}
