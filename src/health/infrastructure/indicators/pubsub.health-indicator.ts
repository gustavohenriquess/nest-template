import { Inject, Injectable } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

// Answers down instead of waiting for the client's gRPC deadline (60 s) when
// Pub/Sub does not answer; same budget as the Prisma indicator
export const PUBSUB_HEALTH_TIMEOUT_MS = 3000;

@Injectable()
export class PubSubHealthIndicator {
  constructor(
    // null when PubSub is disabled (see HealthModule)
    @Inject(PubSubService)
    private readonly service: PubSubService | null,
    @InjectPinoLogger(PubSubHealthIndicator.name)
    private readonly logger: PinoLogger,
    private readonly configService: ConfigService,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  /**
   * Verifies connectivity to PubSub without publishing: reads the metadata
   * of PUBSUB_HEALTH_TOPIC (down if it does not exist), else lists topics.
   */
  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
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
      return indicator.up();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({ err: error }, 'PubSub check failed');
      return indicator.down({ message });
    } finally {
      clearTimeout(timer);
    }
  }
}
