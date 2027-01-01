import { Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import type { CleanableRepository } from '@/auth/domain/repositories';

/** Marks each social login transaction as used, in Postgres. */
@Injectable()
export class PrismaOidcTransactionRepository implements CleanableRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * False when the jti was already consumed (a replayed state). Any other
   * failure is thrown, so the callback fails closed.
   */
  async consume(jti: string, expiresAt: Date): Promise<boolean> {
    try {
      await this.prisma.oidcConsumedTransaction.create({
        data: { jti, expiresAt },
      });
      return true;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return false;
      }
      throw error;
    }
  }

  async cleanupExpired(): Promise<number> {
    const result = await this.prisma.oidcConsumedTransaction.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }
}
