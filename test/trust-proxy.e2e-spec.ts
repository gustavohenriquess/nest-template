import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { applyTrustProxy } from '@/core/bootstrap/http-options';

// Debt 110: behind a load balancer req.ip was the proxy, so every anonymous
// client shared one THROTTLE_LIMIT bucket and sessions/login_audits stored
// the proxy address. One proxy hop in front of the app (supertest plays it)
vi.hoisted(() => {
  process.env.TRUST_PROXY = '1';
});

const AGENT = 'TrustProxyE2E/1.0';

describe('TRUST_PROXY (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  const failedLogin = (forwardedFor: string) =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .set('User-Agent', AGENT)
      .set('X-Forwarded-For', forwardedFor)
      .send({ email: 'nobody@trust-proxy.test', password: 'wrong' });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    await prisma.loginAudit.deleteMany({ where: { userAgent: AGENT } });
  });

  afterAll(async () => {
    await prisma.loginAudit.deleteMany({ where: { userAgent: AGENT } });
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@trust-proxy.test' } },
    });
    await helper.teardown();
  });

  it('should give each forwarded client its own anonymous limit', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await failedLogin(`203.0.113.${i}`)).status);
    }

    // Before the fix: 401 x10 then 429 x2, one bucket for everybody
    expect(statuses).toEqual(Array(12).fill(401));
  });

  it('should store the forwarded client address in login_audits and sessions', async () => {
    await failedLogin('198.51.100.7, 203.0.113.50').expect(401);
    const audit = await waitFor(() =>
      prisma.loginAudit.findFirst({
        where: { userAgent: AGENT, ipAddress: '203.0.113.50' },
      }),
    );
    expect(audit.status).toBe('FAILED');

    const user = await prisma.user.create({
      data: {
        name: 'Proxied',
        email: 'proxied@trust-proxy.test',
        password: await hashPassword('Proxied123'),
        status: 'ACTIVE',
      },
    });
    await request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.60')
      .send({ email: 'proxied@trust-proxy.test', password: 'Proxied123' })
      .expect(200);
    const session = await prisma.session.findFirstOrThrow({
      where: { userId: user.id },
    });
    expect(session.ipAddress).toBe('203.0.113.60');
  });

  // TRUST_PROXY unset is false: a client cannot pick its own bucket
  it('should ignore X-Forwarded-For when trust proxy is off', async () => {
    applyTrustProxy(app, false);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await failedLogin(`192.0.2.${i}`)).status);
    }

    expect(statuses.filter((status) => status === 429)).toHaveLength(2);
    expect(
      await prisma.loginAudit.count({
        where: { userAgent: AGENT, ipAddress: { startsWith: '192.0.2.' } },
      }),
    ).toBe(0);
  });
});
