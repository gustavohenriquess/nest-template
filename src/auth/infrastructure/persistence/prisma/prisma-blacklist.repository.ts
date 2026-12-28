import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { BlacklistRepository } from '@/auth/domain/repositories/blacklist.repository';
import { CleanableRepository } from '@/auth/domain/repositories';

@Injectable()
export class PrismaBlacklistRepository
  implements BlacklistRepository, CleanableRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async isRevoked(jti: string): Promise<boolean> {
    const token = await this.prisma.blacklistedToken.findUnique({
      where: { jti },
    });
    return !!token;
  }

  async revoke(jti: string, expiresAt: Date): Promise<void> {
    await this.prisma.blacklistedToken.upsert({
      where: { jti },
      create: { jti, expiresAt },
      update: { expiresAt },
    });
  }

  async revokeMany(
    entries: Array<{ jti: string; expiresAt: Date }>,
  ): Promise<void> {
    if (entries.length === 0) {
      return;
    }

    await this.prisma.blacklistedToken.createMany({
      data: entries.map(({ jti, expiresAt }) => ({ jti, expiresAt })),
      skipDuplicates: true,
    });
  }

  async cleanupExpired(): Promise<number> {
    const result = await this.prisma.blacklistedToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }
}
