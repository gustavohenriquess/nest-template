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

  async replace({
    email,
    ...token
  }: {
    userId: string;
    email: string;
    type: AccountTokenType;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Without the lock two calls both delete nothing and both create,
      // leaving two valid tokens. Released on commit
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`account-token:${token.userId}`}))`;
      // FOR SHARE makes an e-mail change wait for this commit, and its
      // token cleanup then deletes this token too; a change that committed
      // first shows here as another e-mail
      const [user] = await tx.$queryRaw<{ email: string }[]>`
        SELECT "email" FROM "auth"."users"
        WHERE "id" = ${token.userId} AND "deletedAt" IS NULL
        FOR SHARE`;
      if (user?.email !== email) {
        return false;
      }
      await tx.accountToken.deleteMany({
        where: { userId: token.userId, type: token.type, usedAt: null },
      });
      await tx.accountToken.create({ data: token });
      return true;
    });
  }

  async findActive(
    tokenHash: string,
    type: AccountTokenType,
  ): Promise<string | null> {
    const token = await this.prisma.accountToken.findFirst({
      where: activeToken(tokenHash, type),
      select: { userId: true },
    });
    return token?.userId ?? null;
  }

  async consume(
    tokenHash: string,
    type: AccountTokenType,
  ): Promise<string | null> {
    const [token] = await this.prisma.accountToken.updateManyAndReturn({
      where: activeToken(tokenHash, type),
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

function activeToken(tokenHash: string, type: AccountTokenType) {
  return {
    tokenHash,
    type,
    usedAt: null,
    expiresAt: { gt: new Date() },
    user: { deletedAt: null },
  };
}
