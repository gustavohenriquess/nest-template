/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import {
  PUBSUB_HEALTH_TIMEOUT_MS,
  PubSubHealthIndicator,
} from './pubsub.health-indicator';
import { HealthIndicatorService } from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

describe('PubSubHealthIndicator', () => {
  let indicator: PubSubHealthIndicator;
  let pubSubMock: Mocked<PubSubService>;

  const logger = { error: vi.fn() };
  let healthTopic: string | undefined;
  const configService = {
    get: vi.fn(() => healthTopic),
  } as unknown as ConfigService;

  beforeEach(async () => {
    logger.error.mockClear();
    healthTopic = undefined;
    pubSubMock = {
      checkConnection: vi.fn(),
    } as unknown as Mocked<PubSubService>;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PubSubHealthIndicator,
        HealthIndicatorService,
        {
          provide: getLoggerToken(PubSubHealthIndicator.name),
          useValue: logger,
        },
        { provide: PubSubService, useValue: pubSubMock },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    indicator = module.get<PubSubHealthIndicator>(PubSubHealthIndicator);
  });

  it('should return healthy if listing topics succeeds', async () => {
    pubSubMock.checkConnection.mockResolvedValue(undefined);
    const result = await indicator.isHealthy('pubsub');
    expect(result).toEqual({ pubsub: { status: 'up' } });
    expect(pubSubMock.checkConnection).toHaveBeenCalledWith(undefined);
  });

  it('should check PUBSUB_HEALTH_TOPIC when it is set', async () => {
    healthTopic = 'health-check-topic';
    pubSubMock.checkConnection.mockResolvedValue(undefined);
    await indicator.isHealthy('pubsub');
    expect(pubSubMock.checkConnection).toHaveBeenCalledWith(
      'health-check-topic',
    );
  });

  it('should report down if listing topics fails', async () => {
    pubSubMock.checkConnection.mockRejectedValue(new Error('Auth failed'));
    await expect(indicator.isHealthy('pubsub')).resolves.toMatchObject({
      pubsub: { status: 'down' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should report down when PubSub does not answer in time', async () => {
    vi.useFakeTimers();
    try {
      pubSubMock.checkConnection.mockReturnValue(new Promise(() => {}));
      const check = indicator.isHealthy('pubsub');
      const assertion = expect(check).resolves.toEqual({
        pubsub: {
          status: 'down',
          message: `PubSub did not answer within ${PUBSUB_HEALTH_TIMEOUT_MS} ms`,
        },
      });
      await vi.advanceTimersByTimeAsync(PUBSUB_HEALTH_TIMEOUT_MS);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('should handle non-error rejections', async () => {
    pubSubMock.checkConnection.mockRejectedValue('String error');
    await expect(indicator.isHealthy('pubsub')).resolves.toMatchObject({
      pubsub: { status: 'down' },
    });
  });

  it('should report down when PubSub is disabled (service is null)', async () => {
    const disabled = new PubSubHealthIndicator(
      null,
      logger as unknown as PinoLogger,
      configService,
      new HealthIndicatorService(),
    );
    await expect(disabled.isHealthy('pubsub')).resolves.toEqual({
      pubsub: { status: 'down', message: 'PubSub is disabled' },
    });
  });
});
