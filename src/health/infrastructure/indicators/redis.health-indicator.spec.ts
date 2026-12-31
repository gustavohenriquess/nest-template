import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken } from 'nestjs-pino';
import { HealthIndicatorService } from '@nestjs/terminus';
import { RedisHealthIndicator } from './redis.health-indicator';
import { CacheService } from '@/core/cache/cache.service';

describe('RedisHealthIndicator', () => {
  let indicator: RedisHealthIndicator;
  let mockCacheService: Partial<CacheService>;
  let mockClient: { ping: Mock };

  const logger = { error: vi.fn() };

  beforeEach(async () => {
    logger.error.mockClear();
    mockClient = {
      ping: vi.fn(),
    };

    mockCacheService = {
      getClient: vi.fn().mockReturnValue(mockClient),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RedisHealthIndicator,
        HealthIndicatorService,
        {
          provide: getLoggerToken(RedisHealthIndicator.name),
          useValue: logger,
        },
        { provide: CacheService, useValue: mockCacheService },
      ],
    }).compile();

    indicator = module.get<RedisHealthIndicator>(RedisHealthIndicator);
  });

  it('should report down if client is undefined', async () => {
    (mockCacheService.getClient as Mock).mockReturnValue(undefined);

    await expect(indicator.isHealthy('redis')).resolves.toMatchObject({
      redis: { status: 'down' },
    });
  });

  it('should return healthy if ping returns PONG', async () => {
    mockClient.ping.mockResolvedValue('PONG');
    const result = await indicator.isHealthy('redis');

    expect(result).toEqual({ redis: { status: 'up' } });
  });

  it('should report down if ping returns something else', async () => {
    mockClient.ping.mockResolvedValue('PONG_FAIL');

    await expect(indicator.isHealthy('redis')).resolves.toMatchObject({
      redis: { status: 'down' },
    });
  });

  it('should report down if ping rejects', async () => {
    const cause = new Error('Connection lost');
    mockClient.ping.mockRejectedValue(cause);

    await expect(indicator.isHealthy('redis')).resolves.toEqual({
      redis: { status: 'down', message: 'Connection lost' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { err: cause },
      'Redis check failed',
    );
  });

  it('should handle non-error rejections', async () => {
    mockClient.ping.mockRejectedValue('String error');

    await expect(indicator.isHealthy('redis')).resolves.toMatchObject({
      redis: { status: 'down' },
    });
  });
});
