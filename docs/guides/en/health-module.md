# The Health Module

This template integrates `@nestjs/terminus` to provide advanced, enterprise-grade health checks. 

The health endpoints are exposed automatically via `src/health/interface/controllers/health.controller.ts`.

## 1. Liveness Check (`/api/v1/health`)
This is a lightweight endpoint designed for Kubernetes or Docker liveness probes. It returns instantly without checking external integrations.

**What it checks:**
- Basic memory heap limits (150MB threshold).
- Basic RSS memory usage (150MB threshold).

## 2. Readiness Check (`/api/v1/health/integrations`)
This is a heavy endpoint designed for load balancer readiness probes. It actively pings all external integrations to ensure the application is truly ready to handle traffic.

**Access:** requires the `x-api-key` header with the value of `HEALTH_API_KEY`. When the variable is not set, the endpoint returns `401`.

**What it checks:**
- **Prisma Database**: Executes a `SELECT 1` against PostgreSQL.
- **BigQuery**: Verifies dataset existence and connectivity.
- **Cloud Storage**: Verifies bucket accessibility.
- **Pub/Sub**: Verifies connectivity without publishing. With `PUBSUB_HEALTH_TOPIC` set, it reads that topic's metadata (`pubsub.topics.get`) and reports down if the topic does not exist; otherwise it lists one topic (`pubsub.topics.list`). It reports down after 3 s without an answer.

## Creating Custom Health Indicators

If you add a new external integration (e.g., Redis), you should create a custom indicator.

1. Create `redis.health-indicator.ts` in `src/health/infrastructure/indicators/`.
2. Inject `HealthIndicatorService` (Terminus 12 removed `HealthIndicator` and `HealthCheckError`) and return `up()` or `down()`; a `down` result makes the check answer 503.
3. Add it to `health-integrations.service.ts`.

```typescript
import { Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';

@Injectable()
export class RedisHealthIndicator {
  constructor(private readonly healthIndicatorService: HealthIndicatorService) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    const isUp = await pingRedis();

    return isUp ? indicator.up() : indicator.down({ message: 'Redis failed' });
  }
}
```
