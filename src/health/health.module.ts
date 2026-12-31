import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './interface/controllers/health.controller';
import { PrismaHealthIndicator } from './infrastructure/indicators/prisma.health-indicator';
import { PubSubHealthIndicator } from './infrastructure/indicators/pubsub.health-indicator';
import { BigQueryHealthIndicator } from './infrastructure/indicators/bigquery.health-indicator';
import { StorageHealthIndicator } from './infrastructure/indicators/storage.health-indicator';
import { MemoryHealthIndicator } from './infrastructure/indicators/memory.health-indicator';
import { RedisHealthIndicator } from './infrastructure/indicators/redis.health-indicator';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';
import { HEALTH_INTEGRATIONS } from './application/ports/health-integrations.port';
import { HealthIntegrationsService } from './infrastructure/services/health-integrations.service';
import { gcpServiceProvider } from './infrastructure/providers/gcp-service.provider';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [
    MemoryHealthIndicator,
    PrismaHealthIndicator,
    PubSubHealthIndicator,
    BigQueryHealthIndicator,
    StorageHealthIndicator,
    RedisHealthIndicator,
    {
      provide: HEALTH_INTEGRATIONS,
      useClass: HealthIntegrationsService,
    },
    gcpServiceProvider(BigQueryService, 'BIGQUERY_ENABLED'),
    gcpServiceProvider(PubSubService, 'PUBSUB_ENABLED'),
    gcpServiceProvider(StorageService, 'STORAGE_ENABLED'),
  ],
})
export class HealthModule {}
