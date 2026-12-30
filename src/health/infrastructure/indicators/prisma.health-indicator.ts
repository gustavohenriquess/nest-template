import { Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';

// The check answers down instead of hanging when the database is slow or the
// pool is exhausted (the pool's own wait is DATABASE_CONNECTION_TIMEOUT_MS)
export const PRISMA_HEALTH_TIMEOUT_MS = 3000;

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
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `Database did not answer within ${PRISMA_HEALTH_TIMEOUT_MS} ms`,
                ),
              ),
            PRISMA_HEALTH_TIMEOUT_MS,
          );
        }),
      ]);
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, `${key} is not reachable`);
      throw new HealthCheckError(
        `${key} is not reachable`,
        this.getStatus(key, false, { message }),
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
