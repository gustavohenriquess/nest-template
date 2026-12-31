import type { Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import { BigQueryHealthIndicator } from './bigquery.health-indicator';
import { HealthIndicatorService } from '@nestjs/terminus';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';

describe('BigQueryHealthIndicator', () => {
  let indicator: BigQueryHealthIndicator;
  let bqMock: Mocked<BigQueryService>;

  const logger = { error: vi.fn() };

  beforeEach(async () => {
    logger.error.mockClear();
    bqMock = {
      query: vi.fn(),
    } as unknown as Mocked<BigQueryService>;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BigQueryHealthIndicator,
        HealthIndicatorService,
        {
          provide: getLoggerToken(BigQueryHealthIndicator.name),
          useValue: logger,
        },
        { provide: BigQueryService, useValue: bqMock },
      ],
    }).compile();

    indicator = module.get<BigQueryHealthIndicator>(BigQueryHealthIndicator);
  });

  it('should return healthy if query succeeds', async () => {
    bqMock.query.mockResolvedValue([1]);
    const result = await indicator.isHealthy('bigquery');
    expect(result).toEqual({ bigquery: { status: 'up' } });
  });

  it('should report down if query fails', async () => {
    bqMock.query.mockRejectedValue(new Error('Query failed'));
    await expect(indicator.isHealthy('bigquery')).resolves.toMatchObject({
      bigquery: { status: 'down' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should handle non-error rejections', async () => {
    bqMock.query.mockRejectedValue('String error');
    await expect(indicator.isHealthy('bigquery')).resolves.toMatchObject({
      bigquery: { status: 'down' },
    });
  });

  it('should report down when BigQuery is disabled (service is null)', async () => {
    const disabled = new BigQueryHealthIndicator(
      null,
      logger as unknown as PinoLogger,
      new HealthIndicatorService(),
    );
    await expect(disabled.isHealthy('bigquery')).resolves.toEqual({
      bigquery: { status: 'down', message: 'BigQuery is disabled' },
    });
  });
});
