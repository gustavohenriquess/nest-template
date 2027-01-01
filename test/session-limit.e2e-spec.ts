import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';

const MAX_ACTIVE_SESSIONS = 5; // AUTH_MAX_ACTIVE_SESSIONS default
const BURST = 12;
const ROUNDS = 5;

// Debt 116: concurrent logins of one user never leave more than
// AUTH_MAX_ACTIVE_SESSIONS active sessions
describe('AUTH_MAX_ACTIVE_SESSIONS under concurrent logins (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: string;

  const login = () =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: 'burst@session-limit.test', password: 'Burst12345' });
  const activeSessions = () =>
    prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, currentJti: true },
    });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    vi.spyOn(CustomThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@session-limit.test' } },
    });
    userId = (
      await prisma.user.create({
        data: {
          name: 'Burst',
          email: 'burst@session-limit.test',
          password: await hashPassword('Burst12345'),
          status: 'ACTIVE',
        },
      })
    ).id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@session-limit.test' } },
    });
    await helper.teardown();
  });

  it('should keep at most the limit active after bursts of logins (audit probe)', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const responses = await Promise.all(
        Array.from({ length: BURST }, () => login()),
      );
      expect(responses.map((res) => res.status)).toEqual(
        Array(BURST).fill(200),
      );
      expect(await activeSessions()).toHaveLength(MAX_ACTIVE_SESSIONS);
    }
  });

  it('should blacklist the access tokens of the evicted sessions', async () => {
    const before = await activeSessions();
    await login().expect(200);

    const after = new Set((await activeSessions()).map(({ id }) => id));
    const evicted = before.filter(({ id }) => !after.has(id));
    expect(evicted).toHaveLength(1);
    const blacklisted = await prisma.blacklistedToken.count({
      where: {
        jti: { in: [evicted[0].currentJti, `sid:${evicted[0].id}`] },
      },
    });
    expect(blacklisted).toBe(2);
    const liveRefresh = await prisma.refreshToken.count({
      where: { sessionId: evicted[0].id, isRevoked: false },
    });
    expect(liveRefresh).toBe(0);
  });
});
