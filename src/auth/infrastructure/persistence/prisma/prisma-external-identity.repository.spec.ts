import { Prisma } from '@prisma/client';
import type { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { ConflictError } from '@/core/errors/domain.error';
import { PrismaExternalIdentityRepository } from './prisma-external-identity.repository';

describe('PrismaExternalIdentityRepository', () => {
  const prisma = {
    externalIdentity: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
  const repository = new PrismaExternalIdentityRepository(
    prisma as unknown as PrismaService,
  );
  const identity = {
    provider: 'google',
    subject: 'sub-1',
    email: 'a@b.c',
    tenantId: null,
  };

  beforeEach(() => vi.clearAllMocks());

  it('should find the user of an identity, ignoring deleted users', async () => {
    prisma.externalIdentity.findFirst.mockResolvedValueOnce({
      userId: 'user-1',
    });

    await expect(repository.findUserId('google', 'sub-1')).resolves.toBe(
      'user-1',
    );
    expect(prisma.externalIdentity.findFirst).toHaveBeenCalledWith({
      where: {
        provider: 'google',
        subject: 'sub-1',
        user: { deletedAt: null },
      },
      select: { userId: true },
    });
  });

  it('should return null for an unknown identity', async () => {
    prisma.externalIdentity.findFirst.mockResolvedValueOnce(null);

    await expect(repository.findUserId('google', 'x')).resolves.toBeNull();
  });

  it('should list the provider and e-mail of each identity of a user', async () => {
    const owned = [
      { provider: 'google', email: 'a@gmail.com' },
      { provider: 'microsoft', email: null },
    ];
    prisma.externalIdentity.findMany.mockResolvedValueOnce(owned);

    await expect(repository.findByUser('user-1')).resolves.toEqual(owned);
    expect(prisma.externalIdentity.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { provider: true, email: true },
    });
  });

  it('should unlink the identities of a user at the given providers', async () => {
    prisma.externalIdentity.deleteMany.mockResolvedValueOnce({ count: 1 });

    await repository.remove('user-1', ['microsoft']);

    expect(prisma.externalIdentity.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', provider: { in: ['microsoft'] } },
    });
  });

  it('should link an identity to a user', async () => {
    prisma.externalIdentity.create.mockResolvedValueOnce({});

    await repository.link('user-1', identity);

    expect(prisma.externalIdentity.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', ...identity },
    });
  });

  it('should map an identity already linked to ConflictError', async () => {
    prisma.externalIdentity.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique', {
        code: 'P2002',
        clientVersion: '1',
      }),
    );

    await expect(repository.link('user-1', identity)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});
