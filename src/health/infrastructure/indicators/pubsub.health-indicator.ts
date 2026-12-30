import { Inject, Injectable } from '@nestjs/common';
import {
  HealthIndicator,
  HealthIndicatorResult,
  HealthCheckError,
} from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

// Answers down instead of waiting for the client's gRPC deadline (60 s) when
// Pub/Sub does not answer; same budget as the Prisma indicator
export const PUBSUB_HEALTH_TIMEOUT_MS = 3000;

@Injectable()
export class PubSubHealthIndicator extends HealthIndicator {
  constructor(
    // null when PubSub is disabled (see HealthModule)
    @Inject(PubSubService)
    private readonly service: PubSubService | null,
    @InjectPinoLogger(PubSubHealthIndicator.name)
    private readonly logger: PinoLogger,
    private readonly configService: ConfigService,
  ) {
    super();
  }

  /**
   * Verifies connectivity to PubSub without publishing: reads the metadata
   * of PUBSUB_HEALTH_TOPIC (down if it does not exist), else lists topics.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    let timer: NodeJS.Timeout | undefined;
    try {
      if (!this.service) {
        throw new Error('PubSub is disabled');
      }
      await Promise.race([
        this.service.checkConnection(
          this.configService.get<string>('PUBSUB_HEALTH_TOPIC'),
        ),
        new Promise((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `PubSub did not answer within ${PUBSUB_HEALTH_TIMEOUT_MS} ms`,
                ),
              ),
            PUBSUB_HEALTH_TIMEOUT_MS,
          );
        }),
      ]);
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'PubSub check failed');
      throw new HealthCheckError(
        'PubSub check failed',
        this.getStatus(key, false, { message }),
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
