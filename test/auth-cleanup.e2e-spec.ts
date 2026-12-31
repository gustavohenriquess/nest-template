/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { E2EHelper } from './utils/e2e-helper';

describe('AuthCleanupController (e2e)', () => {
  const helper = new E2EHelper();
  let app: INestApplication;
  let prisma: PrismaService;
  const testUserEmail = 'cleanup-e2e@example.com';

  beforeAll(async () => {
    app = await helper.bootstrap();
    prisma = app.get<PrismaService>(PrismaService);
  });

  afterAll(async () => {
    await prisma.blacklistedToken.deleteMany({
      where: {
        jti: {
          in: ['expired-jti-e2e', 'active-jti-e2e'],
        },
      },
    });
    await prisma.user.deleteMany({
      where: { email: testUserEmail },
    });
    await helper.teardown();
  });

  beforeEach(async () => {
    // The worker database is private to this run (see global-setup.ts), so
    // clearing both token tables keeps deletedCount exact
    await prisma.blacklistedToken.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.loginAudit.deleteMany();
    await prisma.user.deleteMany({
      where: { email: testUserEmail },
    });
  });

  describe('/api/v1/auth/cleanup (POST)', () => {
    it('should return 401 when x-api-key header is missing', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/cleanup')
        .expect(401);
    });

    it('should return 401 when x-api-key header is invalid', async () => {
      await request(app.getHttpServer() as never)
        .post('/api/v1/auth/cleanup')
        .set('x-api-key', 'invalid-api-key-value-12345')
        .expect(401);
    });

    it('should delete only expired blacklisted and refresh tokens and return 200 with deletedCount', async () => {
      const now = Date.now();
      const expiredDate = new Date(now - 60 * 60 * 1000);
      const futureDate = new Date(now + 60 * 60 * 1000);

      const user = await prisma.user.create({
        data: {
          email: testUserEmail,
          name: 'Cleanup Test User',
          password: 'hashed-password',
          status: 'ACTIVE',
        },
      });

      await prisma.blacklistedToken.createMany({
        data: [
          { jti: 'expired-jti-e2e', expiresAt: expiredDate },
          { jti: 'active-jti-e2e', expiresAt: futureDate },
        ],
      });

      await prisma.refreshToken.createMany({
        data: [
          {
            token: 'expired-rt-hash-e2e',
            userId: user.id,
            jti: 'expired-rt-jti',
            expiresAt: expiredDate,
          },
          {
            token: 'active-rt-hash-e2e',
            userId: user.id,
            jti: 'active-rt-jti',
            expiresAt: futureDate,
          },
        ],
      });

      const response = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/cleanup')
        .set(
          'x-api-key',
          app.get(ConfigService).getOrThrow<string>('CLEANUP_API_KEY'),
        )
        .expect(200);

      expect(response.body.data.deletedCount).toBe(2);

      const remainingBlacklist = await prisma.blacklistedToken.findMany({
        where: { jti: { in: ['expired-jti-e2e', 'active-jti-e2e'] } },
      });
      expect(remainingBlacklist).toHaveLength(1);
      expect(remainingBlacklist[0].jti).toBe('active-jti-e2e');

      const remainingRefreshTokens = await prisma.refreshToken.findMany({
        where: { userId: user.id },
      });
      expect(remainingRefreshTokens).toHaveLength(1);
      expect(remainingRefreshTokens[0].token).toBe('active-rt-hash-e2e');
    });

    // Debt 118: login attempts keep IP and User-Agent, so they expire too
    it('should delete login audits older than LOGIN_AUDIT_RETENTION_DAYS (audit probe)', async () => {
      const dayMs = 24 * 60 * 60 * 1000;
      const retentionDays = app
        .get(ConfigService)
        .getOrThrow<number>('LOGIN_AUDIT_RETENTION_DAYS');
      expect(retentionDays).toBe(90);
      await prisma.loginAudit.createMany({
        data: [
          { status: 'FAILED', createdAt: new Date('2020-01-01') },
          {
            status: 'FAILED',
            createdAt: new Date(Date.now() - (retentionDays + 1) * dayMs),
          },
          {
            status: 'SUCCESS',
            createdAt: new Date(Date.now() - (retentionDays - 1) * dayMs),
          },
        ],
      });

      const response = await request(app.getHttpServer() as never)
        .post('/api/v1/auth/cleanup')
        .set(
          'x-api-key',
          app.get(ConfigService).getOrThrow<string>('CLEANUP_API_KEY'),
        )
        .expect(200);

      expect(response.body.data.deletedCount).toBe(2);
      const remaining = await prisma.loginAudit.findMany();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].status).toBe('SUCCESS');
    });
  });
});
