import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import type { LoginLockout } from '@/auth/application/ports/login-lockout.port';

// The columns are timestamp without time zone holding UTC, as Prisma writes
const NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;
const ms = (value: number) =>
  Prisma.sql`(${value}::float8 * interval '1 millisecond')`;

/**
 * Per-account lockout in auth.users. One UPDATE counts the failure, so
 * failures at the same time are all counted (the row lock orders them and
 * each one reads the count the previous one wrote).
 */
@Injectable()
export class PrismaLoginLockout implements LoginLockout {
  private readonly windowMs: number;
  private readonly maxAttempts: number;
  private readonly baseMs: number;
  private readonly maxMs: number;

  constructor(
    private readonly prisma: PrismaService,
    configService: ConfigService,
  ) {
    this.windowMs = configService.getOrThrow<number>('AUTH_LOCKOUT_WINDOW');
    this.maxAttempts = configService.getOrThrow<number>(
      'AUTH_LOCKOUT_MAX_ATTEMPTS',
    );
    this.baseMs = configService.getOrThrow<number>(
      'AUTH_LOCKOUT_BASE_DURATION',
    );
    this.maxMs = configService.getOrThrow<number>('AUTH_LOCKOUT_MAX_DURATION');
  }

  async isLocked(userId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM "auth"."users"
      WHERE "id" = ${userId} AND "lockedUntil" > ${NOW}`;
    return rows.length > 0;
  }

  // The count restarts when the window (from the first failure, or from the
  // end of the last lock) is over. From MAX_ATTEMPTS on, each failure locks
  // for BASE * 2^(count - MAX_ATTEMPTS), up to MAX. No row is updated while
  // locked, so those attempts do not count
  async registerFailure(userId: string): Promise<Date | null> {
    const expired = Prisma.sql`("firstFailedAt" IS NULL OR GREATEST("firstFailedAt", COALESCE("lockedUntil", "firstFailedAt")) + ${ms(this.windowMs)} <= ${NOW})`;
    const count = Prisma.sql`(CASE WHEN ${expired} THEN 1 ELSE "failedLoginCount" + 1 END)`;
    const [row] = await this.prisma.$queryRaw<{ lockedUntil: Date | null }[]>`
      UPDATE "auth"."users" SET
        "failedLoginCount" = ${count},
        "firstFailedAt" = CASE WHEN ${expired} THEN ${NOW} ELSE "firstFailedAt" END,
        "lockedUntil" = CASE WHEN ${count} >= ${this.maxAttempts}
          THEN ${NOW} + LEAST(${this.baseMs}::float8 * power(2, ${count} - ${this.maxAttempts}), ${this.maxMs}::float8) * interval '1 millisecond'
          ELSE "lockedUntil" END
      WHERE "id" = ${userId} AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${NOW})
      RETURNING CASE WHEN "failedLoginCount" >= ${this.maxAttempts} THEN "lockedUntil" END AS "lockedUntil"`;
    return row?.lockedUntil ?? null;
  }

  async reset(userId: string): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id: userId, failedLoginCount: { gt: 0 } },
      data: { failedLoginCount: 0, firstFailedAt: null, lockedUntil: null },
    });
  }
}
