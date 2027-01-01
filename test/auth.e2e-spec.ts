/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import type { MockInstance } from 'vitest';
import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { hashPassword } from './utils/hash-password';
import { ConfigService } from '@nestjs/config';
import { type INestApplication } from '@nestjs/common';
import { CustomThrottlerGuard } from '@/core/guards/custom-throttler.guard';
import { waitFor } from './utils/wait-for';

// AUTH_REFRESH_TOKEN_IN_BODY is off here (the default): the refresh token
// travels only in the HttpOnly cookie scoped to /api/v1/auth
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
const refreshCookie = (token: string) => [`refreshToken=${token}`];

describe('AuthController (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  let throttleSpy: MockInstance;

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get<PrismaService>(PrismaService);
    throttleSpy = vi
      .spyOn(CustomThrottlerGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
  });

  afterAll(async () => {
    throttleSpy.mockRestore();
    await helper.teardown();
  });

  beforeEach(async () => {
    await prisma.loginAudit.deleteMany({
      where: { userAgent: 'AuthE2EAgent/1.0' },
    });
    // Clean up users before each test
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            'active@example.com',
            'wrongpass@example.com',
            'notfound@example.com',
            'inactive@example.com',
            'blacklist-test@example.com',
            'refresh-test@example.com',
            'refresh-concurrent@example.com',
            'refresh-after-logout@example.com',
            'logout-test@example.com',
            'logout-concurrent@example.com',
            'multidevice@example.com',
            'multidevice-other@example.com',
            'lru-limit@example.com',
            'logout-all@example.com',
            'session-wide-revoke@example.com',
            'legacy@localhost',
          ],
        },
      },
    });
  });

  describe('/api/v1/auth/login (POST)', () => {
    it('should return 200, both tokens, cookies, and persist refresh token & login audit', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      // Create an active user
      const createdUser = await prisma.user.create({
        data: {
          email: 'active@example.com',
          name: 'Active User',
          password: hashedPassword,
          status: 'ACTIVE',
        },
      });

      const response = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'active@example.com',
          password: password,
        })
        .expect(200);

      expect(response.body.data).toHaveProperty('accessToken');
      expect(typeof response.body.data.accessToken).toBe('string');
      // AUTH_REFRESH_TOKEN_IN_BODY is off by default: cookie only
      expect(response.body.data).not.toHaveProperty('refreshToken');
      expect(refreshTokenFrom(response)).toMatch(/^[a-f0-9]{64}$/);

      expect(response.headers['set-cookie']).toBeDefined();
      expect(response.headers['set-cookie'][0]).toMatch(/accessToken=/);
      expect(response.headers['set-cookie'][1]).toMatch(/refreshToken=/);

      const storedRefreshToken = await prisma.refreshToken.findUnique({
        where: {
          token: hashOpaqueToken(refreshTokenFrom(response)),
        },
      });
      expect(storedRefreshToken).not.toBeNull();
      expect(storedRefreshToken?.userId).toBe(createdUser.id);
      expect(storedRefreshToken?.isRevoked).toBe(false);

      // The audit row is written by an async @OnEvent listener
      const auditRecord = await waitFor(() =>
        prisma.loginAudit.findFirst({
          where: {
            userId: createdUser.id,
            userAgent: 'AuthE2EAgent/1.0',
            status: 'SUCCESS',
          },
        }),
      );
      expect(auditRecord.jti).toBe(storedRefreshToken?.jti);
    });

    it('should return 401 for invalid password', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      await prisma.user.create({
        data: {
          email: 'wrongpass@example.com',
          name: 'Wrong Pass User',
          password: hashedPassword,
          status: 'ACTIVE',
        },
      });

      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({
          email: 'wrongpass@example.com',
          password: 'WrongPassword456!',
        })
        .expect(401);
    });

    it('should return 401 for non-existent user', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({
          email: 'notfound@example.com',
          password: 'SomePassword123!',
        })
        .expect(401);
    });

    it('should return 403 for inactive user', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      await prisma.user.create({
        data: {
          email: 'inactive@example.com',
          name: 'Inactive User',
          password: hashedPassword,
          status: 'INACTIVE', // Or PENDING
        },
      });

      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({
          email: 'inactive@example.com',
          password: password,
        })
        .expect(403);
    });

    it('should log in a user whose stored email is outside the z.email() format', async () => {
      const password = 'StrongPassword123!';
      await prisma.user.create({
        data: {
          email: 'legacy@localhost',
          name: 'Legacy Email User',
          password: await hashPassword(password),
          status: 'ACTIVE',
        },
      });

      const response = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({ email: '  legacy@localhost ', password })
        .expect(200);

      expect(response.body.data.accessToken).toEqual(expect.any(String));
    });

    it('should return the same 401 for a malformed email as for a wrong password', async () => {
      const response = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({
          email: 'not-an-email',
          password: 'SomePassword123!',
        })
        .expect(401);

      expect(response.body.error.message).toBe('Incorrect email or password');
    });

    it('should return 400 for a blank email', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({ email: '   ', password: 'SomePassword123!' })
        .expect(400);
    });
  });

  describe('JWT Blacklist enforcement on protected routes', () => {
    it('should allow access before revocation and return 401 once the JWT jti is blacklisted', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      await prisma.user.create({
        data: {
          email: 'blacklist-test@example.com',
          name: 'Blacklist Test User',
          password: hashedPassword,
          status: 'ACTIVE',
          roles: {
            connectOrCreate: {
              where: { name: 'ADMIN' },
              create: { name: 'ADMIN' },
            },
          },
        },
      });

      const loginResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'blacklist-test@example.com',
          password,
        })
        .expect(200);

      const accessToken = loginResponse.body.data.accessToken as string;
      const refreshToken = refreshTokenFrom(loginResponse);

      const storedRefreshToken = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(refreshToken) },
      });
      expect(storedRefreshToken).not.toBeNull();

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      await prisma.blacklistedToken.create({
        data: {
          jti: storedRefreshToken!.jti,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);

      await prisma.blacklistedToken.deleteMany({
        where: { jti: storedRefreshToken!.jti },
      });
    });
  });

  describe('/api/v1/auth/refresh (POST)', () => {
    it('should rotate refresh token, tolerate reuse inside the reuse interval, and revoke the family outside it', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      await prisma.user.create({
        data: {
          email: 'refresh-test@example.com',
          name: 'Refresh Test User',
          password: hashedPassword,
          status: 'ACTIVE',
          roles: {
            connectOrCreate: {
              where: { name: 'ADMIN' },
              create: { name: 'ADMIN' },
            },
          },
        },
      });

      const loginResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'refresh-test@example.com',
          password,
        })
        .expect(200);

      const initialRefreshToken = refreshTokenFrom(loginResponse);

      const refreshResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(initialRefreshToken))
        .expect(200);

      const newAccessToken = refreshResponse.body.data.accessToken as string;
      const newRefreshToken = refreshTokenFrom(refreshResponse);

      expect(typeof newAccessToken).toBe('string');
      expect(newRefreshToken).toMatch(/^[a-f0-9]{64}$/);
      expect(newRefreshToken).not.toBe(initialRefreshToken);
      expect(refreshResponse.headers['set-cookie']).toBeDefined();
      expect(refreshResponse.headers['set-cookie'][0]).toMatch(/accessToken=/);
      expect(refreshResponse.headers['set-cookie'][1]).toMatch(/refreshToken=/);

      // New accessToken preserves ADMIN role claims on protected routes
      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${newAccessToken}`)
        .expect(200);

      const oldStored = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(initialRefreshToken) },
      });
      const newStored = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(newRefreshToken) },
      });
      expect(oldStored?.isRevoked).toBe(true);
      expect(newStored?.isRevoked).toBe(false);

      // Inside the reuse interval (parallel tabs): a new pair, nothing revoked
      const toleratedResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(initialRefreshToken))
        .expect(200);
      expect(refreshTokenFrom(toleratedResponse)).not.toBe(newRefreshToken);
      const newStoredAfterTolerance = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(newRefreshToken) },
      });
      expect(newStoredAfterTolerance?.isRevoked).toBe(false);

      // Outside the window (rotation moved back past the interval): reuse
      // detection returns 401 and revokes all user tokens
      await prisma.refreshToken.update({
        where: { token: hashOpaqueToken(initialRefreshToken) },
        data: { rotatedAt: new Date(Date.now() - 60_000) },
      });
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(initialRefreshToken))
        .expect(401);

      const newStoredAfterReuse = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(newRefreshToken) },
      });
      expect(newStoredAfterReuse?.isRevoked).toBe(true);
    });

    it('should keep both tabs logged in when they refresh the same token concurrently', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      const user = await prisma.user.create({
        data: {
          email: 'refresh-concurrent@example.com',
          name: 'Concurrent Refresh User',
          password: hashedPassword,
          status: 'ACTIVE',
        },
      });

      const loginResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'refresh-concurrent@example.com',
          password,
        })
        .expect(200);

      const initialRefreshToken = refreshTokenFrom(loginResponse);

      const [first, second] = await Promise.all([
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/refresh')
          .set('Cookie', refreshCookie(initialRefreshToken)),
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/refresh')
          .set('Cookie', refreshCookie(initialRefreshToken)),
      ]);

      // Reuse interval: the loser gets a new pair in the same session
      expect([first.status, second.status]).toEqual([200, 200]);

      const activeTokens = await prisma.refreshToken.findMany({
        where: { userId: user.id, isRevoked: false },
      });
      expect(activeTokens).toHaveLength(2);
      expect(new Set(activeTokens.map((t) => t.sessionId)).size).toBe(1);

      // Neither tab was logged out: both new refresh tokens still work
      for (const response of [first, second]) {
        await request(app.getHttpServer() as never)
          .post('/api/v1/auth/refresh')
          .set('Cookie', refreshCookie(refreshTokenFrom(response)))
          .expect(200);
      }
      // The tolerance was spent: a third presentation of the old token is
      // reuse and revokes the whole family
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(initialRefreshToken))
        .expect(401);
      const stillActive = await prisma.refreshToken.count({
        where: { userId: user.id, isRevoked: false },
      });
      expect(stillActive).toBe(0);
    });

    it('should return 401 for a rotated token reused inside the window after logout', async () => {
      const password = 'StrongPassword123!';
      await prisma.user.create({
        data: {
          email: 'refresh-after-logout@example.com',
          name: 'Refresh After Logout User',
          password: await hashPassword(password),
          status: 'ACTIVE',
        },
      });

      const loginResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({ email: 'refresh-after-logout@example.com', password })
        .expect(200);
      const initialRefreshToken = refreshTokenFrom(loginResponse);

      const refreshResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(initialRefreshToken))
        .expect(200);

      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout')
        .set(
          'Authorization',
          `Bearer ${refreshResponse.body.data.accessToken as string}`,
        )
        .set('Cookie', refreshCookie(refreshTokenFrom(refreshResponse)))
        .expect(204);

      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(initialRefreshToken))
        .expect(401);
    });

    it('should return 401 when refresh token is missing', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .send({})
        .expect(401);
    });
  });

  describe('/api/v1/auth/logout (POST)', () => {
    it('should return 401 when unauthenticated', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout')
        .send({})
        .expect(401);
    });

    it('should blacklist JWT, revoke refresh token, clear cookies, and reject subsequent requests', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      await prisma.user.create({
        data: {
          email: 'logout-test@example.com',
          name: 'Logout Test User',
          password: hashedPassword,
          status: 'ACTIVE',
          roles: {
            connectOrCreate: {
              where: { name: 'ADMIN' },
              create: { name: 'ADMIN' },
            },
          },
        },
      });

      const loginResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'logout-test@example.com',
          password,
        })
        .expect(200);

      const accessToken = loginResponse.body.data.accessToken as string;
      const refreshToken = refreshTokenFrom(loginResponse);

      const storedBefore = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(refreshToken) },
      });
      expect(storedBefore).not.toBeNull();

      const logoutResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Cookie', refreshCookie(refreshToken))
        .expect(204);

      expect(logoutResponse.headers['set-cookie']).toBeDefined();
      expect(logoutResponse.headers['set-cookie'][0]).toMatch(/accessToken=;/);
      expect(logoutResponse.headers['set-cookie'][1]).toMatch(/refreshToken=;/);

      const storedAfter = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(refreshToken) },
      });
      expect(storedAfter?.isRevoked).toBe(true);

      const blacklisted = await prisma.blacklistedToken.findUnique({
        where: { jti: storedBefore!.jti },
      });
      expect(blacklisted).not.toBeNull();

      // Blacklisted access token is rejected on protected routes
      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);

      // Revoked refresh token is rejected on /auth/refresh
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(refreshToken))
        .expect(401);

      await prisma.blacklistedToken.deleteMany({
        where: { jti: storedBefore!.jti },
      });
    });

    it('should handle concurrent logouts with the same token idempotently without 500', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);

      await prisma.user.create({
        data: {
          email: 'logout-concurrent@example.com',
          name: 'Concurrent Logout User',
          password: hashedPassword,
          status: 'ACTIVE',
        },
      });

      const loginResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'logout-concurrent@example.com',
          password,
        })
        .expect(200);

      const accessToken = loginResponse.body.data.accessToken as string;
      const refreshToken = refreshTokenFrom(loginResponse);

      const storedBefore = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(refreshToken) },
      });
      expect(storedBefore).not.toBeNull();

      const [first, second] = await Promise.all([
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/logout')
          .set('Authorization', `Bearer ${accessToken}`)
          .set('Cookie', refreshCookie(refreshToken)),
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/logout')
          .set('Authorization', `Bearer ${accessToken}`)
          .set('Cookie', refreshCookie(refreshToken)),
      ]);

      expect(first.status).not.toBe(500);
      expect(second.status).not.toBe(500);
      expect([first.status, second.status]).toContain(204);

      const blacklistedCount = await prisma.blacklistedToken.count({
        where: { jti: storedBefore!.jti },
      });
      expect(blacklistedCount).toBe(1);

      await prisma.blacklistedToken.deleteMany({
        where: { jti: storedBefore!.jti },
      });
    });
  });

  describe('Multi-device sessions & management (E2E)', () => {
    const createActiveAdmin = async (email: string) => {
      const password = 'StrongPassword123!';
      const hashedPassword = await hashPassword(password);
      const user = await prisma.user.create({
        data: {
          email,
          name: 'Multi Device User',
          password: hashedPassword,
          status: 'ACTIVE',
          roles: {
            connectOrCreate: {
              where: { name: 'ADMIN' },
              create: { name: 'ADMIN' },
            },
          },
        },
      });
      return { user, password };
    };

    it('should list active sessions, support logout without refreshToken or accessToken, and isolate devices', async () => {
      const { password } = await createActiveAdmin('multidevice@example.com');

      const devA = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'multidevice@example.com',
          password,
          deviceName: 'Device A',
        })
        .expect(200);

      const devB = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .set('x-device-name', 'Device B')
        .send({ email: 'multidevice@example.com', password })
        .expect(200);

      const listRes = await request(app.getHttpServer() as never)
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(200);

      const sessions = listRes.body.data as Array<{
        id: string;
        deviceName: string | null;
        isCurrent: boolean;
      }>;
      expect(sessions).toHaveLength(2);
      expect(sessions.find((s) => s.deviceName === 'Device A')?.isCurrent).toBe(
        true,
      );
      expect(sessions.find((s) => s.deviceName === 'Device B')?.isCurrent).toBe(
        false,
      );

      // Logout Device A using only Bearer JWT (no refreshToken)
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .send({})
        .expect(204);

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(401);

      // Device B remains active while Device A's JWT is revoked
      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${devB.body.data.accessToken as string}`)
        .expect(200);

      // Replaying Device A's refresh token after its logout returns 401. The
      // session is already revoked, so no reuse cascade (AUTH-MD-03 1a)
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(refreshTokenFrom(devA)))
        .expect(401);

      // Device B keeps working: an old token cannot log the user out elsewhere
      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${devB.body.data.accessToken as string}`)
        .expect(200);

      // Logout Device C using only refreshToken (no accessToken)
      const devC = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .set('User-Agent', 'AuthE2EAgent/1.0')
        .send({
          email: 'multidevice@example.com',
          password,
          deviceName: 'Device C',
        })
        .expect(200);

      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout')
        .set('Cookie', refreshCookie(refreshTokenFrom(devC)))
        .expect(204);

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${devC.body.data.accessToken as string}`)
        .expect(401);

      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(refreshTokenFrom(devC)))
        .expect(401);
    });

    it('should remotely revoke a specific session and reject cross-user or missing session with 404 and a non-UUID id with 400', async () => {
      const { password } = await createActiveAdmin('multidevice@example.com');
      const other = await createActiveAdmin('multidevice-other@example.com');

      const devA = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({ email: 'multidevice@example.com', password, deviceName: 'A' })
        .expect(200);
      const devB = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({ email: 'multidevice@example.com', password, deviceName: 'B' })
        .expect(200);
      const otherDev = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({
          email: 'multidevice-other@example.com',
          password: other.password,
          deviceName: 'Other',
        })
        .expect(200);

      const sessionsRes = await request(app.getHttpServer() as never)
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(200);
      const sessionB = (
        sessionsRes.body.data as Array<{ id: string; deviceName: string }>
      ).find((s) => s.deviceName === 'B')!;

      const otherSessionsRes = await request(app.getHttpServer() as never)
        .get('/api/v1/auth/sessions')
        .set(
          'Authorization',
          `Bearer ${otherDev.body.data.accessToken as string}`,
        )
        .expect(200);
      const otherSessionId = (
        otherSessionsRes.body.data as Array<{ id: string }>
      )[0].id;

      // Cross-user and missing return 404
      await request(app.getHttpServer() as never)
        .delete(`/api/v1/auth/sessions/${otherSessionId}`)
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(404);
      await request(app.getHttpServer() as never)
        .delete('/api/v1/auth/sessions/b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(404);

      // Debt 124: a session id that is not a UUID is rejected before the database
      const invalid = await request(app.getHttpServer() as never)
        .delete('/api/v1/auth/sessions/not-a-uuid')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(400);
      expect(invalid.body.error.code).toBe('APP-002');

      // Owner revokes Device B
      await request(app.getHttpServer() as never)
        .delete(`/api/v1/auth/sessions/${sessionB.id}`)
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(204);

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${devB.body.data.accessToken as string}`)
        .expect(401);
      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${devA.body.data.accessToken as string}`)
        .expect(200);
    });

    it('should evict the oldest active session when AUTH_MAX_ACTIVE_SESSIONS is exceeded', async () => {
      const { password } = await createActiveAdmin('lru-limit@example.com');
      const configService = app.get(ConfigService);
      const originalGet = configService.get.bind(configService);
      const spy = vi
        .spyOn(configService, 'get')
        .mockImplementation((key: string) => {
          if (key === 'AUTH_MAX_ACTIVE_SESSIONS') return 2;
          return originalGet<unknown>(key);
        });

      try {
        const d1 = await request(app.getHttpServer() as never)
          .post('/api/v1/auth/login')
          .send({ email: 'lru-limit@example.com', password, deviceName: 'D1' })
          .expect(200);
        const d2 = await request(app.getHttpServer() as never)
          .post('/api/v1/auth/login')
          .send({ email: 'lru-limit@example.com', password, deviceName: 'D2' })
          .expect(200);
        const d3 = await request(app.getHttpServer() as never)
          .post('/api/v1/auth/login')
          .send({ email: 'lru-limit@example.com', password, deviceName: 'D3' })
          .expect(200);

        const sessionsRes = await request(app.getHttpServer() as never)
          .get('/api/v1/auth/sessions')
          .set('Authorization', `Bearer ${d3.body.data.accessToken as string}`)
          .expect(200);
        const names = (
          sessionsRes.body.data as Array<{ deviceName: string }>
        ).map((s) => s.deviceName);
        expect(names).toHaveLength(2);
        expect(names).toContain('D2');
        expect(names).toContain('D3');

        await request(app.getHttpServer() as never)
          .get('/api/v1/users')
          .set('Authorization', `Bearer ${d1.body.data.accessToken as string}`)
          .expect(401);
        await request(app.getHttpServer() as never)
          .get('/api/v1/users')
          .set('Authorization', `Bearer ${d2.body.data.accessToken as string}`)
          .expect(200);
        await request(app.getHttpServer() as never)
          .post('/api/v1/auth/refresh')
          .set('Cookie', refreshCookie(refreshTokenFrom(d1)))
          .expect(401);
      } finally {
        spy.mockRestore();
      }
    });

    it('should support logout-all with exceptCurrent true and false', async () => {
      const { password } = await createActiveAdmin('logout-all@example.com');

      const d1 = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({ email: 'logout-all@example.com', password, deviceName: 'D1' })
        .expect(200);
      const d2 = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({ email: 'logout-all@example.com', password, deviceName: 'D2' })
        .expect(200);

      // exceptCurrent: true keeps D1 active and revokes D2
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${d1.body.data.accessToken as string}`)
        .send({ exceptCurrent: true })
        .expect(204);

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${d2.body.data.accessToken as string}`)
        .expect(401);
      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${d1.body.data.accessToken as string}`)
        .expect(200);

      // exceptCurrent: false revokes D1 as well
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${d1.body.data.accessToken as string}`)
        .send({ exceptCurrent: false })
        .expect(204);

      await request(app.getHttpServer() as never)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${d1.body.data.accessToken as string}`)
        .expect(401);
    });

    it('should revoke access tokens from earlier refreshes on logout, revoke-session and logout-all', async () => {
      const email = 'session-wide-revoke@example.com';
      const { password } = await createActiveAdmin(email);
      const server = app.getHttpServer() as never;

      // Login plus two refreshes: the session keeps three valid access tokens
      const openSession = async (deviceName: string) => {
        const login = await request(server)
          .post('/api/v1/auth/login')
          .send({ email, password, deviceName })
          .expect(200);
        const accessTokens = [login.body.data.accessToken as string];
        let refreshToken = refreshTokenFrom(login);
        for (let i = 0; i < 2; i++) {
          const res = await request(server)
            .post('/api/v1/auth/refresh')
            .set('Cookie', refreshCookie(refreshToken))
            .expect(200);
          accessTokens.push(res.body.data.accessToken as string);
          refreshToken = refreshTokenFrom(res);
        }
        const sid = (
          JSON.parse(
            Buffer.from(accessTokens[0].split('.')[1], 'base64url').toString(),
          ) as { sid: string }
        ).sid;
        return { accessTokens, refreshToken, sid };
      };
      const expectStatus = (accessToken: string, status: number) =>
        request(server)
          .get('/api/v1/users')
          .set('Authorization', `Bearer ${accessToken}`)
          .expect(status);

      // Logout with the newest pair: the oldest access token is rejected too
      const loggedOut = await openSession('Logout');
      await expectStatus(loggedOut.accessTokens[0], 200);
      await request(server)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${loggedOut.accessTokens[2]}`)
        .set('Cookie', refreshCookie(loggedOut.refreshToken))
        .expect(204);
      await expectStatus(loggedOut.accessTokens[0], 401);

      // Remote revoke-session
      const current = await openSession('Current');
      const revoked = await openSession('Revoked');
      await request(server)
        .delete(`/api/v1/auth/sessions/${revoked.sid}`)
        .set('Authorization', `Bearer ${current.accessTokens[2]}`)
        .expect(204);
      await expectStatus(revoked.accessTokens[0], 401);

      // logout-all with exceptCurrent keeps every token of the current session
      const other = await openSession('Other');
      await request(server)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${current.accessTokens[2]}`)
        .send({ exceptCurrent: true })
        .expect(204);
      await expectStatus(other.accessTokens[0], 401);
      await expectStatus(current.accessTokens[0], 200);

      // logout-all without exceptCurrent takes the current session down too
      await request(server)
        .post('/api/v1/auth/logout-all')
        .set('Authorization', `Bearer ${current.accessTokens[2]}`)
        .send({ exceptCurrent: false })
        .expect(204);
      await expectStatus(current.accessTokens[0], 401);
    });
  });
});
