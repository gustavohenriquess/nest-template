/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { createHash } from 'node:crypto';
import request from 'supertest';
import { hashPassword } from './utils/hash-password';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { E2EHelper } from './utils/e2e-helper';

// The config is read when AppModule is imported, so turn the breach check on
// before any import runs. fetch is stubbed: the real HIBP is never called
vi.hoisted(() => {
  process.env.PASSWORD_BREACH_CHECK_ENABLED = 'true';
});

const BREACHED = 'breached password 1';
const SHA1 = (value: string) =>
  createHash('sha1').update(value).digest('hex').toUpperCase();

describe('Password policy (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let fetchMock: ReturnType<typeof vi.fn>;

  const http = () => request(app.getHttpServer() as never);
  const createUser = (password: string, email = 'policy@policy.test') =>
    http()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Policy Test User', email, password });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    await prisma.user.deleteMany();
    const password = 'admin password for policy';
    await prisma.user.create({
      data: {
        email: 'admin@policy.test',
        name: 'Admin',
        password: await hashPassword(password),
        status: 'ACTIVE',
        roles: {
          connectOrCreate: {
            where: { name: 'ADMIN' },
            create: { name: 'ADMIN' },
          },
        },
      },
    });
    const login = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'admin@policy.test', password })
      .expect(200);
    token = login.body.data.accessToken;
  });

  beforeEach(() => {
    // Answers like the range API: the breached suffix with a count, padding
    fetchMock = vi.fn((url: string) => {
      const prefix = url.split('/').pop();
      const sha1 = SHA1(BREACHED);
      const body =
        prefix === sha1.slice(0, 5)
          ? `${sha1.slice(5)}:12345\r\n${'0'.repeat(35)}:0`
          : `${'0'.repeat(35)}:0`;
      return Promise.resolve(new Response(body));
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await prisma.user.deleteMany({
      where: { email: { not: 'admin@policy.test' } },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await helper.teardown();
  });

  it('should create a user with a long password and no composition rules', async () => {
    await createUser('all lowercase words here').expect(201);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toMatch(
      /^https:\/\/api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/,
    );
  });

  it.each([
    ['shorter than 8', 'a'.repeat(7), 'Password must be at least 8 characters'],
    [
      'longer than 64',
      'a'.repeat(65),
      'Password must be at most 64 characters',
    ],
    [
      'equal to the email',
      'POLICY@policy.test',
      'Password must not match your email or name',
    ],
  ])(
    'should refuse a password %s with 400 APP-300',
    async (_l, password, message) => {
      const res = await createUser(password).expect(400);
      expect(res.body.error).toMatchObject({ code: 'APP-300', message });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('should refuse a breached password without revealing the count', async () => {
    const res = await createUser(BREACHED).expect(400);
    expect(res.body.error).toMatchObject({
      code: 'APP-300',
      message:
        'This password has appeared in a data breach; choose a different one',
    });
    expect(JSON.stringify(res.body)).not.toContain('12345');
  });

  it('should apply the policy to a password change, against the stored name', async () => {
    const created = await createUser('first good password').expect(201);
    const id = created.body.data.id;
    const patch = (body: object) =>
      http()
        .patch(`/api/v1/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    const sameAsName = await patch({ password: 'policy test user' }).expect(
      400,
    );
    expect(sameAsName.body.error.message).toBe(
      'Password must not match your email or name',
    );
    await patch({ password: BREACHED }).expect(400);
    // An empty password is refused, not silently ignored
    const empty = await patch({ password: '' }).expect(400);
    expect(empty.body.error).toMatchObject({
      code: 'APP-300',
      message: 'Password must be at least 8 characters',
    });
    await patch({ password: 'second good password' }).expect(200);
  });

  it('should accept the password when HIBP is down and the check fails open', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await createUser('all lowercase words here').expect(201);
  });

  it('should answer 503 APP-004 when HIBP is down and the check fails closed', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    const config = app.get(ConfigService);
    const get = config.get.bind(config);
    vi.spyOn(config, 'get').mockImplementation((key: string) =>
      key === 'PASSWORD_BREACH_CHECK_FAIL_OPEN' ? false : get(key),
    );

    const res = await createUser('all lowercase words here').expect(503);
    expect(res.body.error).toMatchObject({
      code: 'APP-004',
      message: 'Password breach check unavailable; try again later',
    });
  });
});
