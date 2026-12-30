import type { Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import { PubSubHealthIndicator } from './pubsub.health-indicator';
import { HealthCheckError } from '@nestjs/terminus';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

describe('PubSubHealthIndicator', () => {
  let indicator: PubSubHealthIndicator;
  let pubSubMock: Mocked<PubSubService>;

  const logger = { error: vi.fn() };

  beforeEach(async () => {
    logger.error.mockClear();
    pubSubMock = {
      publishMessage: vi.fn(),
    } as unknown as Mocked<PubSubService>;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PubSubHealthIndicator,
        {
          provide: getLoggerToken(PubSubHealthIndicator.name),
          useValue: logger,
        },
        { provide: PubSubService, useValue: pubSubMock },
      ],
    }).compile();

    indicator = module.get<PubSubHealthIndicator>(PubSubHealthIndicator);
  });

  it('should return healthy if publish succeeds', async () => {
    pubSubMock.publishMessage.mockResolvedValue('msg-123');
    const result = await indicator.isHealthy('pubsub');
    expect(result).toEqual({ pubsub: { status: 'up' } });
  });

  it('should throw HealthCheckError if publish fails', async () => {
    pubSubMock.publishMessage.mockRejectedValue(new Error('Auth failed'));
    await expect(indicator.isHealthy('pubsub')).rejects.toThrow(
      HealthCheckError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should handle non-error rejections', async () => {
    pubSubMock.publishMessage.mockRejectedValue('String error');
    await expect(indicator.isHealthy('pubsub')).rejects.toThrow(
      HealthCheckError,
    );
  });

  it('should report down when PubSub is disabled (service is null)', async () => {
    const disabled = new PubSubHealthIndicator(
      null,
      logger as unknown as PinoLogger,
    );
    await expect(disabled.isHealthy('pubsub')).rejects.toMatchObject({
      causes: { pubsub: { status: 'down', message: 'PubSub is disabled' } },
    });
  });
});
