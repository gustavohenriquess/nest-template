import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { type App } from 'supertest/types';
import { API_KEY_SECURITY_NAME } from '@/core/auth/decorators/api-key.decorator';
import { setupSwagger } from './swagger';

describe('setupSwagger', () => {
  let app: INestApplication;

  const createApp = async (nodeEnv: string | undefined) => {
    const moduleRef = await Test.createTestingModule({}).compile();
    app = moduleRef.createNestApplication({ logger: false });
    setupSwagger(app, nodeEnv);
    await app.init();
    return app;
  };

  afterEach(async () => {
    await app.close();
  });

  it.each([['development'], ['test'], [undefined]])(
    'serves the OpenAPI document at /docs when NODE_ENV is %p',
    async (nodeEnv) => {
      const server = (await createApp(nodeEnv)).getHttpServer() as App;

      const res = await request(server).get('/docs-json').expect(200);
      const body = res.body as {
        info: Record<string, unknown>;
        components: { securitySchemes: Record<string, unknown> };
      };

      expect(body.info).toMatchObject({
        title: 'NestJS Enterprise Template',
        version: '1.0',
      });
      expect(Object.keys(body.components.securitySchemes)).toEqual(
        expect.arrayContaining(['bearer', 'cookie', API_KEY_SECURITY_NAME]),
      );
      await request(server).get('/docs').expect(200);
    },
  );

  it('does not expose the docs in production', async () => {
    const server = (await createApp('production')).getHttpServer() as App;

    await request(server).get('/docs-json').expect(404);
    await request(server).get('/docs').expect(404);
  });
});
