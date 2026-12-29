import { Inject, Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';

@Injectable()
export class BigQueryHealthIndicator extends HealthIndicator {
  constructor(
    // null when BigQuery is disabled (see HealthModule)
    @Inject(BigQueryService)
    private readonly service: BigQueryService | null,
    @InjectPinoLogger(BigQueryHealthIndicator.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  /**
   * Verifies connectivity to BigQuery by running a simple query.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    try {
      if (!this.service) {
        throw new Error('BigQuery is disabled');
      }
      await this.service.query('SELECT 1');
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'BigQuery check failed');
      throw new HealthCheckError(
        'BigQuery check failed',
        this.getStatus(key, false, { message }),
      );
    }
  }
}
