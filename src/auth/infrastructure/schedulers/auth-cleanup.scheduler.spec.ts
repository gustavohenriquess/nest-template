import 'reflect-metadata';
import { CronExpression } from '@nestjs/schedule';
import type { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { AuthCleanupScheduler } from './auth-cleanup.scheduler';

describe('AuthCleanupScheduler', () => {
  it('should run every hour', () => {
    const handler = Object.getOwnPropertyDescriptor(
      AuthCleanupScheduler.prototype,
      'handle',
    )?.value as object;

    expect(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler)).toEqual({
      name: 'auth-token-cleanup',
      cronTime: CronExpression.EVERY_HOUR,
    });
  });

  it('should delegate to AuthCleanupService', async () => {
    const runCleanup = jest.fn().mockResolvedValue(1);
    const scheduler = new AuthCleanupScheduler({
      runCleanup,
    } as unknown as AuthCleanupService);

    await scheduler.handle();

    expect(runCleanup).toHaveBeenCalledTimes(1);
  });
});
