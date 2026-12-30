/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import type { MockInstance } from 'vitest';
import request from 'supertest';
import * as argon2 from 'argon2';
import { type INestApplication } from '@nestjs/common';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';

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
      .send({ password: 'NewPass123' })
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
    await login('victim@revocation.test', 'NewPass123');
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
});
