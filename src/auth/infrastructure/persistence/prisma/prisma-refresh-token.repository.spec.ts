/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment */
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { RefreshToken } from '@/auth/domain/entities';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { PrismaRefreshTokenRepository } from './prisma-refresh-token.repository';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => {
  const mock = {
    $transaction: jest.fn(
      (fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => fn(mock),
    ),
    refreshToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
    session: {
      updateMany: jest.fn(),
    },
  };
  return mock;
};

describe('PrismaRefreshTokenRepository', () => {
  let repository: PrismaRefreshTokenRepository;
  let prismaService: ReturnType<typeof createPrismaMock>;

  beforeEach(() => {
    prismaService = createPrismaMock();
    repository = new PrismaRefreshTokenRepository(
      prismaService as unknown as PrismaService,
    );
  });

  describe('create', () => {
    it('should persist the provided tokenHash, userId, jti, and expiresAt', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      await repository.create(
        'hashed-token-value',
        'user-123',
        'jti-123',
        expiresAt,
        'session-1',
      );

      expect(prismaService.refreshToken.create).toHaveBeenCalledTimes(1);
      expect(prismaService.refreshToken.create).toHaveBeenCalledWith({
        data: {
          token: 'hashed-token-value',
          userId: 'user-123',
          sessionId: 'session-1',
          jti: 'jti-123',
          expiresAt,
        },
      });
    });

    it('should default sessionId to null when omitted', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.create.mockResolvedValue({ id: 'rt-2' });

      await repository.create(
        'hashed-token-2',
        'user-123',
        'jti-2',
        expiresAt,
        null,
      );

      expect(prismaService.refreshToken.create).toHaveBeenCalledWith({
        data: {
          token: 'hashed-token-2',
          userId: 'user-123',
          sessionId: null,
          jti: 'jti-2',
          expiresAt,
        },
      });
    });
  });

  describe('findByToken', () => {
    it('should query by tokenHash and return an active RefreshToken domain entity', async () => {
      const tokenHash = 'hashed-token-active';
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const createdAt = new Date('2026-12-01T10:00:00.000Z');
      const record = {
        id: 'token-uuid-1',
        token: tokenHash,
        userId: 'user-123',
        sessionId: 'session-1',
        jti: 'jti-123',
        isRevoked: false,
        expiresAt,
        createdAt,
      };
      prismaService.refreshToken.findUnique.mockResolvedValue(record);

      const result = await repository.findByToken(tokenHash);

      expect(prismaService.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { token: tokenHash },
      });
      expect(result).toBeInstanceOf(RefreshToken);
      expect(result?.id).toBeInstanceOf(UniqueEntityId);
      expect(result?.id.toValue()).toBe(record.id);
      expect(result?.token).toBe(record.token);
      expect(result?.userId).toBe(record.userId);
      expect(result?.sessionId).toBe('session-1');
      expect(result?.jti).toBe(record.jti);
      expect(result?.isRevoked).toBe(false);
      expect(result?.expiresAt).toBe(record.expiresAt);
      expect(result?.createdAt).toBe(record.createdAt);
      expect(result?.isValid).toBe(true);
    });

    it('should return revoked RefreshToken with isValid false to support reuse detection', async () => {
      const tokenHash = 'hashed-token-revoked';
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const createdAt = new Date('2026-12-01T10:00:00.000Z');
      const record = {
        id: 'token-uuid-2',
        token: tokenHash,
        userId: 'user-123',
        jti: 'jti-456',
        isRevoked: true,
        expiresAt,
        createdAt,
      };
      prismaService.refreshToken.findUnique.mockResolvedValue(record);

      const result = await repository.findByToken(tokenHash);

      expect(result).toBeInstanceOf(RefreshToken);
      expect(result?.isRevoked).toBe(true);
      expect(result?.isValid).toBe(false);
    });

    it('should return null when token is not found', async () => {
      const tokenHash = 'hashed-token-missing';
      prismaService.refreshToken.findUnique.mockResolvedValue(null);

      const result = await repository.findByToken(tokenHash);

      expect(prismaService.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { token: tokenHash },
      });
      expect(result).toBeNull();
    });
  });

  describe('rotate', () => {
    it('should revoke the active old token and create the new token in a single transaction', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      prismaService.refreshToken.create.mockResolvedValue({ id: 'rt-new' });

      const rotated = await repository.rotate('old-token-id', {
        tokenHash: 'new-hash',
        userId: 'user-123',
        sessionId: 'session-1',
        jti: 'new-jti',
        expiresAt,
      });

      expect(rotated).toBe(true);
      expect(prismaService.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'old-token-id', isRevoked: false },
        data: { isRevoked: true, rotatedAt: expect.any(Date) },
      });
      expect(prismaService.refreshToken.create).toHaveBeenCalledWith({
        data: {
          token: 'new-hash',
          userId: 'user-123',
          sessionId: 'session-1',
          jti: 'new-jti',
          expiresAt,
        },
      });
    });

    it('should return false and skip creating a new token when old token was already revoked', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 0 });

      const rotated = await repository.rotate('old-token-id', {
        tokenHash: 'new-hash',
        userId: 'user-123',
        sessionId: null,
        jti: 'new-jti',
        expiresAt,
      });

      expect(rotated).toBe(false);
      expect(prismaService.refreshToken.create).not.toHaveBeenCalled();
    });

    it('should store a null sessionId when rotating a legacy token without one', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      prismaService.refreshToken.create.mockResolvedValue({ id: 'rt-new' });

      await repository.rotate('old-token-id', {
        tokenHash: 'new-hash',
        userId: 'user-123',
        sessionId: null,
        jti: 'new-jti',
        expiresAt,
      });

      expect(prismaService.refreshToken.create).toHaveBeenCalledWith({
        data: {
          token: 'new-hash',
          userId: 'user-123',
          sessionId: null,
          jti: 'new-jti',
          expiresAt,
        },
      });
    });
  });

  describe('issueWithinReuseInterval', () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const rotatedSince = new Date(Date.now() - 20_000);
    const newToken = {
      tokenHash: 'new-hash',
      userId: 'user-123',
      sessionId: 'session-1',
      jti: 'new-jti',
      expiresAt,
    };

    it('should create a token in the same session when the session is active and the token was rotated in the window', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 1 });
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        repository.issueWithinReuseInterval('old-id', newToken, rotatedSince),
      ).resolves.toBe(true);

      expect(prismaService.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaService.session.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'session-1',
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
        },
        data: { lastUsedAt: expect.any(Date) },
      });
      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'old-id',
          sessionId: 'session-1',
          isRevoked: true,
          rotatedAt: { gte: rotatedSince },
          expiresAt: { gt: expect.any(Date) },
        },
        data: { rotatedAt: null },
      });
      expect(prismaService.refreshToken.create).toHaveBeenCalledWith({
        data: {
          token: 'new-hash',
          userId: 'user-123',
          sessionId: 'session-1',
          jti: 'new-jti',
          expiresAt,
        },
      });
    });

    it('should return false when the session is no longer active', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repository.issueWithinReuseInterval('old-id', newToken, rotatedSince),
      ).resolves.toBe(false);
      expect(prismaService.refreshToken.updateMany).not.toHaveBeenCalled();
      expect(prismaService.refreshToken.create).not.toHaveBeenCalled();
    });

    it('should return false when the token was not rotated inside the window or was already reused', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 1 });
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        repository.issueWithinReuseInterval('old-id', newToken, rotatedSince),
      ).resolves.toBe(false);
      expect(prismaService.refreshToken.create).not.toHaveBeenCalled();
    });
  });

  describe('revoke', () => {
    it('should soft-revoke the token using updateMany without deleting the record', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 1 });

      await repository.revoke('token-id-123');

      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'token-id-123' },
        data: { isRevoked: true },
      });
      expect(prismaService.refreshToken.delete).not.toHaveBeenCalled();
      expect(prismaService.refreshToken.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('revokeByJti', () => {
    it('should revoke active tokens matching the given jti', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      await repository.revokeByJti('jti-123');
      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { jti: 'jti-123', isRevoked: false },
        data: { isRevoked: true },
      });
    });
  });

  describe('revokeBySessionId', () => {
    it('should revoke active tokens matching the given sessionId', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 2 });
      await repository.revokeBySessionId('session-1');
      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { sessionId: 'session-1', isRevoked: false },
        data: { isRevoked: true },
      });
    });
  });

  describe('revokeBySessionIds', () => {
    it('should return early when sessionIds array is empty', async () => {
      await repository.revokeBySessionIds([]);
      expect(prismaService.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('should revoke active tokens for all provided sessionIds', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 3 });
      await repository.revokeBySessionIds(['session-1', 'session-2']);
      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: {
          sessionId: { in: ['session-1', 'session-2'] },
          isRevoked: false,
        },
        data: { isRevoked: true },
      });
    });
  });

  describe('revokeAllForUser', () => {
    it('should revoke all active tokens for the given user', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 3 });

      await repository.revokeAllForUser('user-123');

      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-123', isRevoked: false },
        data: { isRevoked: true },
      });
    });

    it('should exclude exceptSessionId when provided', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 2 });

      await repository.revokeAllForUser('user-123', 'session-keep');

      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-123',
          isRevoked: false,
          sessionId: { not: 'session-keep' },
        },
        data: { isRevoked: true },
      });
    });
  });

  describe('cleanupExpired', () => {
    it('should delete expired tokens using current timestamp and return count', async () => {
      prismaService.refreshToken.deleteMany.mockResolvedValue({ count: 5 });

      const before = new Date();
      const result = await repository.cleanupExpired();
      const after = new Date();

      expect(result).toBe(5);
      expect(prismaService.refreshToken.deleteMany).toHaveBeenCalledTimes(1);
      const callArg = prismaService.refreshToken.deleteMany.mock.calls[0][0];
      expect(callArg.where.expiresAt.lt).toBeInstanceOf(Date);
      expect(callArg.where.expiresAt.lt.getTime()).toBeGreaterThanOrEqual(
        before.getTime(),
      );
      expect(callArg.where.expiresAt.lt.getTime()).toBeLessThanOrEqual(
        after.getTime(),
      );
    });

    it('should return 0 when no expired tokens exist', async () => {
      prismaService.refreshToken.deleteMany.mockResolvedValue({ count: 0 });

      const result = await repository.cleanupExpired();

      expect(result).toBe(0);
    });
  });
});
