/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { Session } from '@/auth/domain/entities';
import { SESSION_REPOSITORY } from '@/auth/domain/repositories';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { PrismaSessionRepository } from './prisma-session.repository';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => {
  const mock = {
    $executeRaw: vi.fn(),
    // The login's user row, still active with the hash it verified
    $queryRaw: vi.fn().mockResolvedValue([{ password: 'verified-hash' }]),
    $transaction: vi.fn((fn: (tx: unknown) => unknown): unknown => fn(mock)),
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    refreshToken: { updateMany: vi.fn() },
    blacklistedToken: { createMany: vi.fn() },
  };
  return mock;
};

describe('PrismaSessionRepository', () => {
  let repository: PrismaSessionRepository;
  let prismaService: ReturnType<typeof createPrismaMock>;

  const baseRecord = {
    id: 'session-1',
    userId: 'user-123',
    currentJti: 'jti-1',
    deviceName: 'MacBook Pro',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0',
    lastUsedAt: new Date('2026-12-26T10:00:00.000Z'),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    revokedAt: null,
    createdAt: new Date('2026-12-26T09:00:00.000Z'),
  };

  beforeEach(() => {
    prismaService = createPrismaMock();
    repository = new PrismaSessionRepository(
      prismaService as unknown as PrismaService,
    );
  });

  it('should define SESSION_REPOSITORY symbol', () => {
    expect(typeof SESSION_REPOSITORY).toBe('symbol');
  });

  describe('create', () => {
    it('should create and map a session with metadata', async () => {
      prismaService.session.create.mockResolvedValue(baseRecord);

      const session = await repository.create({
        id: baseRecord.id,
        userId: baseRecord.userId,
        currentJti: baseRecord.currentJti,
        deviceName: baseRecord.deviceName,
        ipAddress: baseRecord.ipAddress,
        userAgent: baseRecord.userAgent,
        expiresAt: baseRecord.expiresAt,
      });

      expect(session).toBeInstanceOf(Session);
      expect(session.id).toBeInstanceOf(UniqueEntityId);
      expect(session.id.toValue()).toBe('session-1');
      expect(session.deviceName).toBe('MacBook Pro');
      expect(prismaService.session.create).toHaveBeenCalledWith({
        data: {
          id: baseRecord.id,
          userId: baseRecord.userId,
          currentJti: baseRecord.currentJti,
          deviceName: baseRecord.deviceName,
          ipAddress: baseRecord.ipAddress,
          userAgent: baseRecord.userAgent,
          expiresAt: baseRecord.expiresAt,
        },
      });
    });

    it('should normalize missing optional metadata to null', async () => {
      prismaService.session.create.mockResolvedValue({
        ...baseRecord,
        deviceName: null,
        ipAddress: null,
        userAgent: null,
      });

      await repository.create({
        userId: 'user-123',
        currentJti: 'jti-1',
        expiresAt: baseRecord.expiresAt,
      });

      expect(prismaService.session.create).toHaveBeenCalledWith({
        data: {
          id: undefined,
          userId: 'user-123',
          currentJti: 'jti-1',
          deviceName: null,
          ipAddress: null,
          userAgent: null,
          expiresAt: baseRecord.expiresAt,
        },
      });
    });
  });

  describe('findById', () => {
    it('should return a Session when found and null when missing', async () => {
      prismaService.session.findUnique.mockResolvedValueOnce(baseRecord);
      const found = await repository.findById('session-1');
      expect(found).toBeInstanceOf(Session);
      expect(found?.id.toValue()).toBe('session-1');

      prismaService.session.findUnique.mockResolvedValueOnce(null);
      const missing = await repository.findById('missing');
      expect(missing).toBeNull();
    });
  });

  describe('findActiveByUserId', () => {
    it('should return active sessions ordered by lastUsedAt desc', async () => {
      prismaService.session.findMany.mockResolvedValue([baseRecord]);

      const sessions = await repository.findActiveByUserId('user-123');

      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toBeInstanceOf(Session);
      expect(prismaService.session.findMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-123',
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
        },
        orderBy: { lastUsedAt: 'desc' },
      });
    });
  });

  describe('updateActivity', () => {
    it('should update currentJti, metadata, expiresAt, and lastUsedAt', async () => {
      prismaService.session.update.mockResolvedValue(baseRecord);
      const lastUsedAt = new Date('2026-12-26T12:00:00.000Z');
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await repository.updateActivity('session-1', {
        currentJti: 'jti-2',
        ipAddress: '10.0.0.1',
        userAgent: 'Safari',
        expiresAt,
        lastUsedAt,
      });

      expect(prismaService.session.update).toHaveBeenCalledWith({
        where: { id: 'session-1' },
        data: {
          currentJti: 'jti-2',
          ipAddress: '10.0.0.1',
          userAgent: 'Safari',
          expiresAt,
          lastUsedAt,
        },
      });
    });

    it('should default lastUsedAt to now when omitted', async () => {
      prismaService.session.update.mockResolvedValue(baseRecord);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      await repository.updateActivity('session-1', {
        currentJti: 'jti-3',
        expiresAt,
      });

      expect(prismaService.session.update).toHaveBeenCalledWith({
        where: { id: 'session-1' },
        data: {
          currentJti: 'jti-3',
          ipAddress: undefined,
          userAgent: undefined,
          expiresAt,
          lastUsedAt: expect.any(Date),
        },
      });
    });
  });

  describe('revocation methods', () => {
    it('should revoke a session by id', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 1 });
      await repository.revoke('session-1');
      expect(prismaService.session.updateMany).toHaveBeenCalledWith({
        where: { id: 'session-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('should revoke a session by currentJti', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 1 });
      await repository.revokeByCurrentJti('jti-1');
      expect(prismaService.session.updateMany).toHaveBeenCalledWith({
        where: { currentJti: 'jti-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    describe('createWithinLimit', () => {
      const input = {
        userId: 'user-123',
        currentJti: 'jti-new',
        expiresAt: new Date(Date.now() + 60_000),
      };
      const revokedAccessExpiresAt = new Date(Date.now() + 15 * 60_000);

      it('should lock the user and create without evicting below the limit', async () => {
        prismaService.session.findMany.mockResolvedValue([
          { id: 'session-1', currentJti: 'jti-1' },
        ]);
        prismaService.session.create.mockResolvedValue({
          ...baseRecord,
          id: 'session-new',
        });

        const result = await repository.createWithinLimit(input, {
          maxActiveSessions: 2,
          revokedAccessExpiresAt,
          verifiedPasswordHash: 'verified-hash',
        });

        expect(prismaService.$transaction).toHaveBeenCalled();
        expect(prismaService.$executeRaw).toHaveBeenCalled();
        expect(prismaService.session.findMany).toHaveBeenCalledWith({
          where: {
            userId: 'user-123',
            revokedAt: null,
            expiresAt: { gt: expect.any(Date) },
          },
          orderBy: { lastUsedAt: 'desc' },
          select: { id: true, currentJti: true },
        });
        expect(
          prismaService.blacklistedToken.createMany,
        ).not.toHaveBeenCalled();
        expect(prismaService.refreshToken.updateMany).not.toHaveBeenCalled();
        expect(prismaService.session.updateMany).not.toHaveBeenCalled();
        expect(prismaService.session.create).toHaveBeenCalledWith({
          data: {
            id: undefined,
            userId: 'user-123',
            currentJti: 'jti-new',
            deviceName: null,
            ipAddress: null,
            userAgent: null,
            expiresAt: input.expiresAt,
          },
        });
        expect(prismaService.$queryRaw).toHaveBeenCalled();
        expect(result?.session.id.toString()).toBe('session-new');
        expect(result?.evictedSessionIds).toEqual([]);
      });

      it('should evict the least recently used sessions at the limit', async () => {
        prismaService.session.findMany.mockResolvedValue([
          { id: 'session-newest', currentJti: 'jti-newest' },
          { id: 'session-older', currentJti: 'jti-older' },
          { id: 'session-oldest', currentJti: 'jti-oldest' },
        ]);
        prismaService.session.create.mockResolvedValue(baseRecord);

        const result = await repository.createWithinLimit(input, {
          maxActiveSessions: 2,
          revokedAccessExpiresAt,
          verifiedPasswordHash: 'verified-hash',
        });

        const evicted = ['session-older', 'session-oldest'];
        expect(prismaService.blacklistedToken.createMany).toHaveBeenCalledWith({
          data: [
            { jti: 'jti-older', expiresAt: revokedAccessExpiresAt },
            { jti: 'sid:session-older', expiresAt: revokedAccessExpiresAt },
            { jti: 'jti-oldest', expiresAt: revokedAccessExpiresAt },
            { jti: 'sid:session-oldest', expiresAt: revokedAccessExpiresAt },
          ],
          skipDuplicates: true,
        });
        expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
          where: { sessionId: { in: evicted }, isRevoked: false },
          data: { isRevoked: true },
        });
        expect(prismaService.session.updateMany).toHaveBeenCalledWith({
          where: { id: { in: evicted }, revokedAt: null },
          data: { revokedAt: expect.any(Date) },
        });
        expect(result?.evictedSessionIds).toEqual(evicted);
      });

      it.each([
        ['changed password', [{ password: 'new-hash' }]],
        ['inactive or deleted user', []],
      ])(
        'should create nothing when the login sees a %s',
        async (_case, rows) => {
          prismaService.$queryRaw.mockResolvedValueOnce(rows);

          const result = await repository.createWithinLimit(input, {
            maxActiveSessions: 2,
            revokedAccessExpiresAt,
            verifiedPasswordHash: 'verified-hash',
          });

          expect(result).toBeNull();
          expect(prismaService.session.findMany).not.toHaveBeenCalled();
          expect(prismaService.session.create).not.toHaveBeenCalled();
        },
      );

      it('should skip the password check for a social login, but not the status', async () => {
        prismaService.$queryRaw.mockResolvedValueOnce([{ password: null }]);
        prismaService.session.findMany.mockResolvedValueOnce([]);
        prismaService.session.create.mockResolvedValueOnce({
          ...baseRecord,
          id: 'session-new',
        });

        const opened = await repository.createWithinLimit(input, {
          maxActiveSessions: 2,
          revokedAccessExpiresAt,
        });
        expect(opened).not.toBeNull();

        prismaService.$queryRaw.mockResolvedValueOnce([]);
        const refused = await repository.createWithinLimit(input, {
          maxActiveSessions: 2,
          revokedAccessExpiresAt,
        });
        expect(refused).toBeNull();
      });
    });

    it('should revoke all sessions for user without and with exceptSessionId', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 2 });

      await repository.revokeAllForUser('user-123');
      expect(prismaService.session.updateMany).toHaveBeenLastCalledWith({
        where: { userId: 'user-123', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });

      await repository.revokeAllForUser('user-123', 'session-keep');
      expect(prismaService.session.updateMany).toHaveBeenLastCalledWith({
        where: {
          userId: 'user-123',
          revokedAt: null,
          id: { not: 'session-keep' },
        },
        data: { revokedAt: expect.any(Date) },
      });
    });
  });

  describe('cleanupExpired', () => {
    it('should delete expired sessions and return count', async () => {
      prismaService.session.deleteMany.mockResolvedValue({ count: 4 });

      const result = await repository.cleanupExpired();

      expect(result).toBe(4);
      expect(prismaService.session.deleteMany).toHaveBeenCalledWith({
        where: { expiresAt: { lt: expect.any(Date) } },
      });
    });
  });
});
