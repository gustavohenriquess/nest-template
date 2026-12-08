/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import 'reflect-metadata';
import { CronExpression } from '@nestjs/schedule';
import { CleanableRepository } from '@/auth/domain/repositories';
import { AuthCleanupService } from './auth-cleanup.service';

const SCHEDULE_CRON_OPTIONS = 'SCHEDULE_CRON_OPTIONS';
const SCHEDULER_NAME = 'SCHEDULER_NAME';

describe('AuthCleanupService', () => {
  let logger: any;

  beforeEach(() => {
    logger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
  });

  it('should configure @Cron decorator on runCleanup', () => {
    const handler = Object.getOwnPropertyDescriptor(
      AuthCleanupService.prototype,
      'runCleanup',
    )?.value;

    const cronOptions = Reflect.getMetadata(SCHEDULE_CRON_OPTIONS, handler);
    const schedulerName = Reflect.getMetadata(SCHEDULER_NAME, handler);

    expect(cronOptions).toEqual({
      name: 'auth-token-cleanup',
      cronTime: CronExpression.EVERY_HOUR,
    });
    expect(schedulerName).toBe('auth-token-cleanup');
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

    const service = new AuthCleanupService(logger, [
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
    const service = new AuthCleanupService(logger);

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

    const service = new AuthCleanupService(logger, [failingRepo]);

    await expect(service.runCleanup()).rejects.toThrow('Cleanup query failed');
    expect(logger.error).toHaveBeenCalledWith(
      { err: dbError },
      'Failed to run auth token cleanup: Cleanup query failed',
    );
  });

  it('should log fallback message when a non-Error rejection occurs', async () => {
    const failingRepo: jest.Mocked<CleanableRepository> = {
      cleanupExpired: jest.fn().mockRejectedValue('Connection lost'),
    };

    const service = new AuthCleanupService(logger, [failingRepo]);

    await expect(service.runCleanup()).rejects.toBe('Connection lost');
    expect(logger.error).toHaveBeenCalledWith(
      { err: 'Connection lost' },
      'Failed to run auth token cleanup: Unknown error',
    );
  });
});
