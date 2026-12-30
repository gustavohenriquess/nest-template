import type { Mock, Mocked } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { JwtStrategy } from './jwt.strategy';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/auth/domain/repositories';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let isRevokedMock: Mock<(...args: [string]) => Promise<boolean>>;

  beforeEach(async () => {
    isRevokedMock = vi
      .fn<(...args: [string]) => Promise<boolean>>()
      .mockResolvedValue(false);
    const blacklistRepository: Mocked<BlacklistRepository> = {
      isRevoked: isRevokedMock,
      revokeMany: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: vi.fn().mockReturnValue('test-secret'),
            get: vi.fn((key: string) => {
              if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
              if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
              return null;
            }),
          },
        },
        {
          provide: BLACKLIST_REPOSITORY,
          useValue: blacklistRepository,
        },
      ],
    }).compile();

    strategy = module.get<JwtStrategy>(JwtStrategy);
  });

  it('should be defined', () => {
    expect(strategy).toBeDefined();
  });

  describe('validate', () => {
    const ids = { jti: 'jti', sid: 'sid' };

    it('should throw UnauthorizedException if sub is missing', async () => {
      const payload = { email: 'test@test.com' };
      await expect(strategy.validate(payload)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should throw UnauthorizedException if token jti is revoked', async () => {
      isRevokedMock.mockResolvedValue(true);
      const payload = {
        sub: '123',
        email: 'test@test.com',
        jti: 'revoked-jti',
        sid: 'revoked-sid',
        exp: 1700000000,
      };

      await expect(strategy.validate(payload)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(isRevokedMock).toHaveBeenCalledWith('revoked-jti', 'revoked-sid');
    });

    it('should return UserSession with jti, sid and exp and populate RequestContext if payload is valid', async () => {
      const payload = {
        sub: '123',
        email: 'test@test.com',
        roles: ['ADMIN'],
        permissions: ['read'],
        jti: 'valid-jti',
        sid: 'valid-sid',
        exp: 1700000000,
      };

      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);

        expect(isRevokedMock).toHaveBeenCalledWith('valid-jti', 'valid-sid');
        expect(result).toEqual({
          sub: '123',
          email: 'test@test.com',
          roles: ['ADMIN'],
          permissions: ['read'],
          jti: 'valid-jti',
          sid: 'valid-sid',
          exp: 1700000000,
        });

        // Verificamos se o RequestContext foi alimentado
        expect(RequestContext.user).toEqual(result);
      });
    });

    it.each([
      ['jti is missing', { sid: 'sid' }],
      ['sid is missing', { jti: 'jti' }],
      ['sid is not a string', { jti: 'jti', sid: 12345 }],
      ['jti is empty', { jti: '', sid: 'sid' }],
      ['sid is empty', { jti: 'jti', sid: '' }],
    ])(
      'should throw UnauthorizedException without the blacklist when %s',
      async (_, claims) => {
        const payload = { sub: '123', email: 'test@test.com', ...claims };
        await expect(strategy.validate(payload)).rejects.toThrow(
          UnauthorizedException,
        );
        expect(isRevokedMock).not.toHaveBeenCalled();
      },
    );

    it('should return empty arrays and undefined exp when claims are missing', async () => {
      const payload = { sub: '123', email: 'test@test.com', ...ids };
      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);
        expect(result.roles).toEqual([]);
        expect(result.permissions).toEqual([]);
        expect(result.exp).toBeUndefined();
      });
    });

    it('should wrap single-value role and permission claims in arrays', async () => {
      const payload = {
        sub: '123',
        email: 'test@test.com',
        roles: 'ADMIN',
        permissions: 'users:read',
        ...ids,
      };
      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);
        expect(result.roles).toEqual(['ADMIN']);
        expect(result.permissions).toEqual(['users:read']);
      });
    });

    it('should drop empty single-value role and permission claims', async () => {
      const payload = {
        sub: '123',
        email: 'test@test.com',
        roles: '',
        permissions: null,
        ...ids,
      };
      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);
        expect(result.roles).toEqual([]);
        expect(result.permissions).toEqual([]);
      });
    });
  });
});
