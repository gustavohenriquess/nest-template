import { type FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from './prisma.service';

// DATABASE_URL is required and the pool limits have defaults in the env schema
export const prismaServiceProvider: FactoryProvider<PrismaService> = {
  provide: PrismaService,
  useFactory: (configService: ConfigService, logger: PinoLogger) =>
    new PrismaService(
      configService.getOrThrow<string>('DATABASE_URL'),
      logger,
      {
        max: configService.getOrThrow<number>('DATABASE_POOL_MAX'),
        connectionTimeoutMs: configService.getOrThrow<number>(
          'DATABASE_CONNECTION_TIMEOUT_MS',
        ),
        idleTimeoutMs: configService.getOrThrow<number>(
          'DATABASE_IDLE_TIMEOUT_MS',
        ),
        statementTimeoutMs: configService.getOrThrow<number>(
          'DATABASE_STATEMENT_TIMEOUT_MS',
        ),
      },
    ),
  inject: [ConfigService, PinoLogger],
};
