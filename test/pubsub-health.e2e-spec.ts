import request from 'supertest';
import { ConfigService } from '@nestjs/config';
import { PubSub, Topic } from '@google-cloud/pubsub';
import { PinoLogger } from 'nestjs-pino';
import { E2EHelper } from './utils/e2e-helper';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

// ConfigModule reads process.env when AppModule is imported, hence hoisted
vi.hoisted(() => {
  process.env.PUBSUB_ENABLED = 'true';
  process.env.PUBSUB_HEALTH_TOPIC = 'health-check-topic';
});

// Debt 128: each health probe published a real message to
// health-check-topic, and failed when that topic did not exist
describe('Pub/Sub health check (e2e)', () => {
  const helper = new E2EHelper();

  beforeAll(() => helper.bootstrap());
  afterAll(() => helper.teardown());

  it('should report Pub/Sub up without publishing a message', async () => {
    const app = helper.getApp();
    const res = await request(app.getHttpServer() as never)
      .get('/api/v1/health/integrations')
      .set(
        'x-api-key',
        app.get(ConfigService).getOrThrow<string>('HEALTH_API_KEY'),
      )
      .expect(200);

    expect(
      (res.body as { data: { info: Record<string, unknown> } }).data.info,
    ).toHaveProperty('pubsub', { status: 'up' });
    const pubsub = app.get<Record<string, unknown>>(PubSubService);
    expect(pubsub.publishMessage).not.toHaveBeenCalled();
  });

  it('should report Pub/Sub down when PUBSUB_HEALTH_TOPIC does not exist', async () => {
    const app = helper.getApp();
    // The real service on a client that answers like the emulator without
    // the topic; listing topics still works
    vi.spyOn(PubSub.prototype, 'getTopics').mockResolvedValue([[]] as never);
    vi.spyOn(Topic.prototype, 'getMetadata').mockRejectedValue(
      Object.assign(new Error('5 NOT_FOUND: Topic not found'), { code: 5 }),
    );
    const real = new PubSubService(
      'e2e-project',
      await app.resolve(PinoLogger),
    );
    const mock = app.get<Record<string, unknown>>(PubSubService);
    const original = mock.checkConnection;
    mock.checkConnection = real.checkConnection.bind(real);

    try {
      const res = await request(app.getHttpServer() as never)
        .get('/api/v1/health/integrations')
        .set(
          'x-api-key',
          app.get(ConfigService).getOrThrow<string>('HEALTH_API_KEY'),
        )
        .expect(503);
      expect(JSON.stringify(res.body)).toContain('Topic not found');
    } finally {
      mock.checkConnection = original;
      vi.restoreAllMocks();
    }
  });

  // A paused emulator held /health/integrations for the 60 s gRPC deadline
  it('should report Pub/Sub down quickly when it does not answer', async () => {
    const app = helper.getApp();
    const mock = app.get<{ checkConnection: ReturnType<typeof vi.fn> }>(
      PubSubService,
    );
    mock.checkConnection.mockReturnValueOnce(new Promise(() => {}));

    const start = Date.now();
    const res = await request(app.getHttpServer() as never)
      .get('/api/v1/health/integrations')
      .set(
        'x-api-key',
        app.get(ConfigService).getOrThrow<string>('HEALTH_API_KEY'),
      )
      .expect(503);
    expect(Date.now() - start).toBeLessThan(5000);
    expect(JSON.stringify(res.body)).toContain('did not answer');
  }, 10000);
});
