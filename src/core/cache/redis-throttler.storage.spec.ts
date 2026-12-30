/* eslint-disable @typescript-eslint/unbound-method */
import { ThrottlerStorageService } from '@nestjs/throttler';
import type { PinoLogger } from 'nestjs-pino';
import type { CacheService } from './cache.service';
import {
  RedisThrottlerStorage,
  THROTTLE_SCRIPT,
} from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  const evalScript = vi.fn();
  const logger = { warn: vi.fn() } as unknown as PinoLogger;
  const storageWith = (client: unknown) =>
    new RedisThrottlerStorage(
      { getClient: () => client } as unknown as CacheService,
      logger,
    );

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('counts in Redis and converts the times to seconds', async () => {
    evalScript.mockResolvedValue([5, 1500, 1, 60000]);
    const storage = storageWith({ eval: evalScript });

    await expect(
      storage.increment('key', 60000, 4, 60000, 'global'),
    ).resolves.toEqual({
      totalHits: 5,
      timeToExpire: 2,
      isBlocked: true,
      timeToBlockExpire: 60,
    });
    expect(evalScript).toHaveBeenCalledWith(
      THROTTLE_SCRIPT,
      2,
      'throttler:global:key',
      'throttler:global:key:blocked',
      60000,
      4,
      60000,
    );
  });

  it('reports a hit under the limit as not blocked', async () => {
    evalScript.mockResolvedValue([1, 60000, 0, 0]);
    const storage = storageWith({ eval: evalScript });

    await expect(
      storage.increment('key', 60000, 4, 60000, 'global'),
    ).resolves.toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('limits in memory when Redis fails', async () => {
    const err = new Error('Connection is closed.');
    evalScript.mockRejectedValue(err);
    const memory = vi.spyOn(ThrottlerStorageService.prototype, 'increment');
    const storage = storageWith({ eval: evalScript });

    const record = await storage.increment('key', 60000, 4, 60000, 'global');

    expect(record).toMatchObject({ totalHits: 1, isBlocked: false });
    expect(memory).toHaveBeenCalledWith('key', 60000, 4, 60000, 'global');
    expect(logger.warn).toHaveBeenCalledWith(
      { err },
      'Throttler storage in Redis failed; limiting in memory',
    );
    storage.onApplicationShutdown();
  });

  it('limits in memory when the cache is off', async () => {
    const storage = storageWith(undefined);

    for (let i = 0; i < 4; i++) {
      await storage.increment('key', 60000, 4, 60000, 'global');
    }
    await expect(
      storage.increment('key', 60000, 4, 60000, 'global'),
    ).resolves.toMatchObject({ totalHits: 5, isBlocked: true });
    storage.onApplicationShutdown();
  });
});
