import { Inject, Injectable } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';

@Injectable()
export class StorageHealthIndicator {
  constructor(
    // null when Storage is disabled (see HealthModule)
    @Inject(StorageService)
    private readonly service: StorageService | null,
    @InjectPinoLogger(StorageHealthIndicator.name)
    private readonly logger: PinoLogger,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  /**
   * Verifies connectivity to Storage by listing buckets.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    try {
      if (!this.service) {
        throw new Error('Storage is disabled');
      }
      await this.service.listBuckets();
      return indicator.up();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'Storage check failed');
      return indicator.down({ message });
    }
  }
}
