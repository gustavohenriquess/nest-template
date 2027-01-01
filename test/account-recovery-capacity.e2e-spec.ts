/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { hashPassword } from './utils/hash-password';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { ErrorCode } from '@/core/errors/error-codes';
import { generateOpaqueToken } from '@/core/utils/opaque-token.helper';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';

// One hash at a time and no queue, so holding the slot fills it.
// ConfigModule reads process.env when AppModule is imported, hence hoisted
vi.hoisted(() => {
  process.env.ARGON2_MAX_CONCURRENCY = '1';
  process.env.ARGON2_MAX_QUEUE = '0';
});

const EMAIL = 'full-queue@account-recovery-capacity.test';

describe('Password reset with the argon2 queue full (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  const http = () => request(app.getHttpServer() as never);
  const reset = (token: string) =>
    http()
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'NewPass123' });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    vi.spyOn(CustomThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await prisma.user.deleteMany({ where: { email: EMAIL } });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    await helper.teardown();
  });

  it('should answer 503 with Retry-After and keep the token, then reset once the queue frees', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Full Queue',
        email: EMAIL,
        password: await hashPassword('OldPass123'),
        status: 'ACTIVE',
      },
    });
    const { rawToken: token, tokenHash } = generateOpaqueToken();
    await prisma.accountToken.create({
      data: {
        userId: user.id,
        type: 'PASSWORD_RESET',
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    let release!: () => void;
    const holding = app
      .get<PasswordHasher>(PASSWORD_HASHER)
      .runInQueue(() => new Promise<void>((resolve) => (release = resolve)));

    try {
      const res = await reset(token).expect(503);
      expect(res.headers['retry-after']).toBe('1');
      expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
      const stored = await prisma.accountToken.findUniqueOrThrow({
        where: { tokenHash },
      });
      expect(stored.usedAt).toBeNull();
    } finally {
      release();
      await holding;
    }

    await reset(token).expect(204);
    await http()
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: 'NewPass123' })
      .expect(200);
  });
});
