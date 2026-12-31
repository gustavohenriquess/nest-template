import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';

describe('HealthController (e2e)', () => {
  const helper = new E2EHelper();
  let configService: ConfigService;

  beforeAll(async () => {
    await helper.bootstrap();
    configService = helper.getApp().get<ConfigService>(ConfigService);
  });

  afterAll(async () => {
    await helper.teardown();
  });

  it('/api/v1/health (GET)', () => {
    return request(helper.getApp().getHttpServer() as never)
      .get('/api/v1/health')
      .expect(200)
      .expect((res) => {
        const { meta, data } = res.body as {
          meta: {
            module: string;
            severity: string;
          };
          data: {
            status: string;
            info: Record<string, unknown>;
          };
        };

        expect(meta).toBeDefined();
        expect(meta.module).toBe('health');
        expect(meta.severity).toBe('low');

        expect(data.status).toBe('ok');
        expect(data.info).toHaveProperty('memory_heap');
        expect(data.info).toHaveProperty('memory_rss');
      });
  });

  it('echoes x-correlation-id in the header and the envelope, success and error', async () => {
    const server = helper.getApp().getHttpServer() as never;

    const ok = await request(server)
      .get('/api/v1/health')
      .set('x-correlation-id', 'e2e-corr-ok')
      .expect(200);
    expect(ok.headers['x-correlation-id']).toBe('e2e-corr-ok');
    expect(
      (ok.body as { meta: { correlationId: string } }).meta.correlationId,
    ).toBe('e2e-corr-ok');

    const denied = await request(server)
      .get('/api/v1/health/integrations')
      .set('x-correlation-id', 'e2e-corr-err')
      .expect(401);
    expect(denied.headers['x-correlation-id']).toBe('e2e-corr-err');
    expect(
      (denied.body as { meta: { correlationId: string } }).meta.correlationId,
    ).toBe('e2e-corr-err');
  });

  it('generates one UUID correlationId for header and envelope when none is sent (OTel off)', async () => {
    const res = await request(helper.getApp().getHttpServer() as never)
      .get('/api/v1/health')
      .expect(200);
    const id = res.headers['x-correlation-id'];
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(
      (res.body as { meta: { correlationId: string } }).meta.correlationId,
    ).toBe(id);
  });

  // Debt 129: a client id that is too long or has other characters is not
  // echoed to the response, the envelope and the logs
  it.each([
    ['too long', 'a'.repeat(65)],
    ['with other characters', 'bad id<script>'],
  ])(
    'replaces an x-correlation-id %s with a new UUID',
    async (_, correlationId) => {
      const res = await request(helper.getApp().getHttpServer() as never)
        .get('/api/v1/health')
        .set('x-correlation-id', correlationId)
        .expect(200);
      const id = res.headers['x-correlation-id'];
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
      expect(
        (res.body as { meta: { correlationId: string } }).meta.correlationId,
      ).toBe(id);
    },
  );

  it('/api/v1/health/integrations (GET)', () => {
    return request(helper.getApp().getHttpServer() as never)
      .get('/api/v1/health/integrations')
      .set('x-api-key', configService.getOrThrow<string>('HEALTH_API_KEY'))
      .expect(200)
      .expect((res) => {
        const { meta, data } = res.body as {
          meta: {
            module: string;
            severity: string;
          };
          data: {
            status: string;
            info: Record<string, unknown>;
          };
        };

        expect(meta.severity).toBe('high');
        expect(meta.module).toBe('health');

        expect(data.status).toBe('ok');
        // Check standard indicators are present via info object returned by Terminus
        expect(data.info).toHaveProperty('prisma_default');

        if (configService.get<boolean>('PUBSUB_ENABLED')) {
          expect(data.info).toHaveProperty('pubsub');
        } else {
          expect(data.info).not.toHaveProperty('pubsub');
        }

        if (configService.get<boolean>('BIGQUERY_ENABLED')) {
          expect(data.info).toHaveProperty('bigquery');
        } else {
          expect(data.info).not.toHaveProperty('bigquery');
        }

        if (configService.get<boolean>('STORAGE_ENABLED')) {
          expect(data.info).toHaveProperty('storage');
        } else {
          expect(data.info).not.toHaveProperty('storage');
        }

        if (configService.get<boolean>('CACHE_ENABLED')) {
          expect(data.info).toHaveProperty('redis');
        } else {
          expect(data.info).not.toHaveProperty('redis');
        }
      });
  });

  it('/api/v1/health/integrations (GET) should return 503 when the database is down', async () => {
    // Fails only the health query of this app instance; the test database stays up
    const prisma = helper.getApp().get(PrismaService);
    const queryRaw = vi
      .spyOn(prisma, '$queryRaw')
      .mockRejectedValueOnce(new Error('connection refused'));

    try {
      const res = await request(helper.getApp().getHttpServer() as never)
        .get('/api/v1/health/integrations')
        .set('x-api-key', configService.getOrThrow<string>('HEALTH_API_KEY'))
        .expect(503);

      expect(queryRaw).toHaveBeenCalledTimes(1);
      const { meta, error } = res.body as {
        meta: { statusCode: number; module: string };
        error: { statusCode: number; details: Record<string, unknown> };
      };
      expect(meta).toMatchObject({ statusCode: 503, module: 'health' });
      expect(error.statusCode).toBe(503);
      expect(error.details).toEqual({
        prisma_default: { status: 'down', message: 'connection refused' },
      });
    } finally {
      queryRaw.mockRestore();
    }
  });

  it('/api/v1/health/cleancache (GET) should return 404', () => {
    return request(helper.getApp().getHttpServer() as never)
      .get('/api/v1/health/cleancache')
      .expect(404);
  });

  it('/api/v1/health/integrations (GET) should return 401 without a valid API key', async () => {
    const server = helper.getApp().getHttpServer() as never;

    await request(server).get('/api/v1/health/integrations').expect(401);
    await request(server)
      .get('/api/v1/health/integrations')
      .set('x-api-key', 'wrong-health-api-key')
      .expect(401);
  });

  it('/api/v1/health (GET) should never be throttled', async () => {
    const limit = configService.getOrThrow<number>('THROTTLE_LIMIT');

    for (let i = 0; i <= limit; i++) {
      await request(helper.getApp().getHttpServer() as never)
        .get('/api/v1/health')
        .expect(200);
    }
  });
});
