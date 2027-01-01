import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';

// Retry-After and X-RateLimit-Reset carried the window's timeToExpire, not
// the block: blocked late in the window, a client that waited Retry-After
// got another 429. A 2 s window with a limit of 2 makes it measurable
vi.hoisted(() => {
  process.env.THROTTLE_TTL = '2000';
  process.env.THROTTLE_LIMIT = '2';
});

const EMAIL = 'retry@throttler-retry-after.test';
const PASSWORD = 'RetryAfter123';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Throttler Retry-After (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  const login = (password: string) =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    await prisma.user.create({
      data: {
        name: 'Retry',
        email: EMAIL,
        password: await hashPassword(PASSWORD),
        status: 'ACTIVE',
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    await helper.teardown();
  });

  it('should accept the request sent after waiting Retry-After', async () => {
    await login('wrong').expect(401);
    // Blocked late in the window: the window has ~1 s left, the block 2 s
    await sleep(1200);
    await login('wrong').expect(401);
    const blocked = await login('wrong').expect(429);

    const retryAfter = Number(blocked.headers['retry-after']);
    await sleep(retryAfter * 1000);
    // Before the fix: Retry-After 1, and the retry still got 429
    await login(PASSWORD).expect(200);

    // The same value the library sends for the block
    expect(blocked.headers['x-ratelimit-reset']).toBe(String(retryAfter));
    expect(blocked.headers['retry-after']).toBe(
      blocked.headers['retry-after-global'],
    );
  });
});
