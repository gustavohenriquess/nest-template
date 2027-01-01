import { Prisma } from '@prisma/client';
import type { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { PrismaOidcTransactionRepository } from './prisma-oidc-transaction.repository';

describe('PrismaOidcTransactionRepository', () => {
  const prisma = {
    oidcConsumedTransaction: { create: vi.fn(), deleteMany: vi.fn() },
  };
  const repository = new PrismaOidcTransactionRepository(
    prisma as unknown as PrismaService,
  );
  const expiresAt = new Date('2027-01-01T00:10:00Z');

  beforeEach(() => vi.clearAllMocks());

  it('should consume a jti seen for the first time', async () => {
    prisma.oidcConsumedTransaction.create.mockResolvedValueOnce({});

    await expect(repository.consume('tx-1', expiresAt)).resolves.toBe(true);
    expect(prisma.oidcConsumedTransaction.create).toHaveBeenCalledWith({
      data: { jti: 'tx-1', expiresAt },
    });
  });

  it('should refuse a jti already consumed', async () => {
    prisma.oidcConsumedTransaction.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique', {
        code: 'P2002',
        clientVersion: '1',
      }),
    );

    await expect(repository.consume('tx-1', expiresAt)).resolves.toBe(false);
  });

  it('should throw any other failure, so the callback fails closed', async () => {
    prisma.oidcConsumedTransaction.create.mockRejectedValueOnce(
      new Error('db down'),
    );

    await expect(repository.consume('tx-1', expiresAt)).rejects.toThrow(
      'db down',
    );
  });

  it('should delete the expired rows', async () => {
    prisma.oidcConsumedTransaction.deleteMany.mockResolvedValueOnce({
      count: 2,
    });

    await expect(repository.cleanupExpired()).resolves.toBe(2);
    expect(prisma.oidcConsumedTransaction.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: expect.any(Date) as Date } },
    });
  });
});
