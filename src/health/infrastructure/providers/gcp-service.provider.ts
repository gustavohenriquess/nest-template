import { type FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { type BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';
import { type PubSubService } from '@/core/infrastructure/gcp/pubsub.service';
import { type StorageService } from '@/core/infrastructure/gcp/storage.service';

type GcpService = BigQueryService | PubSubService | StorageService;

// A GCP client is built only when its *_ENABLED flag is on; otherwise the
// token resolves to null and HealthIntegrationsService skips its check.
export function gcpServiceProvider<T extends GcpService>(
  service: new (projectId: string, logger: PinoLogger) => T,
  flag: string,
): FactoryProvider<T | null> {
  return {
    provide: service,
    useFactory: (configService: ConfigService, logger: PinoLogger) =>
      configService.get<boolean>(flag)
        ? new service(
            configService.getOrThrow<string>('GCP_PRIMARY_PROJECT_ID'),
            logger,
          )
        : null,
    inject: [ConfigService, PinoLogger],
  };
}
