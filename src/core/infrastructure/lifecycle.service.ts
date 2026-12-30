import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FORCED_EXIT_AFTER_MS } from '@/core/bootstrap/exit-after-flush';
import { shutdownOtel } from '@/tracing';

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

    // Without a Collector the SDK retries its exports for about 8 s; stop
    // waiting at the same limit as the fatal error path
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), FORCED_EXIT_AFTER_MS);
    });

    try {
      this.logger.info('Shutting down OpenTelemetry SDK');
      const finished = await Promise.race([
        shutdownOtel().then(() => true),
        timedOut,
      ]);
      if (finished) {
        this.logger.info('OpenTelemetry SDK shut down successfully');
      } else {
        this.logger.warn(
          { timeoutMs: FORCED_EXIT_AFTER_MS },
          'OpenTelemetry SDK shutdown timed out',
        );
      }
    } catch (error) {
      this.logger.error(
        { err: error },
        'Error shutting down OpenTelemetry SDK',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
