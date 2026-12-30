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
      revoke: vi.fn(),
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
        exp: 1700000000,
      };

      await expect(strategy.validate(payload)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(isRevokedMock).toHaveBeenCalledWith('revoked-jti', undefined);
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

    it('should return empty arrays and undefined jti/sid/exp when claims are missing', async () => {
      const payload = { sub: '123', email: 'test@test.com' };
      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);
        expect(isRevokedMock).not.toHaveBeenCalled();
        expect(result.roles).toEqual([]);
        expect(result.permissions).toEqual([]);
        expect(result.jti).toBeUndefined();
        expect(result.sid).toBeUndefined();
        expect(result.exp).toBeUndefined();
      });
    });

    it('should wrap single-value role and permission claims in arrays', async () => {
      const payload = {
        sub: '123',
        email: 'test@test.com',
        roles: 'ADMIN',
        permissions: 'users:read',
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
      };
      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);
        expect(result.roles).toEqual([]);
        expect(result.permissions).toEqual([]);
      });
    });

    it('should set sid to undefined when payload.sid is not a string', async () => {
      const payload = { sub: '123', email: 'test@test.com', sid: 12345 };
      await RequestContext.run({ correlationId: 'c-1' }, async () => {
        const result = await strategy.validate(payload);
        expect(result.sid).toBeUndefined();
      });
    });
  });
});
