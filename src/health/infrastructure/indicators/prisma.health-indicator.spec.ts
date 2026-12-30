import type { Mock, Mocked } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getLoggerToken } from 'nestjs-pino';
import { PrismaHealthIndicator } from './prisma.health-indicator';
import { HealthCheckError } from '@nestjs/terminus';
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

  it('should throw HealthCheckError if query fails', async () => {
    (prismaMock.$queryRaw as Mock).mockRejectedValue(
      new Error('Connection failed'),
    );
    await expect(indicator.isHealthy('database')).rejects.toThrow(
      HealthCheckError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should handle non-error rejections', async () => {
    (prismaMock.$queryRaw as Mock).mockRejectedValue('String error');
    await expect(indicator.isHealthy('database')).rejects.toThrow(
      HealthCheckError,
    );
  });
});
