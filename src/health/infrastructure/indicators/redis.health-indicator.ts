import { Injectable } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CacheService } from '@/core/cache/cache.service';

@Injectable()
export class RedisHealthIndicator {
  constructor(
    private readonly cacheService: CacheService,
    @InjectPinoLogger(RedisHealthIndicator.name)
    private readonly logger: PinoLogger,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    const client = this.cacheService.getClient();

    if (!client) {
      this.logger.error('Redis connection is not initialized');
      return indicator.down({ message: 'Redis is disabled' });
    }

    try {
      const ping = await client.ping();
      if (ping !== 'PONG') {
        throw new Error(`Unexpected PING reply: ${String(ping)}`);
      }
      return indicator.up();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'Redis check failed');
      return indicator.down({ message });
    }
  }
}
