import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getLoggerToken } from 'nestjs-pino';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRotationInput,
  type RefreshTokenRepository,
} from '@/auth/domain/repositories';
import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/user.repository';
import { User, UserStatus } from '@/users/domain/user.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

describe('RefreshTokenUseCase', () => {
  let useCase: RefreshTokenUseCase;
  let createTokenMock: jest.Mock<Promise<void>, [string, string, string, Date]>;
  let findByTokenMock: jest.Mock<Promise<RefreshToken | null>, [string]>;
  let rotateMock: jest.Mock<
    Promise<boolean>,
    [string, RefreshTokenRotationInput]
  >;
  let revokeMock: jest.Mock<Promise<void>, [string]>;
  let revokeAllForUserMock: jest.Mock<Promise<void>, [string]>;
  let findWithRolesAndPermissionsMock: jest.Mock<
    Promise<User | null>,
    [{ id: string } | { email: string }]
  >;
  let signMock: jest.Mock<string, [Record<string, unknown>]>;
  let decodeMock: jest.Mock<{ exp?: number } | null, [string]>;
  let mockLogger: { warn: jest.Mock; error: jest.Mock };

  const activeUser = new User({
    id: 'user-123',
    email: 'user@example.com',
    name: 'Active User',
    status: UserStatus.ACTIVE,
    roles: [
      {
        id: 'role-1',
        name: 'ADMIN',
        permissions: [{ id: 'perm-1', name: 'users:read' }],
      },
    ],
    permissions: [{ id: 'perm-2', name: 'audit:read' }],
  });

  const validStoredToken = RefreshToken.create(
    {
      token: hashOpaqueToken('raw-refresh-token'),
      userId: 'user-123',
      jti: 'old-jti',
      isRevoked: false,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
    new UniqueEntityId('token-1'),
  );

  beforeEach(async () => {
    createTokenMock = jest
      .fn<Promise<void>, [string, string, string, Date]>()
      .mockResolvedValue(undefined);
    findByTokenMock = jest.fn<Promise<RefreshToken | null>, [string]>();
    rotateMock = jest
      .fn<Promise<boolean>, [string, RefreshTokenRotationInput]>()
      .mockResolvedValue(true);
    revokeMock = jest
      .fn<Promise<void>, [string]>()
      .mockResolvedValue(undefined);
    revokeAllForUserMock = jest
      .fn<Promise<void>, [string]>()
      .mockResolvedValue(undefined);
    findWithRolesAndPermissionsMock = jest.fn<
      Promise<User | null>,
      [{ id: string } | { email: string }]
    >();
    signMock = jest
      .fn<string, [Record<string, unknown>]>()
      .mockReturnValue('new-access-token');
    decodeMock = jest.fn<{ exp?: number } | null, [string]>().mockReturnValue({
      exp: Math.floor((Date.now() + 15 * 60 * 1000) / 1000),
    });

    const refreshTokenRepository: RefreshTokenRepository = {
      create: createTokenMock,
      findByToken: findByTokenMock,
      rotate: rotateMock,
      revoke: revokeMock,
      revokeByJti: jest.fn(),
      revokeBySessionId: jest.fn(),
      revokeBySessionIds: jest.fn(),
      revokeAllForUser: revokeAllForUserMock,
    };

    const userRepository: Partial<UserRepository> = {
      findWithRolesAndPermissions: findWithRolesAndPermissionsMock,
    };

    mockLogger = {
      warn: jest.fn(),
      error: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefreshTokenUseCase,
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
        {
          provide: USER_REPOSITORY,
          useValue: userRepository,
        },
        {
          provide: JwtService,
          useValue: {
            sign: signMock,
            decode: decodeMock,
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'AUTH_ROLES_CLAIM_PATH') return 'roles';
              if (key === 'AUTH_PERMISSIONS_CLAIM_PATH') return 'permissions';
              return undefined;
            }),
          },
        },
        {
          provide: getLoggerToken(RefreshTokenUseCase.name),
          useValue: mockLogger,
        },
      ],
    }).compile();

    useCase = module.get<RefreshTokenUseCase>(RefreshTokenUseCase);
  });

  it('should rotate refresh token and issue a new access/refresh token pair', async () => {
    findByTokenMock.mockResolvedValue(validStoredToken);
    findWithRolesAndPermissionsMock.mockResolvedValue(activeUser);

    const result = await useCase.execute('raw-refresh-token');

    expect(findByTokenMock).toHaveBeenCalledWith(
      hashOpaqueToken('raw-refresh-token'),
    );
    expect(rotateMock).toHaveBeenCalledWith('token-1', {
      tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) as string,
      userId: 'user-123',
      jti: expect.any(String) as string,
      expiresAt: expect.any(Date) as Date,
    });
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
    expect(signMock).toHaveBeenCalledWith({
      sub: 'user-123',
      email: 'user@example.com',
      jti: expect.any(String) as string,
      roles: ['ADMIN'],
      permissions: ['users:read', 'audit:read'],
    });
    expect(result.accessToken).toBe('new-access-token');
    expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(result.refreshToken).not.toBe('raw-refresh-token');
    expect(result.accessTokenExpiresAt).toBeInstanceOf(Date);
    expect(result.refreshTokenExpiresAt).toBeInstanceOf(Date);
  });

  it('should throw UnauthorizedError when refresh token does not exist', async () => {
    findByTokenMock.mockResolvedValue(null);

    await expect(useCase.execute('unknown-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  it('should detect reuse of revoked refresh token, revoke all tokens for user, log anomaly, and throw UnauthorizedError', async () => {
    const revokedToken = RefreshToken.create(
      {
        token: hashOpaqueToken('reused-token'),
        userId: 'user-123',
        jti: 'revoked-jti',
        isRevoked: true,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
      new UniqueEntityId('token-revoked'),
    );
    findByTokenMock.mockResolvedValue(revokedToken);

    await expect(useCase.execute('reused-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      {
        userId: 'user-123',
        tokenId: 'token-revoked',
        jti: 'revoked-jti',
      },
      'Refresh token reuse detected — revoking all active tokens for user',
    );
    expect(revokeAllForUserMock).toHaveBeenCalledWith('user-123');
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedError when refresh token is expired', async () => {
    const expiredToken = RefreshToken.create(
      {
        token: hashOpaqueToken('expired-token'),
        userId: 'user-123',
        jti: 'expired-jti',
        isRevoked: false,
        expiresAt: new Date(Date.now() - 1000),
      },
      new UniqueEntityId('token-expired'),
    );
    findByTokenMock.mockResolvedValue(expiredToken);

    await expect(useCase.execute('expired-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedError when associated user is not found', async () => {
    findByTokenMock.mockResolvedValue(validStoredToken);
    findWithRolesAndPermissionsMock.mockResolvedValue(null);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedError when concurrent rotation loses the race', async () => {
    findByTokenMock.mockResolvedValue(validStoredToken);
    findWithRolesAndPermissionsMock.mockResolvedValue(activeUser);
    rotateMock.mockResolvedValue(false);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      {
        userId: 'user-123',
        tokenId: 'token-1',
        jti: 'old-jti',
      },
      'Concurrent refresh token rotation rejected',
    );
    expect(revokeAllForUserMock).not.toHaveBeenCalled();
  });

  it('should throw ForbiddenError when associated user is inactive', async () => {
    const inactiveUser = new User({
      id: 'user-123',
      email: 'inactive@example.com',
      name: 'Inactive User',
      status: UserStatus.INACTIVE,
    });
    findByTokenMock.mockResolvedValue(validStoredToken);
    findWithRolesAndPermissionsMock.mockResolvedValue(inactiveUser);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      ForbiddenError,
    );
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
  });
});
