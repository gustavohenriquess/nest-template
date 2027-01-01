import request from 'supertest';
import * as argon2 from 'argon2';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { waitFor } from './utils/wait-for';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';

const PASSWORD = 'RaceRehash123';
const EMAIL = 'race@argon2-rehash.test';
const BURST = 8;
const ROUNDS = 3;

// The first login rehashes the old hash the others verified: their session
// check must not refuse them with the right password
describe('concurrent logins with an old argon2 hash (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  const login = () =>
    request(app.getHttpServer() as never)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
  const legacyHash = () =>
    argon2.hash(PASSWORD, { memoryCost: 65536, timeCost: 3, parallelism: 4 });
  const storedHash = async () =>
    (await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } })).password;

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    vi.spyOn(CustomThrottlerGuard.prototype, 'canActivate').mockResolvedValue(
      true,
    );
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    await prisma.user.create({
      data: {
        name: 'Race',
        email: EMAIL,
        password: await legacyHash(),
        status: 'ACTIVE',
      },
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.user.deleteMany({ where: { email: EMAIL } });
    await helper.teardown();
  });

  it('should log every one of them in and leave a current hash', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const legacy = await legacyHash();
      await prisma.user.update({
        where: { email: EMAIL },
        data: { password: legacy },
      });

      const responses = await Promise.all(
        Array.from({ length: BURST }, () => login()),
      );

      expect(responses.map((res) => res.status)).toEqual(
        Array(BURST).fill(200),
      );
      await waitFor(async () =>
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/.test((await storedHash()) ?? '')
          ? true
          : null,
      );
    }
  });
});
