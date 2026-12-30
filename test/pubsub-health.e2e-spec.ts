import request from 'supertest';
import { ConfigService } from '@nestjs/config';
import { E2EHelper } from './utils/e2e-helper';
import { PubSubService } from '@/core/infrastructure/gcp/pubsub.service';

// ConfigModule reads process.env when AppModule is imported, hence hoisted
vi.hoisted(() => {
  process.env.PUBSUB_ENABLED = 'true';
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
});
