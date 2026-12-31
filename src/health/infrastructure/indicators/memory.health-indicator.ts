import { Injectable } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';

/**
 * Same checks and results as the Terminus 11 MemoryHealthIndicator. The
 * Terminus 12 one adds `responseTime` to each entry, which would change the
 * fields of GET /health.
 */
@Injectable()
export class MemoryHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  checkHeap(key: string, thresholdBytes: number): HealthIndicatorResult {
    return this.check(
      key,
      'heap',
      process.memoryUsage().heapUsed,
      thresholdBytes,
    );
  }

  checkRSS(key: string, thresholdBytes: number): HealthIndicatorResult {
    return this.check(key, 'rss', process.memoryUsage().rss, thresholdBytes);
  }

  private check(
    key: string,
    name: string,
    usedBytes: number,
    thresholdBytes: number,
  ): HealthIndicatorResult {
    const indicator = this.healthIndicatorService.check(key);
    return usedBytes > thresholdBytes
      ? indicator.down(`Used ${name} exceeded the set threshold`)
      : indicator.up();
  }
}
