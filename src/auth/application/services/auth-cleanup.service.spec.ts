/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/unbound-method */
import { type CleanableRepository } from '@/auth/domain/repositories';
import { type PinoLogger } from 'nestjs-pino';
import { type CacheService } from '@/core/cache/cache.service';
import { AuthCleanupService } from './auth-cleanup.service';

// Only the logger methods the service calls
const asPinoLogger = (logger: unknown) => logger as PinoLogger;

describe('AuthCleanupService', () => {
  let logger: jest.Mocked<
    Pick<PinoLogger, 'info' | 'error' | 'warn' | 'debug'>
  >;

  beforeEach(() => {
    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
  });

  it('should call cleanupExpired on all registered cleanable repositories and return total count', async () => {
    const cleanupBlacklist = jest.fn().mockResolvedValue(3);
    const cleanupRefreshToken = jest.fn().mockResolvedValue(7);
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
    const failingRepo: jest.Mocked<CleanableRepository> = {
      cleanupExpired: jest.fn().mockRejectedValue(dbError),
    };

    const service = new AuthCleanupService(asPinoLogger(logger), [failingRepo]);

    await expect(service.runCleanup()).rejects.toThrow('Cleanup query failed');
    expect(logger.error).toHaveBeenCalledWith(
      { err: dbError, repository: 'Object' },
      'Failed to run auth token cleanup: Cleanup query failed',
    );
  });

  it('should log fallback message when a non-Error rejection occurs', async () => {
    const failingRepo: jest.Mocked<CleanableRepository> = {
      cleanupExpired: jest.fn().mockRejectedValue('Connection lost'),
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
      cleanupExpired: jest.fn().mockRejectedValue(dbError),
    };
    const okRepo: CleanableRepository = {
      cleanupExpired: jest.fn().mockResolvedValue(5),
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
    const makeCache = (redis: unknown) =>
      ({ getClient: () => redis }) as unknown as CacheService;

    it('should take the lock with SET NX PX, run, and release it', async () => {
      const redis = {
        set: jest.fn().mockResolvedValue('OK'),
        eval: jest.fn().mockResolvedValue(1),
      };
      const repo: CleanableRepository = {
        cleanupExpired: jest.fn().mockResolvedValue(2),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        makeCache(redis),
      );

      await expect(service.runCleanup()).resolves.toBe(2);

      expect(redis.set).toHaveBeenCalledWith(
        'lock:auth-token-cleanup',
        expect.any(String),
        'PX',
        600000,
        'NX',
      );
      const token = redis.set.mock.calls[0][1];
      expect(redis.eval).toHaveBeenCalledWith(
        expect.any(String),
        1,
        'lock:auth-token-cleanup',
        token,
      );
    });

    it('should skip the run when another instance holds the lock', async () => {
      const redis = { set: jest.fn().mockResolvedValue(null), eval: jest.fn() };
      const repo: CleanableRepository = { cleanupExpired: jest.fn() };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        makeCache(redis),
      );

      await expect(service.runCleanup()).resolves.toBe(0);
      expect(repo.cleanupExpired).not.toHaveBeenCalled();
      expect(redis.eval).not.toHaveBeenCalled();
    });

    it('should release the lock even when cleanup fails', async () => {
      const redis = {
        set: jest.fn().mockResolvedValue('OK'),
        eval: jest.fn().mockResolvedValue(1),
      };
      const repo: CleanableRepository = {
        cleanupExpired: jest.fn().mockRejectedValue(new Error('boom')),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        makeCache(redis),
      );

      await expect(service.runCleanup()).rejects.toThrow('boom');
      expect(redis.eval).toHaveBeenCalledTimes(1);
    });

    it('should run without the lock when Redis fails to take it', async () => {
      const redis = {
        set: jest.fn().mockRejectedValue(new Error('redis down')),
        eval: jest.fn(),
      };
      const repo: CleanableRepository = {
        cleanupExpired: jest.fn().mockResolvedValue(1),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        makeCache(redis),
      );

      await expect(service.runCleanup()).resolves.toBe(1);
      expect(logger.warn).toHaveBeenCalled();
      expect(redis.eval).not.toHaveBeenCalled();
    });

    it('should log and move on when releasing the lock fails', async () => {
      const redis = {
        set: jest.fn().mockResolvedValue('OK'),
        eval: jest.fn().mockRejectedValue(new Error('redis down')),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [],
        makeCache(redis),
      );

      await expect(service.runCleanup()).resolves.toBe(0);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to release auth token cleanup lock; it expires on its TTL',
      );
    });

    it('should run without a lock when cache is disabled', async () => {
      const repo: CleanableRepository = {
        cleanupExpired: jest.fn().mockResolvedValue(3),
      };
      const service = new AuthCleanupService(
        asPinoLogger(logger),
        [repo],
        makeCache(undefined),
      );

      await expect(service.runCleanup()).resolves.toBe(3);
    });
  });
});
