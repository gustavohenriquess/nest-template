import type { Mock } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { JwtAccessTokenVerifier } from './jwt-access-token.verifier';
import { JwtStrategy } from './jwt.strategy';
import type { BlacklistRepository } from '@/auth/domain/repositories';
import { type Reflector } from '@nestjs/core';
import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from '@/auth/interface/guards/jwt-auth.guard';

describe('JwtAccessTokenVerifier', () => {
  const secret = 'test-secret';
  const jwtService = new JwtService({ secret });
  let isRevoked: Mock<(...args: [string]) => Promise<boolean>>;
  let verifier: JwtAccessTokenVerifier;

  beforeEach(() => {
    isRevoked = vi
      .fn<(...args: [string]) => Promise<boolean>>()
      .mockResolvedValue(false);
    const configService = {
      getOrThrow: () => secret,
      get: (key: string) =>
        key === 'AUTH_ROLES_CLAIM_PATH' ? 'roles' : 'permissions',
    } as unknown as ConfigService;
    const blacklistRepository = {
      isRevoked,
    } as unknown as BlacklistRepository;
    const strategy = new JwtStrategy(configService, blacklistRepository);
    verifier = new JwtAccessTokenVerifier(jwtService, strategy);
  });

  const token = (payload: Record<string, unknown> = {}) =>
    jwtService.sign({ sub: 'user-1', jti: 'jti-1', sid: 'sid-1', ...payload });

  const request = (parts: {
    authorization?: string;
    cookie?: string;
  }): Request =>
    ({
      headers: parts.authorization
        ? { authorization: parts.authorization }
        : {},
      cookies: parts.cookie ? { accessToken: parts.cookie } : {},
    }) as unknown as Request;

  it('should accept the token from the Bearer header', async () => {
    const session = await verifier.verify(
      request({ authorization: `Bearer ${token()}` }),
    );

    expect(session).toEqual(expect.objectContaining({ sub: 'user-1' }));
    expect(isRevoked).toHaveBeenCalledWith('jti-1', 'sid-1');
  });

  it('should accept the token from the accessToken cookie', async () => {
    const session = await verifier.verify(request({ cookie: token() }));

    expect(session).toEqual(expect.objectContaining({ sub: 'user-1' }));
  });

  it('should return null for a revoked token', async () => {
    isRevoked.mockResolvedValue(true);

    await expect(
      verifier.verify(request({ authorization: `Bearer ${token()}` })),
    ).resolves.toBeNull();
  });

  it('should return null for an invalid token', async () => {
    await expect(
      verifier.verify(request({ authorization: 'Bearer not-a-jwt' })),
    ).resolves.toBeNull();
  });

  it('should return null when there is no token', async () => {
    await expect(verifier.verify(request({}))).resolves.toBeNull();
  });

  describe('one blacklist query per request', () => {
    const contextFor = (req: Request) =>
      ({
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => req }),
      }) as unknown as ExecutionContext;
    const guard = new JwtAuthGuard({
      getAllAndOverride: () => false,
    } as unknown as Reflector);

    it('should query isRevoked once across the throttler (both limits) and JwtAuthGuard', async () => {
      const req = request({ authorization: `Bearer ${token()}` });

      // The throttler verifies once per named limit, then JwtAuthGuard runs
      await verifier.verify(req);
      await verifier.verify(req);
      expect(guard.canActivate(contextFor(req))).toBe(true);

      expect(isRevoked).toHaveBeenCalledTimes(1);
      expect((req as unknown as { user: { sub: string } }).user.sub).toBe(
        'user-1',
      );
    });

    it('should query isRevoked once for a revoked token and still give 401', async () => {
      isRevoked.mockResolvedValue(true);
      const req = request({ cookie: token() });

      await expect(verifier.verify(req)).resolves.toBeNull();
      await expect(verifier.verify(req)).resolves.toBeNull();
      expect(() => guard.canActivate(contextFor(req))).toThrow(
        UnauthorizedException,
      );

      expect(isRevoked).toHaveBeenCalledTimes(1);
    });

    it('should not store a blacklist outage, so it never becomes a login', async () => {
      isRevoked.mockRejectedValueOnce(new Error('db down'));
      const req = request({ authorization: `Bearer ${token()}` });

      await expect(verifier.verify(req)).resolves.toBeNull();
      // Nothing stored: the next check queries the blacklist again
      await expect(verifier.verify(req)).resolves.toEqual(
        expect.objectContaining({ sub: 'user-1' }),
      );
      expect(isRevoked).toHaveBeenCalledTimes(2);
    });

    it('should not share the outcome between requests', async () => {
      const header = { authorization: `Bearer ${token()}` };

      await verifier.verify(request(header));
      await verifier.verify(request(header));

      expect(isRevoked).toHaveBeenCalledTimes(2);
    });
  });
});
