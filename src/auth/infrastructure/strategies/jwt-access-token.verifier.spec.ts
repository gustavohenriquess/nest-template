import { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { JwtAccessTokenVerifier } from './jwt-access-token.verifier';
import { JwtStrategy } from './jwt.strategy';
import type { BlacklistRepository } from '@/auth/domain/repositories';

describe('JwtAccessTokenVerifier', () => {
  const secret = 'test-secret';
  const jwtService = new JwtService({ secret });
  let isRevoked: jest.Mock<Promise<boolean>, [string]>;
  let verifier: JwtAccessTokenVerifier;

  beforeEach(() => {
    isRevoked = jest.fn<Promise<boolean>, [string]>().mockResolvedValue(false);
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
    jwtService.sign({ sub: 'user-1', jti: 'jti-1', ...payload });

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
    expect(isRevoked).toHaveBeenCalledWith('jti-1');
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
});
