import { type FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from './prisma.service';

// DATABASE_URL is required by the env schema
export const prismaServiceProvider: FactoryProvider<PrismaService> = {
  provide: PrismaService,
  useFactory: (configService: ConfigService, logger: PinoLogger) => {
    const url = configService.get<string>('DATABASE_URL');
    return new PrismaService(url!, logger);
  },
  inject: [ConfigService, PinoLogger],
};
