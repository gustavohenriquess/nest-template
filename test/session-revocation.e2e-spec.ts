/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import type { MockInstance } from 'vitest';
import request from 'supertest';
import * as argon2 from 'argon2';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { Argon2PasswordHasher } from '@/users/infrastructure/crypto/argon2-password-hasher';

const refreshTokenFrom = (res: { headers: Record<string, unknown> }) => {
  const cookies = (res.headers['set-cookie'] ?? []) as string[];
  const cookie = cookies.find(
    (c) => c.startsWith('refreshToken=') && c.includes('Path=/api/v1/auth'),
  );
  if (!cookie) throw new Error('No refreshToken cookie in the response');
  return decodeURIComponent(
    cookie.slice('refreshToken='.length, cookie.indexOf(';')),
  );
};

// Debt 109: changing the password or deactivating a user ends the sessions
// the user already had, so a stolen token stops working
describe('Session revocation on credential change (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let throttleSpy: MockInstance;
  let adminRoleId: string;
  let adminToken: string;

  const http = () => request(app.getHttpServer() as never);
  const login = (email: string, password: string) =>
    http().post('/api/v1/auth/login').send({ email, password }).expect(200);
  const createUser = async (email: string, password: string, admin = false) =>
    prisma.user.create({
      data: {
        name: email,
        email,
        password: await argon2.hash(password),
        status: 'ACTIVE',
        ...(admin && { roles: { connect: [{ id: adminRoleId }] } }),
      },
    });

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get(PrismaService);
    throttleSpy = vi
      .spyOn(CustomThrottlerGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@revocation.test' } },
    });
    adminRoleId = (
      await prisma.role.upsert({
        where: { name: 'ADMIN' },
        update: {},
        create: { name: 'ADMIN' },
      })
    ).id;
    await createUser('admin@revocation.test', 'Admin123!', true);
    adminToken = (await login('admin@revocation.test', 'Admin123!')).body.data
      .accessToken;
  });

  afterAll(async () => {
    throttleSpy.mockRestore();
    await prisma.user.deleteMany({
      where: { email: { endsWith: '@revocation.test' } },
    });
    await helper.teardown();
  });

  it('should revoke the refresh and access tokens after a password change', async () => {
    const victim = await createUser('victim@revocation.test', 'OldPass123');
    const victimLogin = await login('victim@revocation.test', 'OldPass123');
    const refreshToken = refreshTokenFrom(victimLogin);
    const accessToken = victimLogin.body.data.accessToken;

    await http()
      .patch(`/api/v1/users/${victim.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'NewPassword-123456' })
      .expect(200);

    await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refreshToken=${refreshToken}`])
      .expect(401);
    await http()
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);
    expect(
      await prisma.session.count({
        where: { userId: victim.id, revokedAt: null },
      }),
    ).toBe(0);
    // The new password opens a fresh session
    await login('victim@revocation.test', 'NewPassword-123456');
  });

  // The old refresh token is the one an attacker would hold: replaying it
  // after the password change gets 401 and must not log the victim out of
  // the session opened with the new password
  it('should keep the session opened after a password change when an old refresh token is replayed', async () => {
    const victim = await createUser('replay@revocation.test', 'OldPass123');
    const firstLogin = await login('replay@revocation.test', 'OldPass123');
    const rotated = refreshTokenFrom(firstLogin);
    // A refresh before the change: the first token is now rotated, not just revoked
    const refreshed = await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refreshToken=${rotated}`])
      .expect(200);
    const current = refreshTokenFrom(refreshed);

    await http()
      .patch(`/api/v1/users/${victim.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'NewPassword-123456' })
      .expect(200);
    const newLogin = await login(
      'replay@revocation.test',
      'NewPassword-123456',
    );

    for (const oldToken of [current, rotated]) {
      await http()
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`refreshToken=${oldToken}`])
        .expect(401);
    }

    await http()
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${newLogin.body.data.accessToken}`)
      .expect(200);
    await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refreshToken=${refreshTokenFrom(newLogin)}`])
      .expect(200);
  });

  it('should cut a deactivated admin off with the JWT it already had', async () => {
    const admin2 = await createUser(
      'admin2@revocation.test',
      'Admin123!',
      true,
    );
    const admin2Token = (await login('admin2@revocation.test', 'Admin123!'))
      .body.data.accessToken;
    await http()
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${admin2Token}`)
      .expect(200);

    await http()
      .patch(`/api/v1/users/${admin2.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'INACTIVE' })
      .expect(200);

    await http()
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${admin2Token}`)
      .expect(401);
  });

  // Debt 138: every session is already revoked, so the response also clears
  // the cookies, as the logout does
  it('should clear the auth cookies when users change their own password', async () => {
    const self = await createUser('self@revocation.test', 'Self12345', true);
    const selfLogin = await login('self@revocation.test', 'Self12345');

    const res = await http()
      .patch(`/api/v1/users/${self.id}`)
      .set('Authorization', `Bearer ${selfLogin.body.data.accessToken}`)
      .send({ password: 'SelfPassword-67890' })
      .expect(200);

    const cleared = (
      (res.headers['set-cookie'] ?? []) as unknown as string[]
    ).filter((c) => c.includes('Expires=Thu, 01 Jan 1970'));
    expect(cleared).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^accessToken=;.*Path=\//),
        expect.stringMatching(/^refreshToken=;.*Path=\/api\/v1\/auth/),
        expect.stringMatching(/^refreshToken=;.*Path=\/;/),
      ]),
    );
  });

  it('should keep the cookies when an admin changes another user password', async () => {
    const other = await createUser('other@revocation.test', 'Other12345');

    const res = await http()
      .patch(`/api/v1/users/${other.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ password: 'OtherPassword-67890' })
      .expect(200);

    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('should keep the sessions when only the name changes', async () => {
    const user = await createUser('rename@revocation.test', 'Rename123');
    const accessToken = (await login('rename@revocation.test', 'Rename123'))
      .body.data.accessToken;

    await http()
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Renamed' })
      .expect(200);

    await http()
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
  });

  // Debt 135: a login that verified the old password before the PATCH used
  // to create its session after the revocation, so the old password kept a
  // live session
  describe('login racing a password change', () => {
    const changePassword = (id: string, password: string) =>
      http()
        .patch(`/api/v1/users/${id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ password })
        .expect(200);
    const activeSessions = (userId: string) =>
      prisma.session.count({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      });

    it('should refuse the session of a login that verified the old password before the change', async () => {
      const user = await createUser('race-gate@revocation.test', 'RaceOld123');
      // Holds the login between the password check and the session
      let verified!: () => void;
      const passwordVerified = new Promise<void>((r) => (verified = r));
      let release!: () => void;
      const changed = new Promise<void>((r) => (release = r));
      const verifySpy = vi
        .spyOn(Argon2PasswordHasher.prototype, 'verify')
        .mockImplementation(async (hash, password) => {
          // The test user always has a hash
          const valid = await argon2.verify(hash as string, password);
          if (password === 'RaceOld123') {
            verified();
            await changed;
          }
          return valid;
        });

      try {
        const pendingLogin = http()
          .post('/api/v1/auth/login')
          .send({ email: 'race-gate@revocation.test', password: 'RaceOld123' })
          .then((res) => res);
        await passwordVerified;
        await changePassword(user.id, 'RaceNewPassword-123');
        release();

        const res = await pendingLogin;
        expect(res.status).toBe(401);
        expect(await activeSessions(user.id)).toBe(0);
      } finally {
        verifySpy.mockRestore();
      }
    });

    it('should leave no session opened with the old password in a burst of races', async () => {
      for (let i = 0; i < 20; i++) {
        const email = `race${i}@revocation.test`;
        const user = await createUser(email, 'RaceOld123');
        await Promise.all([
          http()
            .post('/api/v1/auth/login')
            .send({ email, password: 'RaceOld123' })
            .then((res) => res),
          new Promise((r) => setTimeout(r, (i % 5) * 5)).then(() =>
            changePassword(user.id, 'RaceNewPassword-123'),
          ),
        ]);
        expect(await activeSessions(user.id)).toBe(0);
      }
    });
  });
});
