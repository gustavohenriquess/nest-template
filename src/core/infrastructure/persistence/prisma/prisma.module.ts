import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { prismaServiceProvider } from './prisma-service.provider';

@Global()
@Module({
  providers: [prismaServiceProvider],
  exports: [PrismaService],
})
export class PrismaModule {}
