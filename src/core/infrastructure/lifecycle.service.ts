import {
  Injectable,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FORCED_EXIT_AFTER_MS } from '@/core/bootstrap/exit-after-flush';
import { logExportTimeoutMs } from '@/core/config/logger.config';
import { shutdownOtel } from '@/tracing';
import { findUnknownTracesSampler } from '@/core/infrastructure/telemetry/traces-sampler';

@Injectable()
export class LifecycleService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  constructor(
    @InjectPinoLogger(LifecycleService.name)
    private readonly logger: PinoLogger,
  ) {}

  // The SDK falls back to sampling every trace on an unknown sampler and only
  // says so through diag, which prints nothing: warn, but keep booting
  onApplicationBootstrap() {
    const sampler = findUnknownTracesSampler(process.env.OTEL_TRACES_SAMPLER);
    if (sampler) {
      this.logger.warn(
        { OTEL_TRACES_SAMPLER: sampler },
        'Unknown OTEL_TRACES_SAMPLER, the SDK samples every trace (parentbased_always_on)',
      );
    }
  }

  async onApplicationShutdown(signal?: string) {
    if (signal) {
      this.logger.info({ signal }, 'Received shutdown signal');
    }

    // Without a Collector, or with one under pressure, the SDK retries its
    // exports for seconds. SIGTERM gets FORCED_EXIT_AFTER_MS in all, like the
    // fatal error path, and process.exit then waits for the last log export
    // (up to OTEL_LOG_EXPORT_TIMEOUT_MS), so the SDK gets what is left
    const timeoutMs = Math.max(
      1000,
      FORCED_EXIT_AFTER_MS - logExportTimeoutMs(),
    );
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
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
        this.logger.warn({ timeoutMs }, 'OpenTelemetry SDK shutdown timed out');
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
