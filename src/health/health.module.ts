import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './interface/controllers/health.controller';
import { PrismaHealthIndicator } from './infrastructure/indicators/prisma.health';
import { PubSubHealthIndicator } from './infrastructure/indicators/pubsub.health';
import { BigQueryHealthIndicator } from './infrastructure/indicators/bigquery.health';
import { StorageHealthIndicator } from './infrastructure/indicators/storage.health';
import { RedisHealthIndicator } from './infrastructure/indicators/redis.health';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';
import { StorageService } from '@/core/infrastructure/gcp/storage.service';
// import { PubSubListenerExample } from './application/listeners/pubsub-listener.example';
import { HEALTH_INTEGRATIONS } from './application/ports/health-integrations.port';
import { HealthIntegrationsService } from './infrastructure/services/health-integrations.service';

@Module({
  imports: [TerminusModule],
  controllers: [HealthController],
  providers: [
    PrismaHealthIndicator,
    PubSubHealthIndicator,
    BigQueryHealthIndicator,
    StorageHealthIndicator,
    RedisHealthIndicator,
    // PubSubListenerExample,
    {
      provide: HEALTH_INTEGRATIONS,
      useClass: HealthIntegrationsService,
    },

    {
      provide: BigQueryService,
      useFactory: (configService: ConfigService, logger: PinoLogger) => {
        const projectId =
          configService.get<string>('GCP_PRIMARY_PROJECT_ID') ||
          'primary-project-id';
        return new BigQueryService(projectId, logger);
      },
      inject: [ConfigService, PinoLogger],
    },
    {
      provide: PubSubService,
      useFactory: (configService: ConfigService, logger: PinoLogger) => {
        const projectId =
          configService.get<string>('GCP_PRIMARY_PROJECT_ID') ||
          'primary-project-id';
        return new PubSubService(projectId, logger);
      },
      inject: [ConfigService, PinoLogger],
    },
    {
      provide: StorageService,
      useFactory: (configService: ConfigService, logger: PinoLogger) => {
        const projectId =
          configService.get<string>('GCP_PRIMARY_PROJECT_ID') ||
          'primary-project-id';
        return new StorageService(projectId, logger);
      },
      inject: [ConfigService, PinoLogger],
    },
  ],
})
export class HealthModule {}
