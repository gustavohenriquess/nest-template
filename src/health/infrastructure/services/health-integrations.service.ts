import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaHealthIndicator } from '../indicators/prisma.health-indicator';
import { PubSubHealthIndicator } from '../indicators/pubsub.health-indicator';
import { BigQueryHealthIndicator } from '../indicators/bigquery.health-indicator';
import { StorageHealthIndicator } from '../indicators/storage.health-indicator';
import { RedisHealthIndicator } from '../indicators/redis.health-indicator';
import type { HealthIntegrations } from '../../application/ports/health-integrations.port';

@Injectable()
export class HealthIntegrationsService implements HealthIntegrations {
  constructor(
    private readonly prisma: PrismaHealthIndicator,
    private readonly pubsub: PubSubHealthIndicator,
    private readonly bigquery: BigQueryHealthIndicator,
    private readonly storage: StorageHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly configService: ConfigService,
  ) {}

  getIndicators() {
    const indicators = [() => this.prisma.isHealthy('prisma_default')];

    if (this.configService.get<boolean>('PUBSUB_ENABLED')) {
      indicators.push(() => this.pubsub.isHealthy('pubsub'));
    }

    if (this.configService.get<boolean>('BIGQUERY_ENABLED')) {
      indicators.push(() => this.bigquery.isHealthy('bigquery'));
    }

    if (this.configService.get<boolean>('STORAGE_ENABLED')) {
      indicators.push(() => this.storage.isHealthy('storage'));
    }

    if (this.configService.get<boolean>('CACHE_ENABLED')) {
      indicators.push(() => this.redis.isHealthy('redis'));
    }

    return indicators;
  }
}
