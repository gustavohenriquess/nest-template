/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import { type CleanableRepository } from '@/auth/domain/repositories';
import { type PinoLogger } from 'nestjs-pino';
import { type DistributedLock } from '@/core/interfaces/distributed-lock.interface';
import { AuthCleanupService } from './auth-cleanup.service';

// Only the logger methods the service calls
const asPinoLogger = (logger: unknown) => logger as PinoLogger;

describe('AuthCleanupService', () => {
  let logger: Mocked<Pick<PinoLogger, 'info' | 'error' | 'warn' | 'debug'>>;

  beforeEach(() => {
    logger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    };
  });

  it('should call cleanupExpired on all registered cleanable repositories and return total count', async () => {
    const cleanupBlacklist = vi.fn().mockResolvedValue(3);
    const cleanupRefreshToken = vi.fn().mockResolvedValue(7);
    const blacklistRepo: CleanableRepository = {
      cleanupExpired: cleanupBlacklist,
    };
    const refreshTokenRepo: CleanableRepository = {
      cleanupExpired: cleanupRefreshToken,
    };

    const service = new AuthCleanupService(asPinoLogger(logger), [
      blacklistRepo,
      refreshTokenRepo,
    ]);

    const totalDeleted = await service.runCleanup();

    expect(cleanupBlacklist).toHaveBeenCalledTimes(1);
    expect(cleanupRefreshToken).toHaveBeenCalledTimes(1);
    expect(totalDeleted).toBe(10);
    expect(logger.info).toHaveBeenCalledWith(
      { deletedCount: 10, repositoriesCount: 2 },
      'Auth token cleanup completed',
    );
  });

  it('should return 0 cleanly when no cleanable repositories are registered', async () => {
    const service = new AuthCleanupService(asPinoLogger(logger));

    const totalDeleted = await service.runCleanup();

    expect(totalDeleted).toBe(0);
    expect(logger.info).toHaveBeenCalledWith(
      { deletedCount: 0, repositoriesCount: 0 },
      'Auth token cleanup completed',
    );
  });

  it('should log error and rethrow if a repository fails during cleanup', async () => {
    const dbError = new Error('Cleanup query failed');
    const failingRepo: Mocked<CleanableRepository> = {
      cleanupExpired: vi.fn().mockRejectedValue(dbError),
    };

    const service = new AuthCleanupService(asPinoLogger(logger), [failingRepo]);

    await expect(service.runCleanup()).rejects.toThrow('Cleanup query failed');
    expect(logger.error).toHaveBeenCalledWith(
      { err: dbError, repository: 'Object' },
      'Failed to run auth token cleanup: Cleanup query failed',
    );
  });

  it('should log fallback message when a non-Error rejection occurs', async () => {
    const failingRepo: Mocked<CleanableRepository> = {
      cleanupExpired: vi.fn().mockRejectedValue('Connection lost'),
    };

    const service = new AuthCleanupService(asPinoLogger(logger), [failingRepo]);

    await expect(service.runCleanup()).rejects.toBe('Connection lost');
    expect(logger.error).toHaveBeenCalledWith(
      { err: 'Connection lost', repository: 'Object' },
      'Failed to run auth token cleanup: Unknown error',
    );
  });

  it('should keep cleaning the other repositories when one fails, then rethrow', async () => {
    const dbError = new Error('Cleanup query failed');
    const failingRepo: CleanableRepository = {
      cleanupExpired: vi.fn().mockRejectedValue(dbError),
    };
    const okRepo: CleanableRepository = {
      cleanupExpired: vi.fn().mockResolvedValue(5),
    };

    const service = new AuthCleanupService(asPinoLogger(logger), [
      failingRepo,
      okRepo,
    ]);

    await expect(service.runCleanup()).rejects.toBe(dbError);
    expect(okRepo.cleanupExpired).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      { deletedCount: 5, repositoriesCount: 2 },
      'Auth token cleanup completed',
    );
  });

  describe('distributed lock', () => {
    const makeLock = (token: string | false | null) => ({
      acquireLock: vi
        .fn<DistributedLock['acquireLock']>()
        .mockResolvedValue(token),
      releaseLock: vi
        .fn<DistributedLock['releaseLock']>()
        .mockResolvedValue(undefined),
    });

    it('should take the lock, run, and release it', async () => {
      const lock = makeLock('lock-token');
      const repo: CleanableRepository = {
        cleanupExpired: vi.fn().mockResolvedValue(2),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        lock,
      );

      await expect(service.runCleanup()).resolves.toBe(2);

      expect(lock.acquireLock).toHaveBeenCalledWith(
        'lock:auth-token-cleanup',
        600000,
      );
      expect(lock.releaseLock).toHaveBeenCalledWith(
        'lock:auth-token-cleanup',
        'lock-token',
      );
    });

    it('should skip the run when another instance holds the lock', async () => {
      const lock = makeLock(false);
      const repo: CleanableRepository = { cleanupExpired: vi.fn() };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        lock,
      );

      await expect(service.runCleanup()).resolves.toBe(0);
      expect(repo.cleanupExpired).not.toHaveBeenCalled();
      expect(lock.releaseLock).not.toHaveBeenCalled();
    });

    it('should release the lock even when cleanup fails', async () => {
      const lock = makeLock('lock-token');
      const repo: CleanableRepository = {
        cleanupExpired: vi.fn().mockRejectedValue(new Error('boom')),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        lock,
      );

      await expect(service.runCleanup()).rejects.toThrow('boom');
      expect(lock.releaseLock).toHaveBeenCalledTimes(1);
    });

    it('should run without the lock when the store has none to give', async () => {
      const lock = makeLock(null);
      const repo: CleanableRepository = {
        cleanupExpired: vi.fn().mockResolvedValue(1),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        lock,
      );

      await expect(service.runCleanup()).resolves.toBe(1);
      expect(lock.releaseLock).not.toHaveBeenCalled();
    });

    it('should run without a lock when there is no lock provider', async () => {
      const repo: CleanableRepository = {
        cleanupExpired: vi.fn().mockResolvedValue(3),
      };
      const service = new AuthCleanupService(asPinoLogger(logger), [repo]);

      await expect(service.runCleanup()).resolves.toBe(3);
    });
  });
});
