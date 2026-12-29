import { Inject, Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

@Injectable()
export class PubSubHealthIndicator extends HealthIndicator {
  constructor(
    // null when PubSub is disabled (see HealthModule)
    @Inject(PubSubService)
    private readonly service: PubSubService | null,
    @InjectPinoLogger(PubSubHealthIndicator.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  /**
   * Verifies connectivity to PubSub by attempting to publish a message
   * to a health-check topic.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    try {
      if (!this.service) {
        throw new Error('PubSub is disabled');
      }
      await this.service.publishMessage('health-check-topic', {
        ping: true,
      });
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'PubSub check failed');
      throw new HealthCheckError(
        'PubSub check failed',
        this.getStatus(key, false, { message }),
      );
    }
  }
}
