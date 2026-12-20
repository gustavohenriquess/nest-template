/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import * as argon2 from 'argon2';
import { INestApplication } from '@nestjs/common';

describe('AuthController (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get<PrismaService>(PrismaService);
  });

  afterAll(async () => {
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
            'logout-test@example.com',
            'logout-concurrent@example.com',
          ],
        },
      },
    });
  });

  describe('/api/v1/auth/login (POST)', () => {
    it('should return 200, both tokens, cookies, and persist refresh token & login audit', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await argon2.hash(password);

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
      expect(response.body.data).toHaveProperty('refreshToken');
      expect(response.body.data.refreshToken).toMatch(/^[a-f0-9]{64}$/);

      expect(response.headers['set-cookie']).toBeDefined();
      expect(response.headers['set-cookie'][0]).toMatch(/accessToken=/);
      expect(response.headers['set-cookie'][1]).toMatch(/refreshToken=/);

      const storedRefreshToken = await prisma.refreshToken.findUnique({
        where: {
          token: hashOpaqueToken(response.body.data.refreshToken as string),
        },
      });
      expect(storedRefreshToken).not.toBeNull();
      expect(storedRefreshToken?.userId).toBe(createdUser.id);
      expect(storedRefreshToken?.isRevoked).toBe(false);

      // Wait briefly for async @OnEvent listener to persist audit row
      await new Promise((resolve) => setTimeout(resolve, 100));
      const auditRecord = await prisma.loginAudit.findFirst({
        where: {
          userId: createdUser.id,
          userAgent: 'AuthE2EAgent/1.0',
          status: 'SUCCESS',
        },
      });
      expect(auditRecord).not.toBeNull();
      expect(auditRecord?.jti).toBe(storedRefreshToken?.jti);
    });

    it('should return 401 for invalid password', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await argon2.hash(password);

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
      const hashedPassword = await argon2.hash(password);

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

    it('should return 400 for invalid dto (bad email format)', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/login')
        .send({
          email: 'not-an-email',
          password: 'SomePassword123!',
        })
        .expect(400);
    });
  });

  describe('JWT Blacklist enforcement on protected routes', () => {
    it('should allow access before revocation and return 401 once the JWT jti is blacklisted', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await argon2.hash(password);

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
      const refreshToken = loginResponse.body.data.refreshToken as string;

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
    it('should rotate refresh token, set new cookies, and detect reuse of revoked token', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await argon2.hash(password);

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

      const initialRefreshToken = loginResponse.body.data
        .refreshToken as string;

      const refreshResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: initialRefreshToken })
        .expect(200);

      const newAccessToken = refreshResponse.body.data.accessToken as string;
      const newRefreshToken = refreshResponse.body.data.refreshToken as string;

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

      // Reuse detection: replaying the already-rotated token returns 401 and revokes all user tokens
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: initialRefreshToken })
        .expect(401);

      const newStoredAfterReuse = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(newRefreshToken) },
      });
      expect(newStoredAfterReuse?.isRevoked).toBe(true);
    });

    it('should allow only one success (200) and one 401 for concurrent refreshes with the same token', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await argon2.hash(password);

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

      const initialRefreshToken = loginResponse.body.data
        .refreshToken as string;

      const [first, second] = await Promise.all([
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: initialRefreshToken }),
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: initialRefreshToken }),
      ]);

      const statuses = [first.status, second.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 401]);

      const activeTokens = await prisma.refreshToken.findMany({
        where: { userId: user.id, isRevoked: false },
      });
      expect(activeTokens).toHaveLength(1);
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
      const hashedPassword = await argon2.hash(password);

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
      const refreshToken = loginResponse.body.data.refreshToken as string;

      const storedBefore = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(refreshToken) },
      });
      expect(storedBefore).not.toBeNull();

      const logoutResponse = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ refreshToken })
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
        .send({ refreshToken })
        .expect(401);

      await prisma.blacklistedToken.deleteMany({
        where: { jti: storedBefore!.jti },
      });
    });

    it('should handle concurrent logouts with the same token idempotently without 500', async () => {
      const password = 'StrongPassword123!';
      const hashedPassword = await argon2.hash(password);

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
      const refreshToken = loginResponse.body.data.refreshToken as string;

      const storedBefore = await prisma.refreshToken.findUnique({
        where: { token: hashOpaqueToken(refreshToken) },
      });
      expect(storedBefore).not.toBeNull();

      const [first, second] = await Promise.all([
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/logout')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ refreshToken }),
        request(app.getHttpServer() as never)
          .post('/api/v1/auth/logout')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ refreshToken }),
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
});
