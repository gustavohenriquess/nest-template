import { Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CacheService } from '@/core/cache/cache.service';

/* istanbul ignore next */
@Injectable()
export class RedisHealthIndicator extends HealthIndicator {
  /* istanbul ignore next */
  constructor(
    private readonly cacheService: CacheService,
    @InjectPinoLogger(RedisHealthIndicator.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const client = this.cacheService.getClient();

    if (!client) {
      this.logger.error('Redis connection is not initialized');
      throw new HealthCheckError(
        'Redis connection is not initialized',
        this.getStatus(key, false, { message: 'Redis is disabled' }),
      );
    }

    try {
      const ping = await client.ping();
      if (ping !== 'PONG') {
        throw new Error(`Unexpected PING reply: ${String(ping)}`);
      }
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'Redis check failed');
      throw new HealthCheckError(
        'Redis check failed',
        this.getStatus(key, false, { message }),
      );
    }
  }
}
