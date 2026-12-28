import { Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';

@Injectable()
export class StorageHealthIndicator extends HealthIndicator {
  constructor(
    @InjectPinoLogger(StorageHealthIndicator.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  /**
   * Verifies connectivity to Storage by listing buckets.
   */
  async isHealthy(
    key: string,
    service: StorageService,
  ): Promise<HealthIndicatorResult> {
    try {
      await service.listBuckets();
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'Storage check failed');
      throw new HealthCheckError(
        'Storage check failed',
        this.getStatus(key, false, { message }),
      );
    }
  }
}
