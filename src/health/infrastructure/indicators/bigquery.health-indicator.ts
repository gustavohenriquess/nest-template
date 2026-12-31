import { Inject, Injectable } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';

@Injectable()
export class BigQueryHealthIndicator {
  constructor(
    // null when BigQuery is disabled (see HealthModule)
    @Inject(BigQueryService)
    private readonly service: BigQueryService | null,
    @InjectPinoLogger(BigQueryHealthIndicator.name)
    private readonly logger: PinoLogger,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  /**
   * Verifies connectivity to BigQuery by running a simple query.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    try {
      if (!this.service) {
        throw new Error('BigQuery is disabled');
      }
      await this.service.query('SELECT 1');
      return indicator.up();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'BigQuery check failed');
      return indicator.down({ message });
    }
  }
}
