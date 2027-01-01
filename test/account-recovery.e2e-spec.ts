/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import type { MockInstance } from 'vitest';
import request from 'supertest';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { E2EHelper } from './utils/e2e-helper';
import { hashPassword } from './utils/hash-password';
import { waitFor } from './utils/wait-for';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { LogMailer } from '@/core/infrastructure/mail/log.mailer';
import type { MailMessage } from '@/core/mail/mailer.port';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';

const DOMAIN = '@account-recovery.test';
const ACCEPTED = {
  message: 'If the e-mail is registered, a message was sent to it',
};

describe('Password reset and e-mail verification (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let throttleSpy: MockInstance;
  let mailSpy: MockInstance<(message: MailMessage) => Promise<void>>;
  let adminToken: string;

  const http = () => request(app.getHttpServer() as never);
  const createUser = async (
    local: string,
    password: string,
    data: { status?: 'ACTIVE' | 'PENDING' | 'INACTIVE'; admin?: boolean } = {},
  ) =>
    prisma.user.create({
      data: {
        name: local,
        email: `${local}${DOMAIN}`,
        password: await hashPassword(password),
        status: data.status ?? 'ACTIVE',
        ...(data.admin && {
          roles: {
            connectOrCreate: {
              where: { name: 'ADMIN' },
              create: { name: 'ADMIN' },
            },
          },
        }),
      },
    });
  const login = (local: string, password: string) =>
    http()
      .post('/api/v1/auth/login')
      .send({ email: `${local}${DOMAIN}`, password });
  const mailTo = (email: string) =>
    mailSpy.mock.calls
      .map(([message]) => message)
      .filter((m) => m.to === email);
  const tokenFrom = (message: MailMessage) =>
    new URL(message.text.split('\n').pop() as string).searchParams.get(
      'token',
    ) as string;
  const nextMail = (email: string, after = 0) =>
    waitFor(() => Promise.resolve(mailTo(email)[after]));

  beforeAll(async () => {
    mailSpy = vi.spyOn(LogMailer.prototype, 'send');
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    throttleSpy = vi
      .spyOn(CustomThrottlerGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
    await createUser('admin', 'Admin123!', { admin: true });
    adminToken = (await login('admin', 'Admin123!').expect(200)).body.data
      .accessToken;
  });

  afterAll(async () => {
    throttleSpy.mockRestore();
    mailSpy.mockRestore();
    await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
    await helper.teardown();
  });

  describe('forgot-password and reset-password', () => {
    it('should answer the same for a registered and an unknown e-mail, e-mailing only the registered one', async () => {
      await createUser('known', 'OldPass123');

      const known = await http()
        .post('/api/v1/auth/forgot-password')
        .send({ email: `Known${DOMAIN}` })
        .expect(202);
      const unknown = await http()
        .post('/api/v1/auth/forgot-password')
        .send({ email: `nobody${DOMAIN}` })
        .expect(202);

      expect(known.body.data).toEqual(ACCEPTED);
      expect(unknown.body.data).toEqual(ACCEPTED);
      await nextMail(`known${DOMAIN}`);
      expect(mailTo(`nobody${DOMAIN}`)).toHaveLength(0);
    });

    it('should store only the hash, reset the password once and revoke every session', async () => {
      const user = await createUser('reset', 'OldPass123');
      const session = await login('reset', 'OldPass123').expect(200);
      const accessToken = session.body.data.accessToken;

      await http()
        .post('/api/v1/auth/forgot-password')
        .send({ email: `reset${DOMAIN}` })
        .expect(202);
      const token = tokenFrom(await nextMail(`reset${DOMAIN}`));

      const stored = await prisma.accountToken.findMany({
        where: { userId: user.id },
      });
      expect(stored).toHaveLength(1);
      expect(stored[0].tokenHash).toBe(hashOpaqueToken(token));
      expect(stored[0].type).toBe('PASSWORD_RESET');
      const ttl = stored[0].expiresAt.getTime() - stored[0].createdAt.getTime();
      expect(Math.abs(ttl - 30 * 60 * 1000)).toBeLessThan(5000);

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'NewPass123' })
        .expect(204);

      await http()
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
      expect(
        await prisma.session.count({
          where: { userId: user.id, revokedAt: null },
        }),
      ).toBe(0);
      await login('reset', 'OldPass123').expect(401);
      await login('reset', 'NewPass123').expect(200);

      const second = await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'OtherPass123' })
        .expect(400);
      expect(second.body.error.message).toBe('Invalid or expired token');
    });

    it('should verify the e-mail and activate a pending user on reset', async () => {
      const user = await createUser('pending-reset', 'OldPass123', {
        status: 'PENDING',
      });
      await http()
        .post('/api/v1/auth/forgot-password')
        .send({ email: `pending-reset${DOMAIN}` })
        .expect(202);
      const token = tokenFrom(await nextMail(`pending-reset${DOMAIN}`));

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'NewPass123' })
        .expect(204);

      const updated = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(updated.status).toBe('ACTIVE');
      expect(updated.emailVerifiedAt).toBeInstanceOf(Date);
    });

    it('should keep only the last reset link valid', async () => {
      await createUser('twice', 'OldPass123');
      const email = `twice${DOMAIN}`;
      await http().post('/api/v1/auth/forgot-password').send({ email });
      const first = tokenFrom(await nextMail(email));
      await http().post('/api/v1/auth/forgot-password').send({ email });
      const second = tokenFrom(await nextMail(email, 1));

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token: first, password: 'NewPass123' })
        .expect(400);
      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token: second, password: 'NewPass123' })
        .expect(204);
    });

    it('should refuse a password the policy rejects and keep the token for another try', async () => {
      const user = await createUser('policy-reset', 'OldPass123');
      const email = `policy-reset${DOMAIN}`;
      await http().post('/api/v1/auth/forgot-password').send({ email });
      const token = tokenFrom(await nextMail(email));

      for (const [password, message] of [
        [email, 'Password must not match your email or name'],
        ['policy-reset', 'Password must not match your email or name'],
        ['short', 'Password must be at least 8 characters'],
        ['', 'Password must be at least 8 characters'],
      ]) {
        const res = await http()
          .post('/api/v1/auth/reset-password')
          .send({ token, password })
          .expect(400);
        expect(res.body.error.message).toBe(message);
      }
      expect(
        await prisma.accountToken.count({
          where: { userId: user.id, usedAt: null },
        }),
      ).toBe(1);
      await login('policy-reset', 'OldPass123').expect(200);

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'NewPass123' })
        .expect(204);
      await login('policy-reset', 'NewPass123').expect(200);
    });

    it('should clear the account lockout only when the reset succeeds', async () => {
      const user = await createUser('locked-reset', 'OldPass123');
      const email = `locked-reset${DOMAIN}`;
      const lockoutOf = () =>
        prisma.user.findUniqueOrThrow({
          where: { id: user.id },
          select: {
            failedLoginCount: true,
            firstFailedAt: true,
            lockedUntil: true,
          },
        });
      for (let i = 0; i < 5; i++) {
        await login('locked-reset', 'WrongPass123').expect(401);
      }
      await login('locked-reset', 'OldPass123').expect(401);
      const locked = await lockoutOf();
      expect(locked.lockedUntil?.getTime()).toBeGreaterThan(Date.now());

      await http().post('/api/v1/auth/forgot-password').send({ email });
      const token = tokenFrom(await nextMail(email));
      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'short' })
        .expect(400);
      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token: 'a'.repeat(64), password: 'NewPass123' })
        .expect(400);
      expect(await lockoutOf()).toEqual(locked);

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'NewPass123' })
        .expect(204);
      expect(await lockoutOf()).toEqual({
        failedLoginCount: 0,
        firstFailedAt: null,
        lockedUntil: null,
      });
      await login('locked-reset', 'NewPass123').expect(200);
    });

    it('should refuse an expired token and a verification token', async () => {
      const user = await createUser('expired', 'OldPass123');
      const expired = 'e'.repeat(64);
      const verification = 'f'.repeat(64);
      await prisma.accountToken.createMany({
        data: [
          {
            userId: user.id,
            type: 'PASSWORD_RESET',
            tokenHash: hashOpaqueToken(expired),
            expiresAt: new Date(Date.now() - 1000),
          },
          {
            userId: user.id,
            type: 'EMAIL_VERIFICATION',
            tokenHash: hashOpaqueToken(verification),
            expiresAt: new Date(Date.now() + 60000),
          },
        ],
      });

      for (const token of [expired, verification, 'a'.repeat(64)]) {
        await http()
          .post('/api/v1/auth/reset-password')
          .send({ token, password: 'NewPass123' })
          .expect(400);
      }
      await login('expired', 'OldPass123').expect(200);
    });

    it('should let only one of two concurrent resets with the same token through', async () => {
      await createUser('race', 'OldPass123');
      const email = `race${DOMAIN}`;
      await http().post('/api/v1/auth/forgot-password').send({ email });
      const token = tokenFrom(await nextMail(email));

      const statuses = (
        await Promise.all(
          ['RacePass111', 'RacePass222'].map((password) =>
            http()
              .post('/api/v1/auth/reset-password')
              .send({ token, password }),
          ),
        )
      )
        .map((res) => res.status)
        .sort();
      expect(statuses).toEqual([204, 400]);
    });

    it('should leave a single valid token after two concurrent requests', async () => {
      const user = await createUser('concurrent', 'OldPass123');
      const email = `concurrent${DOMAIN}`;
      await Promise.all([
        http().post('/api/v1/auth/forgot-password').send({ email }).expect(202),
        http().post('/api/v1/auth/forgot-password').send({ email }).expect(202),
      ]);
      await nextMail(email, 1);

      expect(
        await prisma.accountToken.count({
          where: { userId: user.id, type: 'PASSWORD_RESET', usedAt: null },
        }),
      ).toBe(1);
    });

    it('should refuse the token of a user deleted after the e-mail', async () => {
      const user = await createUser('deleted', 'OldPass123');
      const email = `deleted${DOMAIN}`;
      await http().post('/api/v1/auth/forgot-password').send({ email });
      const token = tokenFrom(await nextMail(email));
      await http()
        .delete(`/api/v1/users/${user.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);

      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token, password: 'NewPass123' })
        .expect(400);
    });
  });

  describe('e-mail verification', () => {
    it('should e-mail a verification link on user creation and verify and activate on use', async () => {
      const email = `created${DOMAIN}`;
      const created = await http()
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Created', email, password: 'Created123' })
        .expect(201);
      const message = await nextMail(email);
      expect(message.subject).toBe('Verify your e-mail');
      const token = tokenFrom(message);

      const stored = await prisma.accountToken.findFirstOrThrow({
        where: { userId: created.body.data.id },
      });
      const ttl = stored.expiresAt.getTime() - stored.createdAt.getTime();
      expect(Math.abs(ttl - 12 * 60 * 60 * 1000)).toBeLessThan(5000);

      await http()
        .post('/api/v1/auth/verify-email')
        .send({ token })
        .expect(204);

      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.emailVerifiedAt).toBeInstanceOf(Date);
      expect(user.status).toBe('ACTIVE');
      await http()
        .post('/api/v1/auth/verify-email')
        .send({ token })
        .expect(400);
    });

    it('should not activate an inactive user', async () => {
      const user = await createUser('inactive', 'Inactive123', {
        status: 'INACTIVE',
      });
      const email = `inactive${DOMAIN}`;
      await http()
        .post('/api/v1/auth/verify-email/resend')
        .send({ email })
        .expect(202);
      const token = tokenFrom(await nextMail(email));
      await http()
        .post('/api/v1/auth/verify-email')
        .send({ token })
        .expect(204);

      const updated = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(updated.status).toBe('INACTIVE');
      expect(updated.emailVerifiedAt).toBeInstanceOf(Date);
    });

    it('should resend only to an unverified user, answering the same in every case', async () => {
      await createUser('unverified', 'Unverified123');
      const verified = await createUser('verified', 'Verified123');
      await prisma.user.update({
        where: { id: verified.id },
        data: { emailVerifiedAt: new Date() },
      });

      const bodies = [];
      for (const local of ['unverified', 'verified', 'ghost']) {
        const res = await http()
          .post('/api/v1/auth/verify-email/resend')
          .send({ email: `${local}${DOMAIN}` })
          .expect(202);
        bodies.push(res.body.data);
      }

      expect(bodies).toEqual([ACCEPTED, ACCEPTED, ACCEPTED]);
      await nextMail(`unverified${DOMAIN}`);
      expect(mailTo(`verified${DOMAIN}`)).toHaveLength(0);
      expect(mailTo(`ghost${DOMAIN}`)).toHaveLength(0);
    });

    it('should void the reset and verification links sent to the old e-mail when it changes', async () => {
      const oldEmail = `moving${DOMAIN}`;
      const created = await http()
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Moving', email: oldEmail, password: 'Moving123' })
        .expect(201);
      const verificationToken = tokenFrom(await nextMail(oldEmail));
      await http()
        .post('/api/v1/auth/forgot-password')
        .send({ email: oldEmail })
        .expect(202);
      const resetToken = tokenFrom(await nextMail(oldEmail, 1));

      await http()
        .patch(`/api/v1/users/${created.body.data.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: `moved${DOMAIN}`, status: 'ACTIVE' })
        .expect(200);

      await http()
        .post('/api/v1/auth/verify-email')
        .send({ token: verificationToken })
        .expect(400);
      await http()
        .post('/api/v1/auth/reset-password')
        .send({ token: resetToken, password: 'Hijack123' })
        .expect(400);
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: created.body.data.id },
      });
      expect(user.emailVerifiedAt).toBeNull();
      await login('moved', 'Moving123').expect(200);
    });

    it('should answer POST /users without waiting for the e-mail', async () => {
      const email = `slow-mail${DOMAIN}`;
      let release = (): void => undefined;
      mailSpy.mockImplementationOnce(
        () => new Promise<void>((resolve) => (release = resolve)),
      );

      await http()
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Slow', email, password: 'SlowMail123' })
        .expect(201);

      // Before the fix the response waited for this send, which never ends
      await nextMail(email);
      release();
    });

    it('should clear emailVerifiedAt when the e-mail changes', async () => {
      const user = await createUser('change', 'Change123');
      await prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });

      await http()
        .patch(`/api/v1/users/${user.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: `changed${DOMAIN}` })
        .expect(200);

      const updated = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(updated.emailVerifiedAt).toBeNull();
    });
  });

  describe('AUTH_REQUIRE_VERIFIED_EMAIL', () => {
    let configSpy: MockInstance;

    afterEach(() => {
      configSpy?.mockRestore();
    });

    it('should refuse an unverified login only while the flag is on', async () => {
      await createUser('flag', 'Flag12345');
      await login('flag', 'Flag12345').expect(200);

      const config = app.get(ConfigService);
      const get = config.get.bind(config) as (key: string) => unknown;
      configSpy = vi
        .spyOn(config, 'get')
        .mockImplementation((key: string) =>
          key === 'AUTH_REQUIRE_VERIFIED_EMAIL' ? true : get(key),
        );

      const refused = await login('flag', 'Flag12345').expect(403);
      expect(refused.body.error.message).toBe('Email not verified');

      await prisma.user.update({
        where: { email: `flag${DOMAIN}` },
        data: { emailVerifiedAt: new Date() },
      });
      await login('flag', 'Flag12345').expect(200);
    });
  });
});
