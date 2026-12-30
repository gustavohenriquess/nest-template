import type { Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import { StorageHealthIndicator } from './storage.health-indicator';
import { HealthCheckError } from '@nestjs/terminus';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';

describe('StorageHealthIndicator', () => {
  let indicator: StorageHealthIndicator;
  let storageMock: Mocked<StorageService>;

  const logger = { error: vi.fn() };

  beforeEach(async () => {
    logger.error.mockClear();
    storageMock = {
      listBuckets: vi.fn(),
    } as unknown as Mocked<StorageService>;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StorageHealthIndicator,
        {
          provide: getLoggerToken(StorageHealthIndicator.name),
          useValue: logger,
        },
        { provide: StorageService, useValue: storageMock },
      ],
    }).compile();

    indicator = module.get<StorageHealthIndicator>(StorageHealthIndicator);
  });

  it('should return healthy if listBuckets succeeds', async () => {
    storageMock.listBuckets.mockResolvedValue([]);
    const result = await indicator.isHealthy('storage');
    expect(result).toEqual({ storage: { status: 'up' } });
  });

  it('should throw HealthCheckError if listBuckets fails', async () => {
    storageMock.listBuckets.mockRejectedValue(new Error('Auth failed'));
    await expect(indicator.isHealthy('storage')).rejects.toThrow(
      HealthCheckError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should handle non-error rejections', async () => {
    storageMock.listBuckets.mockRejectedValue('String error');
    await expect(indicator.isHealthy('storage')).rejects.toThrow(
      HealthCheckError,
    );
  });

  it('should report down when Storage is disabled (service is null)', async () => {
    const disabled = new StorageHealthIndicator(
      null,
      logger as unknown as PinoLogger,
    );
    await expect(disabled.isHealthy('storage')).rejects.toMatchObject({
      causes: { storage: { status: 'down', message: 'Storage is disabled' } },
    });
  });
});
