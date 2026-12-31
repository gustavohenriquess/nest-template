import { ConfigService } from '@nestjs/config';
import { type PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { type LoginAuditData } from '@/auth/domain/repositories';
import { PrismaLoginAuditRepository } from './prisma-login-audit.repository';

// Only the Prisma delegates the repository uses
const createPrismaMock = () => ({
  loginAudit: {
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
});

describe('PrismaLoginAuditRepository', () => {
  let repository: PrismaLoginAuditRepository;
  let prismaService: ReturnType<typeof createPrismaMock>;

  beforeEach(() => {
    prismaService = createPrismaMock();
    repository = new PrismaLoginAuditRepository(
      prismaService as unknown as PrismaService,
      new ConfigService({ LOGIN_AUDIT_RETENTION_DAYS: 90 }),
    );
  });

  describe('logAttempt', () => {
    it('should persist a successful login attempt with full payload', async () => {
      prismaService.loginAudit.create.mockResolvedValue({ id: 'audit-1' });
      const data: LoginAuditData = {
        userId: 'user-123',
        ipAddress: '192.168.0.1',
        userAgent: 'Mozilla/5.0',
        status: 'SUCCESS',
        jti: 'jti-123',
      };

      await repository.logAttempt(data);

      expect(prismaService.loginAudit.create).toHaveBeenCalledTimes(1);
      expect(prismaService.loginAudit.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-123',
          ipAddress: '192.168.0.1',
          userAgent: 'Mozilla/5.0',
          status: 'SUCCESS',
          jti: 'jti-123',
        },
      });
    });

    it('should normalize omitted optional fields to null for a failed login attempt', async () => {
      prismaService.loginAudit.create.mockResolvedValue({ id: 'audit-2' });
      const data: LoginAuditData = {
        status: 'FAILED',
      };

      await repository.logAttempt(data);

      expect(prismaService.loginAudit.create).toHaveBeenCalledTimes(1);
      expect(prismaService.loginAudit.create).toHaveBeenCalledWith({
        data: {
          userId: null,
          ipAddress: null,
          userAgent: null,
          status: 'FAILED',
          jti: null,
        },
      });
    });

    it('should include explicit createdAt timestamp when provided', async () => {
      prismaService.loginAudit.create.mockResolvedValue({ id: 'audit-3' });
      const createdAt = new Date('2026-12-08T10:00:00.000Z');
      const data: LoginAuditData = {
        userId: 'user-123',
        ipAddress: '10.0.0.1',
        userAgent: 'curl/8.0',
        status: 'FAILED',
        jti: null,
        createdAt,
      };

      await repository.logAttempt(data);

      expect(prismaService.loginAudit.create).toHaveBeenCalledTimes(1);
      expect(prismaService.loginAudit.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-123',
          ipAddress: '10.0.0.1',
          userAgent: 'curl/8.0',
          status: 'FAILED',
          jti: null,
          createdAt,
        },
      });
    });

    it('should propagate database errors so the async listener can handle isolation', async () => {
      prismaService.loginAudit.create.mockRejectedValue(
        new Error('Database unavailable'),
      );

      await expect(
        repository.logAttempt({
          status: 'SUCCESS',
          userId: 'user-123',
        }),
      ).rejects.toThrow('Database unavailable');
    });
  });

  describe('cleanupExpired', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('should delete attempts older than LOGIN_AUDIT_RETENTION_DAYS', async () => {
      vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00.000Z') });
      prismaService.loginAudit.deleteMany.mockResolvedValue({ count: 4 });

      await expect(repository.cleanupExpired()).resolves.toBe(4);
      expect(prismaService.loginAudit.deleteMany).toHaveBeenCalledWith({
        where: { createdAt: { lt: new Date('2026-10-01T12:00:00.000Z') } },
      });
    });
  });
});
