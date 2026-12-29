/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import { BLACKLIST_REPOSITORY } from '@/auth/domain/repositories/blacklist.repository';
import { PrismaBlacklistRepository } from './prisma-blacklist.repository';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  LOGIN_AUDIT_REPOSITORY,
  REFRESH_TOKEN_REPOSITORY,
} from '@/auth/domain/repositories';

describe('PrismaBlacklistRepository', () => {
  let repository: PrismaBlacklistRepository;
  let prismaService: any;

  beforeEach(() => {
    prismaService = {
      blacklistedToken: {
        findFirst: jest.fn(),
        upsert: jest.fn(),
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    repository = new PrismaBlacklistRepository(prismaService);
  });

  it('should define domain repository injection symbols', () => {
    expect(typeof BLACKLIST_REPOSITORY).toBe('symbol');
    expect(typeof CLEANABLE_TOKEN_REPOSITORIES).toBe('symbol');
    expect(typeof REFRESH_TOKEN_REPOSITORY).toBe('symbol');
    expect(typeof LOGIN_AUDIT_REPOSITORY).toBe('symbol');
  });

  describe('isRevoked', () => {
    it('should return true if token is found', async () => {
      prismaService.blacklistedToken.findFirst.mockResolvedValue({ id: '1' });
      const result = await repository.isRevoked('jti-123');
      expect(result).toBe(true);
      expect(prismaService.blacklistedToken.findFirst).toHaveBeenCalledWith({
        where: { jti: { in: ['jti-123'] } },
        select: { id: true },
      });
    });

    it('should check the jti and the session key in a single query', async () => {
      prismaService.blacklistedToken.findFirst.mockResolvedValue({ id: '2' });
      await expect(repository.isRevoked('jti-123', 'session-1')).resolves.toBe(
        true,
      );
      expect(prismaService.blacklistedToken.findFirst).toHaveBeenCalledTimes(1);
      expect(prismaService.blacklistedToken.findFirst).toHaveBeenCalledWith({
        where: { jti: { in: ['jti-123', 'sid:session-1'] } },
        select: { id: true },
      });
    });

    it('should return false if token is not found', async () => {
      prismaService.blacklistedToken.findFirst.mockResolvedValue(null);
      const result = await repository.isRevoked('jti-123');
      expect(result).toBe(false);
    });
  });

  describe('revoke', () => {
    it('should idempotently upsert a blacklisted token entry', async () => {
      prismaService.blacklistedToken.upsert.mockResolvedValue({ id: '1' });
      const expiresAt = new Date();
      await repository.revoke('jti-123', expiresAt);
      expect(prismaService.blacklistedToken.upsert).toHaveBeenCalledWith({
        where: { jti: 'jti-123' },
        create: { jti: 'jti-123', expiresAt },
        update: { expiresAt },
      });
    });
  });

  describe('revokeMany', () => {
    it('should return early when entries array is empty', async () => {
      await repository.revokeMany([]);
      expect(prismaService.blacklistedToken.createMany).not.toHaveBeenCalled();
    });

    it('should batch insert entries with skipDuplicates enabled', async () => {
      prismaService.blacklistedToken.createMany.mockResolvedValue({ count: 2 });
      const expiresAt = new Date();
      await repository.revokeMany([
        { jti: 'jti-1', expiresAt },
        { jti: 'jti-2', expiresAt },
      ]);
      expect(prismaService.blacklistedToken.createMany).toHaveBeenCalledWith({
        data: [
          { jti: 'jti-1', expiresAt },
          { jti: 'jti-2', expiresAt },
        ],
        skipDuplicates: true,
      });
    });
  });

  describe('cleanupExpired', () => {
    it('should delete expired tokens and return count', async () => {
      prismaService.blacklistedToken.deleteMany.mockResolvedValue({ count: 5 });
      const result = await repository.cleanupExpired();
      expect(result).toBe(5);
      expect(prismaService.blacklistedToken.deleteMany).toHaveBeenCalledWith({
        where: { expiresAt: { lt: expect.any(Date) } },
      });
    });
  });
});
