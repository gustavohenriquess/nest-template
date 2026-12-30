import request from 'supertest';
import { randomInt } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { CacheService } from '@/core/cache/cache.service';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';

// Debt 121: the throttler counted in memory, so N replicas allowed N times
// THROTTLE_LIMIT. The cache turns Redis on (the disposable redis-test service)
// and TRUST_PROXY lets each test pick a client address of its own
vi.hoisted(() => {
  process.env.CACHE_ENABLED = 'true';
  process.env.TRUST_PROXY = '1';
  process.env.THROTTLE_LIMIT = '4';
});

// Two app instances on the same Redis, as two replicas behind a load balancer
describe('Throttler on Redis (e2e)', () => {
  const helpers = [new E2EHelper(), new E2EHelper()];
  let apps: INestApplication[];

  const redisOf = (app: INestApplication) => app.get(CacheService).getClient()!;
  // A fresh address per run: the counters outlive the run in Redis
  const newClient = () => `198.18.${randomInt(256)}.${randomInt(1, 255)}`;
  const failedLogin = (app: INestApplication, client: string) =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', client)
      .send({ email: 'nobody@throttler-redis.test', password: 'wrong' });

  beforeAll(async () => {
    apps = [await helpers[0].bootstrap(), await helpers[1].bootstrap()];
    // Commands fail at once until connected (enableOfflineQueue: false)
    await Promise.all(
      apps.map((app) =>
        waitFor(() =>
          Promise.resolve(redisOf(app).status === 'ready' ? true : null),
        ),
      ),
    );
  });

  afterAll(async () => {
    await Promise.all(helpers.map((helper) => helper.teardown()));
  });

  it('should share one limit across the instances', async () => {
    const client = newClient();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await failedLogin(apps[i % 2], client)).status);
    }

    // Before the fix: 401 x6, each instance let 4 through
    expect(statuses).toEqual([401, 401, 401, 401, 429, 429]);
  });

  it('should fall back to the in-memory limit when Redis is down', async () => {
    const client = newClient();
    redisOf(apps[1]).disconnect();

    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await failedLogin(apps[1], client)).status);
    }

    expect(statuses).toEqual([401, 401, 401, 401, 429]);
  });
});
