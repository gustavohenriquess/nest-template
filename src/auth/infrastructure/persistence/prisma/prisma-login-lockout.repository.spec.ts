import type { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { PrismaLoginLockout } from './prisma-login-lockout.repository';

const config: Record<string, number> = {
  AUTH_LOCKOUT_WINDOW: 900_000,
  AUTH_LOCKOUT_MAX_ATTEMPTS: 5,
  AUTH_LOCKOUT_BASE_DURATION: 60_000,
  AUTH_LOCKOUT_MAX_DURATION: 900_000,
};

// The SQL behaviour runs against Postgres in test/login-lockout.e2e-spec.ts
describe('PrismaLoginLockout', () => {
  const prisma = {
    $queryRaw: vi.fn(),
    user: { updateMany: vi.fn() },
  };
  const lockout = new PrismaLoginLockout(
    prisma as unknown as PrismaService,
    { getOrThrow: (key: string) => config[key] } as unknown as ConfigService,
  );
  // $queryRaw is a tag: the strings, then the values
  const lastQuery = () => {
    const [strings, ...values] = prisma.$queryRaw.mock.calls.at(-1) as [
      TemplateStringsArray,
      ...unknown[],
    ];
    return Prisma.sql(strings, ...values);
  };

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    [[{ '?column?': 1 }], true],
    [[], false],
  ])('isLocked reads the row of the user (%j → %s)', async (rows, locked) => {
    prisma.$queryRaw.mockResolvedValue(rows);

    await expect(lockout.isLocked('user-1')).resolves.toBe(locked);
    expect(lastQuery().sql).toContain('"lockedUntil" >');
    expect(lastQuery().values).toContain('user-1');
  });

  it('registerFailure returns the lock the failure started', async () => {
    const lockedUntil = new Date('2027-01-01T12:01:00.000Z');
    prisma.$queryRaw.mockResolvedValue([{ lockedUntil }]);

    await expect(lockout.registerFailure('user-1')).resolves.toBe(lockedUntil);
    const query = lastQuery();
    expect(query.sql).toMatch(/^\s*UPDATE "auth"\."users"/);
    expect(query.values).toEqual(
      expect.arrayContaining(['user-1', 900_000, 5, 60_000]),
    );
  });

  it.each([
    ['under the limit', [{ lockedUntil: null }]],
    ['while locked (no row updated)', []],
  ])('registerFailure returns null %s', async (_, rows) => {
    prisma.$queryRaw.mockResolvedValue(rows);

    await expect(lockout.registerFailure('user-1')).resolves.toBeNull();
  });

  it('reset clears the three columns only when there are failures', async () => {
    await lockout.reset('user-1');

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', failedLoginCount: { gt: 0 } },
      data: { failedLoginCount: 0, firstFailedAt: null, lockedUntil: null },
    });
  });
});
