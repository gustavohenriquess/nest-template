import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { BlacklistRepository } from '@/core/auth/interfaces/blacklist.repository';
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

  async cleanupExpired(): Promise<number> {
    const result = await this.prisma.blacklistedToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }
}
