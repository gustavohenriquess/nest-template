import request from 'supertest';
import { setTimeout as sleep } from 'node:timers/promises';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { ErrorCode } from '@/core/errors/error-codes';

// Small limits so the test runs fast; the defaults are in env.schema.
// ConfigModule reads process.env when AppModule is imported, hence hoisted
vi.hoisted(() => {
  process.env.DATABASE_POOL_MAX = '1';
  process.env.DATABASE_CONNECTION_TIMEOUT_MS = '500';
  process.env.DATABASE_STATEMENT_TIMEOUT_MS = '1000';
});

// Debt 117: a slow database or an exhausted pool fails fast instead of
// hanging every request with no deadline
describe('Postgres pool timeouts (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  const elapsed = async (run: () => Promise<unknown>) => {
    const start = Date.now();
    await run();
    return Date.now() - start;
  };

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await helper.teardown();
  });

  it('should cancel a statement that runs past DATABASE_STATEMENT_TIMEOUT_MS', async () => {
    const ms = await elapsed(() =>
      expect(prisma.$queryRaw`SELECT 1 FROM pg_sleep(5)`).rejects.toThrow(
        /statement timeout/i,
      ),
    );
    expect(ms).toBeLessThan(3000);
  });

  it('should answer 503 on /health/integrations when the pool is exhausted', async () => {
    // Holds the only connection, idle in a transaction, for 2.5 s
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1`;
        await sleep(2500);
      },
      { maxWait: 5000, timeout: 10000 },
    );
    await sleep(100);

    let status = 0;
    const ms = await elapsed(async () => {
      const res = await request(app.getHttpServer() as never)
        .get('/api/v1/health/integrations')
        .set(
          'x-api-key',
          app.get(ConfigService).getOrThrow<string>('HEALTH_API_KEY'),
        );
      status = res.status;
    });

    expect(status).toBe(503);
    expect(ms).toBeLessThan(2000);
    await holder;

    // Once the connection is back, the pool serves again
    await expect(prisma.$queryRaw`SELECT 1`).resolves.toBeDefined();
  });

  it('should answer 503 APP-004 to an API request when the pool is exhausted', async () => {
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1`;
        await sleep(2500);
      },
      { maxWait: 5000, timeout: 10000 },
    );
    await sleep(100);

    // The login reads the user, which needs a connection
    const res = await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@pool-timeouts.test', password: 'x' });

    expect(res.status).toBe(503);
    expect((res.body as { error: { code: string } }).error.code).toBe(
      ErrorCode.SERVICE_UNAVAILABLE,
    );
    // Debt 139: a hint to back off instead of retrying at once
    expect(res.headers['retry-after']).toBe('5');
    await holder;
  });
});
