import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import {
  BlacklistRepository,
  sessionRevocationKey,
} from '@/auth/domain/repositories/blacklist.repository';
import { CleanableRepository } from '@/auth/domain/repositories';

@Injectable()
export class PrismaBlacklistRepository
  implements BlacklistRepository, CleanableRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async isRevoked(jti: string, sessionId?: string): Promise<boolean> {
    // One query for both keys
    const keys = sessionId ? [jti, sessionRevocationKey(sessionId)] : [jti];
    const token = await this.prisma.blacklistedToken.findFirst({
      where: { jti: { in: keys } },
      select: { id: true },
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
