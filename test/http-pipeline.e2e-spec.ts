import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';

// Debt 122: the e2e helper rebuilt only the prefix, versioning and
// cookieParser, so helmet, CORS, compression and the shutdown hooks of
// main.ts could regress with every suite green. Both now share configureApp
const ALLOWED = 'https://app.example.com';

vi.hoisted(() => {
  process.env.ALLOWED_ORIGINS = 'https://app.example.com';
});

describe('HTTP pipeline (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let signalListeners: ((signal: 'SIGTERM') => void)[];

  beforeAll(async () => {
    const before = process.listeners('SIGTERM');
    app = await helper.bootstrap();
    signalListeners = process
      .listeners('SIGTERM')
      .filter((listener) => !before.includes(listener));
  });

  afterAll(async () => {
    await helper.teardown();
  });

  const server = () => request(app.getHttpServer() as never);

  it('should send the helmet security headers', async () => {
    const res = await server().get('/api/v1/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('should answer the CORS preflight of an allowed origin with credentials', async () => {
    const res = await server()
      .options('/api/v1/auth/login')
      .set('Origin', ALLOWED)
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);

    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-methods']).toContain('POST');
  });

  it('should not allow the CORS preflight of another origin', async () => {
    const res = await server()
      .options('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');

    // Without Access-Control-Allow-Origin the browser blocks the request
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('should gzip a response larger than 1 KB', async () => {
    const res = await server()
      .get(`/api/v1/${'a'.repeat(2048)}`)
      .set('Accept-Encoding', 'gzip')
      .expect(404);

    expect(res.headers['content-encoding']).toBe('gzip');
    expect(JSON.stringify(res.body).length).toBeGreaterThan(1024);
  });

  it('should keep the /api prefix in meta.path of an unknown route', async () => {
    const res = await server().get('/api/v1/does-not-exist').expect(404);

    expect((res.body as { meta: { path: string } }).meta.path).toBe(
      '/api/v1/does-not-exist',
    );
  });

  it('should listen to SIGTERM and exit after the shutdown hooks', async () => {
    expect(signalListeners).toHaveLength(1);
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);

    // Calls the app's own listener, not process.emit, so nothing else in the
    // worker sees a SIGTERM
    signalListeners[0]('SIGTERM');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    exit.mockRestore();
  });
});
