/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { PrismaAccountTokenRepository } from './prisma-account-token.repository';

const createPrismaMock = () => {
  const accountToken = {
    deleteMany: vi.fn().mockReturnValue('delete-op'),
    create: vi.fn().mockReturnValue('create-op'),
    updateManyAndReturn: vi.fn(),
  };
  return { accountToken, $transaction: vi.fn() };
};

describe('PrismaAccountTokenRepository', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let repository: PrismaAccountTokenRepository;

  beforeEach(() => {
    prisma = createPrismaMock();
    repository = new PrismaAccountTokenRepository(
      prisma as unknown as PrismaService,
    );
  });

  it('should delete the unused tokens of the type and create the new one in a transaction', async () => {
    const input = {
      userId: 'user-1',
      type: 'PASSWORD_RESET' as const,
      tokenHash: 'hash',
      expiresAt: new Date(),
    };
    await repository.replace(input);
    expect(prisma.accountToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', type: 'PASSWORD_RESET', usedAt: null },
    });
    expect(prisma.accountToken.create).toHaveBeenCalledWith({ data: input });
    expect(prisma.$transaction).toHaveBeenCalledWith([
      'delete-op',
      'create-op',
    ]);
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
