/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { PrismaAccountTokenRepository } from './prisma-account-token.repository';

const createPrismaMock = () => {
  const accountToken = {
    deleteMany: vi.fn(),
    create: vi.fn(),
    updateManyAndReturn: vi.fn(),
    findFirst: vi.fn(),
  };
  const tx = {
    accountToken,
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn(),
  };
  return {
    accountToken,
    tx,
    $transaction: vi.fn((run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    ),
  };
};

const sqlOf = (call: unknown[]) =>
  (call[0] as TemplateStringsArray).join('?').replace(/\s+/g, ' ');

describe('PrismaAccountTokenRepository', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let repository: PrismaAccountTokenRepository;
  const token = {
    userId: 'user-1',
    type: 'PASSWORD_RESET' as const,
    tokenHash: 'hash',
    expiresAt: new Date(),
  };

  beforeEach(() => {
    prisma = createPrismaMock();
    repository = new PrismaAccountTokenRepository(
      prisma as unknown as PrismaService,
    );
  });

  it('should lock the user, check the e-mail, then replace the unused tokens of the type', async () => {
    prisma.tx.$queryRaw.mockResolvedValue([{ email: 'john@example.com' }]);

    await expect(
      repository.replace({ ...token, email: 'john@example.com' }),
    ).resolves.toBe(true);

    const lock = prisma.tx.$executeRaw.mock.calls[0];
    expect(sqlOf(lock)).toBe('SELECT pg_advisory_xact_lock(hashtext(?))');
    expect(lock[1]).toBe('account-token:user-1');
    const read = prisma.tx.$queryRaw.mock.calls[0];
    expect(sqlOf(read)).toContain('FOR SHARE');
    expect(sqlOf(read)).toContain('"deletedAt" IS NULL');
    expect(read[1]).toBe('user-1');
    expect(prisma.accountToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', type: 'PASSWORD_RESET', usedAt: null },
    });
    expect(prisma.accountToken.create).toHaveBeenCalledWith({ data: token });
    expect(prisma.tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.accountToken.create.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ['changed its e-mail', [{ email: 'new@example.com' }]],
    ['was deleted', []],
  ])('should store nothing when the user %s', async (_case, rows) => {
    prisma.tx.$queryRaw.mockResolvedValue(rows);

    await expect(
      repository.replace({ ...token, email: 'john@example.com' }),
    ).resolves.toBe(false);
    expect(prisma.accountToken.deleteMany).not.toHaveBeenCalled();
    expect(prisma.accountToken.create).not.toHaveBeenCalled();
  });

  it('should consume an unused, unexpired token of a live user and return its user', async () => {
    prisma.accountToken.updateManyAndReturn.mockResolvedValue([
      { userId: 'user-1' },
    ]);
    await expect(
      repository.consume('hash', 'EMAIL_VERIFICATION'),
    ).resolves.toBe('user-1');
    expect(prisma.accountToken.updateManyAndReturn).toHaveBeenCalledWith({
      where: {
        tokenHash: 'hash',
        type: 'EMAIL_VERIFICATION',
        usedAt: null,
        expiresAt: { gt: expect.any(Date) },
        user: { deletedAt: null },
      },
      data: { usedAt: expect.any(Date) },
      select: { userId: true },
    });
  });

  it('should return null when no token matches', async () => {
    prisma.accountToken.updateManyAndReturn.mockResolvedValue([]);
    await expect(repository.consume('hash', 'PASSWORD_RESET')).resolves.toBe(
      null,
    );
  });

  it.each([
    [{ userId: 'user-1' }, 'user-1'],
    [null, null],
  ])(
    'should find an active token without using it (%o)',
    async (row, userId) => {
      prisma.accountToken.findFirst.mockResolvedValue(row);
      await expect(
        repository.findActive('hash', 'PASSWORD_RESET'),
      ).resolves.toBe(userId);
      expect(prisma.accountToken.findFirst).toHaveBeenCalledWith({
        where: {
          tokenHash: 'hash',
          type: 'PASSWORD_RESET',
          usedAt: null,
          expiresAt: { gt: expect.any(Date) },
          user: { deletedAt: null },
        },
        select: { userId: true },
      });
      expect(prisma.accountToken.updateManyAndReturn).not.toHaveBeenCalled();
    },
  );

  it('should delete expired and used tokens', async () => {
    prisma.accountToken.deleteMany.mockResolvedValue({ count: 3 });
    await expect(repository.cleanupExpired()).resolves.toBe(3);
    expect(prisma.accountToken.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { expiresAt: { lt: expect.any(Date) } },
          { usedAt: { not: null } },
        ],
      },
    });
  });
});
