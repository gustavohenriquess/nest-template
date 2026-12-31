import type { MockInstance } from 'vitest';
import { randomUUID } from 'node:crypto';
import { type ApplicationConfig } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { E2EHelper } from './utils/e2e-helper';
import { PrismaBlacklistRepository } from '@/auth/infrastructure/persistence/prisma/prisma-blacklist.repository';

describe('Global guard order (e2e)', () => {
  const helper = new E2EHelper();

  beforeAll(() => helper.bootstrap());
  afterAll(() => helper.teardown());

  it('should run throttler, authentication, authorization, then API key', () => {
    const { config } = helper.getApp() as unknown as {
      config: ApplicationConfig;
    };

    expect(
      config.getGlobalGuards().map((guard) => guard.constructor.name),
    ).toEqual([
      'CustomThrottlerGuard',
      'JwtAuthGuard',
      'PolicyGuard',
      'ApiKeyGuard',
    ]);
  });

  describe('blacklist lookups', () => {
    let isRevoked: MockInstance;
    const token = () =>
      helper.getApp().get(JwtService).sign({
        sub: randomUUID(),
        email: 'guard@example.com',
        jti: randomUUID(),
        sid: randomUUID(),
      });
    const getSessions = (accessToken: string) =>
      request(helper.getApp().getHttpServer() as never)
        .get('/api/v1/auth/sessions')
        .set('Authorization', `Bearer ${accessToken}`);

    beforeEach(() => {
      isRevoked = vi.spyOn(PrismaBlacklistRepository.prototype, 'isRevoked');
    });

    afterEach(() => isRevoked.mockRestore());

    it('should query the blacklist once per authenticated request', async () => {
      await getSessions(token()).expect(200);

      expect(isRevoked).toHaveBeenCalledTimes(1);
    });

    it('should query the blacklist once and return 401 for a revoked token', async () => {
      isRevoked.mockResolvedValue(true);

      await getSessions(token()).expect(401);

      expect(isRevoked).toHaveBeenCalledTimes(1);
    });
  });
});
