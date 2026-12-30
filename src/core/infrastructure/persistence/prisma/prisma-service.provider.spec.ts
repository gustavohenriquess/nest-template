import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from './prisma.service';
import { prismaServiceProvider } from './prisma-service.provider';

describe('prismaServiceProvider', () => {
  it('builds PrismaService for DATABASE_URL without connecting', async () => {
    const info = jest.fn();
    const logger = { setContext: jest.fn(), info } as unknown as PinoLogger;
    const moduleRef = await Test.createTestingModule({
      providers: [
        {
          provide: ConfigService,
          useValue: new ConfigService({
            DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5434/unused',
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
      { databaseUrl: 'postgresql://app:****@127.0.0.1:5434/unused' },
      'PrismaService initialized',
    );
  });
});
