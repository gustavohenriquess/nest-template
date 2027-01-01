import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';

// ConfigModule reads process.env when AppModule is imported, hence hoisted.
// Password login off, Google on: the app still boots (one method is enough)
vi.hoisted(() => {
  Object.assign(process.env, {
    AUTH_PASSWORD_LOGIN_ENABLED: 'false',
    OIDC_GOOGLE_ENABLED: 'true',
    OIDC_GOOGLE_CLIENT_ID: 'google-client',
    OIDC_GOOGLE_CLIENT_SECRET: 'google-secret',
    OIDC_CALLBACK_BASE_URL: 'https://api.example.test',
    OIDC_SUCCESS_REDIRECT_URL: 'https://app.example.test/welcome',
    OIDC_ERROR_REDIRECT_URL: 'https://app.example.test/login',
  });
});

describe('Login method feature flags (e2e)', () => {
  const helper = new E2EHelper();
  const http = () => request(helper.getApp().getHttpServer() as never);

  beforeAll(() => helper.bootstrap());
  afterAll(() => helper.teardown());

  it('should list only the enabled methods', async () => {
    const res = await http().get('/api/v1/auth/providers').expect(200);
    expect((res.body as { data: unknown }).data).toEqual({
      providers: ['google'],
    });
  });

  it('should answer the password login like a missing route', async () => {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'someone@example.com', password: 'whatever123' })
      .expect(404);
    expect(JSON.stringify(res.body)).toContain(
      'Cannot POST /api/v1/auth/login',
    );
  });

  it('should answer a provider that is off with 404, before any redirect', async () => {
    await http().get('/api/v1/auth/oidc/apple/authorize').expect(404);
    await http().post('/api/v1/auth/oidc/apple/callback').expect(404);
    await http().get('/api/v1/auth/oidc/microsoft/callback').expect(404);
  });

  it('should keep the session routes, which serve every login method', async () => {
    await http().post('/api/v1/auth/refresh').expect(401);
    await http().get('/api/v1/auth/sessions').expect(401);
  });
});
