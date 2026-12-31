import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';

// Debt 125: a token without jti or sid could not be revoked by logout or
// logout-all, so the API no longer accepts it
describe('Access token claims (e2e)', () => {
  const helper = new E2EHelper();

  beforeAll(() => helper.bootstrap());
  afterAll(() => helper.teardown());

  const getSessions = (claims: Record<string, unknown>) =>
    request(helper.getApp().getHttpServer() as never)
      .get('/api/v1/auth/sessions')
      .set(
        'Authorization',
        `Bearer ${helper
          .getApp()
          .get(JwtService)
          .sign({
            sub: randomUUID(),
            email: 'claims@example.com',
            ...claims,
          })}`,
      );

  it('should accept a token with jti and sid', async () => {
    await getSessions({ jti: randomUUID(), sid: randomUUID() }).expect(200);
  });

  it('should reject a token without jti', async () => {
    await getSessions({ sid: randomUUID() }).expect(401);
  });

  it('should reject a token without sid', async () => {
    await getSessions({ jti: randomUUID() }).expect(401);
  });

  it('should reject a token with an empty jti or sid', async () => {
    await getSessions({ jti: '', sid: randomUUID() }).expect(401);
    await getSessions({ jti: randomUUID(), sid: '' }).expect(401);
  });
});
