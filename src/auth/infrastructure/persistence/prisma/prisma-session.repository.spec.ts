/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { Session } from '@/auth/domain/entities';
import { SESSION_REPOSITORY } from '@/auth/domain/repositories';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { PrismaSessionRepository } from './prisma-session.repository';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => ({
  session: {
    create: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  },
});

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

    it('should return early on revokeMany with empty array', async () => {
      await repository.revokeMany([]);
      expect(prismaService.session.updateMany).not.toHaveBeenCalled();
    });

    it('should revoke multiple sessions by ids', async () => {
      prismaService.session.updateMany.mockResolvedValue({ count: 2 });
      await repository.revokeMany(['session-1', 'session-2']);
      expect(prismaService.session.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['session-1', 'session-2'] }, revokedAt: null },
        data: { revokedAt: expect.any(Date) },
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
