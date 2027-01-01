import request from 'supertest';
import * as argon2 from 'argon2';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { hashPassword } from './utils/hash-password';
import { waitFor } from './utils/wait-for';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { ErrorCode } from '@/core/errors/error-codes';

// One hash at a time and no queue, so a burst fills it at once.
// ConfigModule reads process.env when AppModule is imported, hence hoisted
vi.hoisted(() => {
  process.env.ARGON2_MAX_CONCURRENCY = '1';
  process.env.ARGON2_MAX_QUEUE = '0';
});

const PASSWORD = 'Capacity123';
const LEGACY = 'legacy@argon2-capacity.test';
const CURRENT = 'current@argon2-capacity.test';

describe('argon2 cost and saturation (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  const login = (email: string, password = PASSWORD) =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email, password });
  const storedHash = async (email: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { email } })).password;

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    vi.spyOn(CustomThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@argon2-capacity.test' } },
    });
    await prisma.user.createMany({
      data: [
        {
          name: 'Legacy',
          email: LEGACY,
          // The previous default: m=64 MiB, t=3, p=4
          password: await argon2.hash(PASSWORD, {
            memoryCost: 65536,
            timeCost: 3,
            parallelism: 4,
          }),
          status: 'ACTIVE',
        },
        {
          name: 'Current',
          email: CURRENT,
          password: await hashPassword(PASSWORD),
          status: 'ACTIVE',
        },
      ],
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@argon2-capacity.test' } },
    });
    await helper.teardown();
  });

  it('should accept an old hash and store it again with the current parameters', async () => {
    const legacy = await storedHash(LEGACY);

    await login(LEGACY).expect(200);

    // The rehash runs after the response
    const rehashed = await waitFor(async () => {
      const hash = await storedHash(LEGACY);
      return hash === legacy ? null : hash;
    });
    expect(rehashed).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await login(LEGACY).expect(200);
    await login(LEGACY, 'wrong-password').expect(401);
  });

  it('should keep a hash that already has the current parameters', async () => {
    const current = await storedHash(CURRENT);

    await login(CURRENT).expect(200);

    expect(await storedHash(CURRENT)).toBe(current);
  });

  it('should answer 503 with Retry-After, for known and unknown e-mails alike, once the queue is full', async () => {
    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        login(i % 2 ? CURRENT : 'nobody@argon2-capacity.test'),
      ),
    );

    const refused = responses.filter((res) => res.status === 503);
    expect(refused.length).toBeGreaterThan(0);
    expect(responses.every((res) => [200, 401, 503].includes(res.status))).toBe(
      true,
    );
    for (const res of refused) {
      expect(res.headers['retry-after']).toBe('1');
      expect((res.body as { error: { code: string } }).error.code).toBe(
        ErrorCode.SERVICE_UNAVAILABLE,
      );
    }
    // The rest of the API keeps answering, and the slot is freed
    await request(app.getHttpServer() as never)
      .get('/api/v1/health')
      .expect((res) => expect(res.status).toBeLessThan(500));
    await login(CURRENT).expect(200);
  });
});
