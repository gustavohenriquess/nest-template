import { Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';

@Injectable()
export class PrismaHealthIndicator extends HealthIndicator {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(PrismaHealthIndicator.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  /**
   * Checks if the Prisma connection is healthy.
   * @param key The key to use in the health check result.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, `${key} is not reachable`);
      throw new HealthCheckError(
        `${key} is not reachable`,
        this.getStatus(key, false, { message }),
      );
    }
  }
}
