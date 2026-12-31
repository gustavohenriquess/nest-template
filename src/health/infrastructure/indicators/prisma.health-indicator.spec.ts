import type { Mock, Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken } from 'nestjs-pino';
import {
  PRISMA_HEALTH_TIMEOUT_MS,
  PrismaHealthIndicator,
} from './prisma.health-indicator';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';

describe('PrismaHealthIndicator', () => {
  let indicator: PrismaHealthIndicator;
  let prismaMock: Mocked<PrismaService>;

  const logger = { error: vi.fn() };

  beforeEach(async () => {
    logger.error.mockClear();
    prismaMock = {
      $queryRaw: vi.fn(),
    } as unknown as Mocked<PrismaService>;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrismaHealthIndicator,
        HealthIndicatorService,
        {
          provide: getLoggerToken(PrismaHealthIndicator.name),
          useValue: logger,
        },
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    indicator = module.get<PrismaHealthIndicator>(PrismaHealthIndicator);
  });

  it('should return healthy if query succeeds', async () => {
    (prismaMock.$queryRaw as Mock).mockResolvedValue([1]);
    const result = await indicator.isHealthy('database');
    expect(result).toEqual({ database: { status: 'up' } });
  });

  it('should report down if query fails', async () => {
    (prismaMock.$queryRaw as Mock).mockRejectedValue(
      new Error('Connection failed'),
    );
    await expect(indicator.isHealthy('database')).resolves.toMatchObject({
      database: { status: 'down' },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should handle non-error rejections', async () => {
    (prismaMock.$queryRaw as Mock).mockRejectedValue('String error');
    await expect(indicator.isHealthy('database')).resolves.toMatchObject({
      database: { status: 'down' },
    });
  });

  it('should answer down when the query does not finish in time', async () => {
    vi.useFakeTimers();
    try {
      (prismaMock.$queryRaw as Mock).mockReturnValue(new Promise(() => {}));
      const check = indicator.isHealthy('database');
      const assertion = expect(check).resolves.toMatchObject({
        database: { status: 'down' },
      });

      await vi.advanceTimersByTimeAsync(PRISMA_HEALTH_TIMEOUT_MS);

      await assertion;
      expect(logger.error).toHaveBeenCalledWith(
        { err: expect.any(Error) as unknown },
        'database is not reachable',
      );
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should clear the timer when the query answers', async () => {
    vi.useFakeTimers();
    try {
      (prismaMock.$queryRaw as Mock).mockResolvedValue([1]);
      await indicator.isHealthy('database');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
