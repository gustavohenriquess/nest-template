import { type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { type PinoLogger } from 'nestjs-pino';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';

/** Limits of the pg pool behind the Prisma adapter, from the env schema. */
export interface DatabasePoolOptions {
  max: number;
  // Wait for a free connection (or to open one); 0 would wait forever
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
  // Postgres cancels a statement running longer than this
  statementTimeoutMs: number;
}

// The client gives up a little after the server-side statement_timeout, so a
// server that stops answering (network partition) cannot hang a query either
const QUERY_TIMEOUT_MARGIN_MS = 1000;

export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly pool: Pool;

  // Built by a factory provider, so the logger comes from the factory
  constructor(
    databaseUrl: string,
    private readonly logger: PinoLogger,
    poolOptions: DatabasePoolOptions,
  ) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: poolOptions.max,
      connectionTimeoutMillis: poolOptions.connectionTimeoutMs,
      idleTimeoutMillis: poolOptions.idleTimeoutMs,
      statement_timeout: poolOptions.statementTimeoutMs,
      query_timeout: poolOptions.statementTimeoutMs + QUERY_TIMEOUT_MARGIN_MS,
    });
    const adapter = new PrismaPg(pool);

    // The default format puts the calling source lines, absolute paths and
    // (on validation errors) the query arguments in error.message, which
    // reaches the logs and the span exception events
    super({ adapter, errorFormat: 'minimal' });

    this.pool = pool;
    this.logger.setContext(PrismaService.name);
    this.logger.info(
      { databaseUrl: this.maskUrl(databaseUrl), pool: poolOptions },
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
