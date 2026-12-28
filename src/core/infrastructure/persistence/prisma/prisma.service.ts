import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { IPrismaService } from './prisma-service.interface';

export class PrismaService
  extends PrismaClient
  implements IPrismaService, OnModuleInit, OnModuleDestroy
{
  private readonly pool: Pool;

  // Built by a factory provider, so the logger comes from the factory
  constructor(
    databaseUrl: string,
    private readonly logger: PinoLogger,
  ) {
    const pool = new Pool({ connectionString: databaseUrl });
    const adapter = new PrismaPg(pool);

    super({ adapter });

    this.pool = pool;
    this.logger.setContext(PrismaService.name);
    this.logger.info(
      { databaseUrl: this.maskUrl(databaseUrl) },
      'PrismaService initialized',
    );
  }

  async connect() {
    try {
      await this.$connect();
      this.logger.info('Prisma connected to database');
    } catch (error) {
      this.logger.error({ err: error }, 'Error connecting to database');
      throw error;
    }
  }

  async disconnect() {
    try {
      await this.$disconnect();
      await this.pool.end();
      this.logger.info('Prisma disconnected from database');
    } catch (error) {
      this.logger.error({ err: error }, 'Error disconnecting from database');
    }
  }

  async onModuleInit() {
    await this.connect();
  }

  async onModuleDestroy() {
    await this.disconnect();
  }

  private maskUrl(url: string): string {
    try {
      const parsed = new URL(url);
      parsed.password = '****';
      return parsed.toString();
    } catch {
      return '****';
    }
  }
}
