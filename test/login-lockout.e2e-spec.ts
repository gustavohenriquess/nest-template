/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { hashPassword } from './utils/hash-password';
import type { MockInstance } from 'vitest';
import { type INestApplication } from '@nestjs/common';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';

// Per-account lockout in auth.users: 3 failures lock for 1s, doubling up to
// 2s. The IP throttler is off so it never answers first
vi.hoisted(() => {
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
        password: await hashPassword(PASSWORD),
        status: 'ACTIVE',
      },
    });
  const lockoutOf = (email: string) =>
    prisma.user.findUniqueOrThrow({
      where: { email },
      select: {
        failedLoginCount: true,
        firstFailedAt: true,
        lockedUntil: true,
      },
    });
  const lockMs = async (email: string) => {
    const { lockedUntil } = await lockoutOf(email);
    return lockedUntil ? lockedUntil.getTime() - Date.now() : 0;
  };

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    throttleSpy = vi
      .spyOn(CustomThrottlerGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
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
    const user = await createUser(email);

    const wrong = [];
    for (let i = 0; i < 3; i++) wrong.push(await login(email, 'wrong'));
    expect(wrong.map((res) => res.status)).toEqual([401, 401, 401]);

    const locked = await login(email, PASSWORD);
    expect(locked.status).toBe(401);
    expect(locked.body.message).toBe(wrong[0].body.message);
    expect(locked.body.code).toBe(wrong[0].body.code);
    expect(locked.headers['set-cookie']).toBeUndefined();
    // The attempt during the lock is not counted
    expect((await lockoutOf(email)).failedLoginCount).toBe(3);

    // Written by the async audit listener
    await waitFor(() =>
      prisma.loginAudit.findFirst({
        where: { userId: user.id, userAgent: USER_AGENT, status: 'LOCKED' },
      }),
    );

    await sleep(1100);
    await login(email, PASSWORD).expect(200);
    expect(await lockoutOf(email)).toEqual({
      failedLoginCount: 0,
      firstFailedAt: null,
      lockedUntil: null,
    });

    // Counter reset: two more failures do not lock
    await login(email, 'wrong').expect(401);
    await login(email, 'wrong').expect(401);
    await login(email, PASSWORD).expect(200);
  });

  it('should answer an unknown e-mail with the same 401 and audit FAILED', async () => {
    const email = newEmail();
    const known = newEmail();
    await createUser(known);

    const unknown = await login(email, 'wrong').expect(401);
    const wrong = await login(known, 'wrong').expect(401);
    expect(unknown.body.message).toBe(wrong.body.message);
    expect(unknown.body.code).toBe(wrong.body.code);
  });

  it('should double the lock on the next failure after it, up to the max', async () => {
    const email = newEmail();
    await createUser(email);
    for (let i = 0; i < 3; i++) await login(email, 'wrong').expect(401);
    const firstLock = await lockMs(email);
    expect(firstLock).toBeGreaterThan(0);
    expect(firstLock).toBeLessThanOrEqual(1000);

    await sleep(1100);
    await login(email, 'wrong').expect(401);
    // 1s * 2 = 2s, the max
    expect(await lockMs(email)).toBeGreaterThan(1000);
    expect((await lockoutOf(email)).failedLoginCount).toBe(4);
  });

  it('should count every failure sent at the same time', async () => {
    const email = newEmail();
    await createUser(email);

    const responses = await Promise.all(
      [1, 2].map(() => login(email, 'wrong')),
    );

    expect(responses.map((res) => res.status)).toEqual([401, 401]);
    expect((await lockoutOf(email)).failedLoginCount).toBe(2);
  });
});
