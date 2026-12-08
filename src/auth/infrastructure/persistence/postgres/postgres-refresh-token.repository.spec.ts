/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import { createHash } from 'node:crypto';
import { RefreshToken } from '@/auth/domain/entities';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { PostgresRefreshTokenRepository } from './postgres-refresh-token.repository';

describe('PostgresRefreshTokenRepository', () => {
  let repository: PostgresRefreshTokenRepository;
  let prismaService: any;

  const sha256 = (value: string): string =>
    createHash('sha256').update(value).digest('hex');

  beforeEach(() => {
    prismaService = {
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    repository = new PostgresRefreshTokenRepository(prismaService);
  });

  describe('create', () => {
    it('should generate a 64-char hex raw token, persist its SHA-256 hash, and return rawToken', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      const rawToken = await repository.create(
        'user-123',
        'jti-123',
        expiresAt,
      );

      expect(rawToken).toMatch(/^[a-f0-9]{64}$/);
      const expectedHash = sha256(rawToken);
      expect(rawToken).not.toBe(expectedHash);
      expect(prismaService.refreshToken.create).toHaveBeenCalledWith({
        data: {
          token: expectedHash,
          userId: 'user-123',
          jti: 'jti-123',
          expiresAt,
        },
      });
    });

    it('should return distinct raw tokens on consecutive calls', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      prismaService.refreshToken.create.mockResolvedValue({ id: 'rt-1' });

      const firstToken = await repository.create(
        'user-123',
        'jti-1',
        expiresAt,
      );
      const secondToken = await repository.create(
        'user-123',
        'jti-2',
        expiresAt,
      );

      expect(firstToken).not.toBe(secondToken);
    });
  });

  describe('findByToken', () => {
    it('should query by SHA-256 hash and return an active RefreshToken domain entity', async () => {
      const rawToken = 'a'.repeat(64);
      const hashedToken = sha256(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const createdAt = new Date('2026-12-01T10:00:00.000Z');
      const record = {
        id: 'token-uuid-1',
        token: hashedToken,
        userId: 'user-123',
        jti: 'jti-123',
        isRevoked: false,
        expiresAt,
        createdAt,
      };
      prismaService.refreshToken.findUnique.mockResolvedValue(record);

      const result = await repository.findByToken(rawToken);

      expect(prismaService.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { token: hashedToken },
      });
      expect(result).toBeInstanceOf(RefreshToken);
      expect(result?.id).toBeInstanceOf(UniqueEntityId);
      expect(result?.id.toValue()).toBe(record.id);
      expect(result?.token).toBe(record.token);
      expect(result?.userId).toBe(record.userId);
      expect(result?.jti).toBe(record.jti);
      expect(result?.isRevoked).toBe(false);
      expect(result?.expiresAt).toBe(record.expiresAt);
      expect(result?.createdAt).toBe(record.createdAt);
      expect(result?.isValid).toBe(true);
    });

    it('should return revoked RefreshToken with isValid false to support reuse detection', async () => {
      const rawToken = 'b'.repeat(64);
      const hashedToken = sha256(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const createdAt = new Date('2026-12-01T10:00:00.000Z');
      const record = {
        id: 'token-uuid-2',
        token: hashedToken,
        userId: 'user-123',
        jti: 'jti-456',
        isRevoked: true,
        expiresAt,
        createdAt,
      };
      prismaService.refreshToken.findUnique.mockResolvedValue(record);

      const result = await repository.findByToken(rawToken);

      expect(result).toBeInstanceOf(RefreshToken);
      expect(result?.isRevoked).toBe(true);
      expect(result?.isValid).toBe(false);
    });

    it('should return null when token is not found', async () => {
      const rawToken = 'c'.repeat(64);
      const hashedToken = sha256(rawToken);
      prismaService.refreshToken.findUnique.mockResolvedValue(null);

      const result = await repository.findByToken(rawToken);

      expect(prismaService.refreshToken.findUnique).toHaveBeenCalledWith({
        where: { token: hashedToken },
      });
      expect(result).toBeNull();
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

  describe('revokeAllForUser', () => {
    it('should revoke all active tokens for the given user', async () => {
      prismaService.refreshToken.updateMany.mockResolvedValue({ count: 3 });

      await repository.revokeAllForUser('user-123');

      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-123', isRevoked: false },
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
