import { FactoryProvider, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './interface/controllers/health.controller';
import { PrismaHealthIndicator } from './infrastructure/indicators/prisma.health-indicator';
import { PubSubHealthIndicator } from './infrastructure/indicators/pubsub.health-indicator';
import { BigQueryHealthIndicator } from './infrastructure/indicators/bigquery.health-indicator';
import { StorageHealthIndicator } from './infrastructure/indicators/storage.health-indicator';
import { RedisHealthIndicator } from './infrastructure/indicators/redis.health-indicator';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';
import { HEALTH_INTEGRATIONS } from './application/ports/health-integrations.port';
import { HealthIntegrationsService } from './infrastructure/services/health-integrations.service';

type GcpService = BigQueryService | PubSubService | StorageService;

// A GCP client is built only when its *_ENABLED flag is on; otherwise the
// token resolves to null and HealthIntegrationsService skips its check.
function gcpProvider(
  service: new (projectId: string, logger: PinoLogger) => GcpService,
  flag: string,
): FactoryProvider<GcpService | null> {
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

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [
    PrismaHealthIndicator,
    PubSubHealthIndicator,
    BigQueryHealthIndicator,
    StorageHealthIndicator,
    RedisHealthIndicator,
    {
      provide: HEALTH_INTEGRATIONS,
      useClass: HealthIntegrationsService,
    },
    gcpProvider(BigQueryService, 'BIGQUERY_ENABLED'),
    gcpProvider(PubSubService, 'PUBSUB_ENABLED'),
    gcpProvider(StorageService, 'STORAGE_ENABLED'),
  ],
})
export class HealthModule {}
