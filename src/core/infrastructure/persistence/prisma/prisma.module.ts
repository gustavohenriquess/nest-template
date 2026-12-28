import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [
    {
      provide: PrismaService,
      useFactory: (configService: ConfigService, logger: PinoLogger) => {
        const url = configService.get<string>('DATABASE_URL');
        return new PrismaService(url!, logger);
      },
      inject: [ConfigService, PinoLogger],
    },
  ],
  exports: [PrismaService],
})
export class PrismaModule {}
