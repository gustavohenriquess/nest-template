import type { HealthIndicatorFunction } from '@nestjs/terminus';

export const HEALTH_INTEGRATIONS = Symbol('HEALTH_INTEGRATIONS');

export interface HealthIntegrations {
  getIndicators(): HealthIndicatorFunction[];
}
