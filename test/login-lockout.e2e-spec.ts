/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import * as argon2 from 'argon2';
import { type INestApplication } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import { CacheService } from '@/core/cache/cache.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';

// Per-account lockout on the disposable redis-test: 3 failures lock for 1s,
// doubling up to 2s. The IP throttler is off so it never answers first
vi.hoisted(() => {
  process.env.CACHE_ENABLED = 'true';
  process.env.AUTH_LOCKOUT_MAX_ATTEMPTS = '3';
  process.env.AUTH_LOCKOUT_WINDOW = '1m';
  process.env.AUTH_LOCKOUT_BASE_DURATION = '1s';
  process.env.AUTH_LOCKOUT_MAX_DURATION = '2s';
});

const USER_AGENT = 'LockoutE2EAgent/1.0';
const PASSWORD = 'StrongPassword123!';

describe('Login lockout per account (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let throttleSpy: MockInstance;

  // A fresh e-mail per test: the counters outlive the run in Redis
  const newEmail = () => `lockout-${randomUUID()}@example.com`;
  const login = (email: string, password: string) =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .set('User-Agent', USER_AGENT)
      .send({ email, password });
  const createUser = async (email: string) =>
    prisma.user.create({
      data: {
        email,
        name: 'Lockout User',
        password: await argon2.hash(PASSWORD),
        status: 'ACTIVE',
      },
    });
  const lockTtl = (email: string) =>
    app
      .get(CacheService)
      .getClient()!
      .pttl(
        `auth:lockout:${createHash('sha256').update(email).digest('hex')}:locked`,
      );

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    throttleSpy = vi
      .spyOn(CustomThrottlerGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    // Commands fail at once until connected (enableOfflineQueue: false)
    await waitFor(() =>
      Promise.resolve(
        app.get(CacheService).getClient()!.status === 'ready' ? true : null,
      ),
    );
  });

  afterAll(async () => {
    throttleSpy.mockRestore();
    await prisma.loginAudit.deleteMany({ where: { userAgent: USER_AGENT } });
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'lockout-' } },
    });
    await helper.teardown();
  });

  it('should refuse the right password like a wrong one while locked, audit LOCKED and reset after a success', async () => {
    const email = newEmail();
    await createUser(email);

    const wrong = [];
    for (let i = 0; i < 3; i++) wrong.push(await login(email, 'wrong'));
    expect(wrong.map((res) => res.status)).toEqual([401, 401, 401]);

    const locked = await login(email, PASSWORD);
    expect(locked.status).toBe(401);
    expect(locked.body.message).toBe(wrong[0].body.message);
    expect(locked.body.code).toBe(wrong[0].body.code);
    expect(locked.headers['set-cookie']).toBeUndefined();

    // Written by the async audit listener; no user id, the user was not read
    const audit = await waitFor(() =>
      prisma.loginAudit.findFirst({
        where: { userAgent: USER_AGENT, status: 'LOCKED' },
      }),
    );
    expect(audit.userId).toBeNull();

    await sleep(1100);
    await login(email, PASSWORD).expect(200);

    // Counter reset: two more failures do not lock
    await login(email, 'wrong').expect(401);
    await login(email, 'wrong').expect(401);
    await login(email, PASSWORD).expect(200);
  });

  it('should lock an unknown e-mail the same way', async () => {
    const email = newEmail();
    for (let i = 0; i < 3; i++) await login(email, 'wrong').expect(401);

    expect(await lockTtl(email)).toBeGreaterThan(0);
  });

  it('should not count attempts during the lock and double it on the next failure, up to the max', async () => {
    const email = newEmail();
    await createUser(email);
    for (let i = 0; i < 3; i++) await login(email, 'wrong').expect(401);
    const firstLock = await lockTtl(email);
    expect(firstLock).toBeGreaterThan(0);
    expect(firstLock).toBeLessThanOrEqual(1000);

    // Refused while locked, without extending the lock
    await login(email, 'wrong').expect(401);
    expect(await lockTtl(email)).toBeLessThanOrEqual(1000);

    await sleep(1100);
    await login(email, 'wrong').expect(401);
    // 1s * 2 = 2s, the max
    expect(await lockTtl(email)).toBeGreaterThan(1000);
  });
});
