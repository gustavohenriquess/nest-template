import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { shutdownOtel } from '../../tracing';

@Injectable()
export class LifecycleService implements OnApplicationShutdown {
  constructor(
    @InjectPinoLogger(LifecycleService.name)
    private readonly logger: PinoLogger,
  ) {}

  async onApplicationShutdown(signal?: string) {
    if (signal) {
      this.logger.info({ signal }, 'Received shutdown signal');
    }

    try {
      this.logger.info('Shutting down OpenTelemetry SDK');
      await shutdownOtel();
      this.logger.info('OpenTelemetry SDK shut down successfully');
    } catch (error) {
      this.logger.error(
        { err: error },
        'Error shutting down OpenTelemetry SDK',
      );
    }
  }
}
