import { Test, TestingModule } from '@nestjs/testing';
import { getLoggerToken } from 'nestjs-pino';
import { PrismaHealthIndicator } from './prisma.health';
import { HealthCheckError } from '@nestjs/terminus';
import { PrismaClient } from '@prisma/client';

describe('PrismaHealthIndicator', () => {
  let indicator: PrismaHealthIndicator;
  let prismaMock: jest.Mocked<PrismaClient>;

  const logger = { error: jest.fn() };

  beforeEach(async () => {
    logger.error.mockClear();
    prismaMock = {
      $queryRaw: jest.fn(),
    } as unknown as jest.Mocked<PrismaClient>;
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrismaHealthIndicator,
        {
          provide: getLoggerToken(PrismaHealthIndicator.name),
          useValue: logger,
        },
      ],
    }).compile();

    indicator = module.get<PrismaHealthIndicator>(PrismaHealthIndicator);
  });

  it('should return healthy if query succeeds', async () => {
    (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([1]);
    const result = await indicator.isHealthy('database', prismaMock);
    expect(result).toEqual({ database: { status: 'up' } });
  });

  it('should throw HealthCheckError if query fails', async () => {
    (prismaMock.$queryRaw as jest.Mock).mockRejectedValue(
      new Error('Connection failed'),
    );
    await expect(indicator.isHealthy('database', prismaMock)).rejects.toThrow(
      HealthCheckError,
    );
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as unknown },
      expect.any(String),
    );
  });

  it('should handle non-error rejections', async () => {
    (prismaMock.$queryRaw as jest.Mock).mockRejectedValue('String error');
    await expect(indicator.isHealthy('database', prismaMock)).rejects.toThrow(
      HealthCheckError,
    );
  });
});
