import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';

describe('Account e-mail rate limit (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;

  beforeAll(async () => {
    app = await helper.bootstrap();
  });

  afterAll(async () => {
    await helper.teardown();
  });

  it.each([
    ['/api/v1/auth/forgot-password', { email: 'nobody@throttle.test' }],
    ['/api/v1/auth/verify-email/resend', { email: 'nobody@throttle.test' }],
    ['/api/v1/auth/verify-email', { token: '0'.repeat(64) }],
    [
      '/api/v1/auth/reset-password',
      { token: '0'.repeat(64), password: 'NewPass123' },
    ],
  ])(
    'should allow 5 calls to %s per IP and then answer 429',
    async (url, body) => {
      for (let i = 0; i < 5; i++) {
        const res = await request(app.getHttpServer() as never)
          .post(url)
          .send(body);
        expect(res.status).not.toBe(429);
      }
      const blocked = await request(app.getHttpServer() as never)
        .post(url)
        .send(body)
        .expect(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    },
  );
});
