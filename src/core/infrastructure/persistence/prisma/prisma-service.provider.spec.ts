import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from './prisma.service';
import { prismaServiceProvider } from './prisma-service.provider';

describe('prismaServiceProvider', () => {
  it('builds PrismaService for DATABASE_URL and the pool limits without connecting', async () => {
    const info = vi.fn();
    const logger = { setContext: vi.fn(), info } as unknown as PinoLogger;
    const moduleRef = await Test.createTestingModule({
      providers: [
        {
          provide: ConfigService,
          useValue: new ConfigService({
            DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5434/unused',
            DATABASE_POOL_MAX: 4,
            DATABASE_CONNECTION_TIMEOUT_MS: 1000,
            DATABASE_IDLE_TIMEOUT_MS: 2000,
            DATABASE_STATEMENT_TIMEOUT_MS: 3000,
          }),
        },
        { provide: PinoLogger, useValue: logger },
        prismaServiceProvider,
      ],
    }).compile();

    // PrismaClient's constructor returns its own object, so instanceof does
    // not hold; the constructor name still does
    expect(moduleRef.get(PrismaService).constructor.name).toBe('PrismaService');
    expect(info).toHaveBeenCalledWith(
      {
        databaseUrl: 'postgresql://app:****@127.0.0.1:5434/unused',
        pool: {
          max: 4,
          connectionTimeoutMs: 1000,
          idleTimeoutMs: 2000,
          statementTimeoutMs: 3000,
        },
      },
      'PrismaService initialized',
    );
  });
});
