import { Role } from '@/roles/domain/entities/role.entity';
import { Permission } from '@/permissions/domain/entities/permission.entity';
import {
  type CreateUserProps,
  User as UserEntity,
  UserStatus as UserStatusEnum,
} from '@/users/domain/entities/user.entity';
import { Test, type TestingModule } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import { getLoggerToken } from 'nestjs-pino';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRotationInput,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/auth/domain/repositories/blacklist.repository';
import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';
import { Session } from '@/auth/domain/entities/session.entity';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import { UserStatus } from '@/users/domain/entities/user.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { UnauthorizedError, ForbiddenError } from '@/core/errors/domain.error';

// A User with defaults for the fields a test does not care about
const testUser = ({
  id = 'user-1',
  ...props
}: Partial<CreateUserProps> & { id?: string } = {}) =>
  UserEntity.create(
    {
      name: 'Test',
      email: 'test@test.com',
      status: UserStatusEnum.ACTIVE,
      ...props,
    },
    new UniqueEntityId(id),
  );

describe('RefreshTokenUseCase', () => {
  let useCase: RefreshTokenUseCase;
  let createTokenMock: jest.Mock<
    Promise<void>,
    [string, string, string, Date, string | null]
  >;
  let findByTokenMock: jest.Mock<Promise<RefreshToken | null>, [string]>;
  let rotateMock: jest.Mock<
    Promise<boolean>,
    [string, RefreshTokenRotationInput]
  >;
  let issueWithinReuseIntervalMock: jest.Mock<
    Promise<boolean>,
    [string, RefreshTokenRotationInput, Date]
  >;
  let reuseIntervalSeconds: number | undefined;
  let revokeMock: jest.Mock<Promise<void>, [string]>;
  let revokeAllForUserMock: jest.Mock<Promise<void>, [string, string?]>;
  let sessionFindByIdMock: jest.Mock<Promise<Session | null>, [string]>;
  let sessionFindActiveByUserIdMock: jest.Mock<Promise<Session[]>, [string]>;
  let sessionCreateMock: jest.Mock;
  let sessionUpdateActivityMock: jest.Mock;
  let sessionRevokeAllForUserMock: jest.Mock;
  let blacklistRevokeManyMock: jest.Mock;
  let findForRefreshMock: jest.Mock<Promise<UserEntity | null>, [string]>;
  let signMock: jest.Mock<string, [Record<string, unknown>]>;
  let decodeMock: jest.Mock<{ exp?: number } | null, [string]>;
  let mockLogger: { info: jest.Mock; warn: jest.Mock; error: jest.Mock };

  const activeUser = testUser({
    id: 'user-123',
    email: 'user@example.com',
    name: 'Active User',
    status: UserStatus.ACTIVE,
    roles: [
      Role.create(
        {
          name: 'ADMIN',
          permissions: [
            Permission.create(
              Permission.create({ name: 'users:read' }),
              new UniqueEntityId('perm-1'),
            ),
          ],
        },
        new UniqueEntityId('role-1'),
      ),
    ],
    permissions: [
      Permission.create(
        Permission.create({ name: 'audit:read' }),
        new UniqueEntityId('perm-2'),
      ),
    ],
  });

  const activeSession = Session.create(
    {
      userId: 'user-123',
      currentJti: 'old-jti',
      ipAddress: '127.0.0.1',
      userAgent: 'OldUA',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
    new UniqueEntityId('session-1'),
  );

  const validStoredToken = RefreshToken.create(
    {
      token: hashOpaqueToken('raw-refresh-token'),
      userId: 'user-123',
      sessionId: 'session-1',
      jti: 'old-jti',
      isRevoked: false,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
    new UniqueEntityId('token-1'),
  );

  beforeEach(async () => {
    createTokenMock = jest
      .fn<Promise<void>, [string, string, string, Date, string | null]>()
      .mockResolvedValue(undefined);
    findByTokenMock = jest.fn<Promise<RefreshToken | null>, [string]>();
    rotateMock = jest
      .fn<Promise<boolean>, [string, RefreshTokenRotationInput]>()
      .mockResolvedValue(true);
    issueWithinReuseIntervalMock = jest
      .fn<Promise<boolean>, [string, RefreshTokenRotationInput, Date]>()
      .mockResolvedValue(false);
    reuseIntervalSeconds = undefined;
    revokeMock = jest
      .fn<Promise<void>, [string]>()
      .mockResolvedValue(undefined);
    revokeAllForUserMock = jest
      .fn<Promise<void>, [string, string?]>()
      .mockResolvedValue(undefined);
    sessionFindByIdMock = jest
      .fn<Promise<Session | null>, [string]>()
      .mockResolvedValue(activeSession);
    sessionFindActiveByUserIdMock = jest
      .fn<Promise<Session[]>, [string]>()
      .mockResolvedValue([activeSession]);
    sessionCreateMock = jest.fn().mockResolvedValue(
      Session.create(
        {
          userId: 'user-123',
          currentJti: 'new-jti',
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
        new UniqueEntityId('legacy-session-1'),
      ),
    );
    sessionUpdateActivityMock = jest.fn().mockResolvedValue(undefined);
    sessionRevokeAllForUserMock = jest.fn().mockResolvedValue(undefined);
    blacklistRevokeManyMock = jest.fn().mockResolvedValue(undefined);
    findForRefreshMock = jest.fn<Promise<UserEntity | null>, [string]>();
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
      issueWithinReuseInterval: issueWithinReuseIntervalMock,
      revoke: revokeMock,
      revokeByJti: jest.fn(),
      revokeBySessionId: jest.fn(),
      revokeBySessionIds: jest.fn(),
      revokeAllForUser: revokeAllForUserMock,
    };

    const sessionRepository: SessionRepository = {
      create: sessionCreateMock,
      findById: sessionFindByIdMock,
      findActiveByUserId: sessionFindActiveByUserIdMock,
      updateActivity: sessionUpdateActivityMock,
      revoke: jest.fn(),
      revokeByCurrentJti: jest.fn(),
      revokeMany: jest.fn(),
      revokeAllForUser: sessionRevokeAllForUserMock,
    };

    const blacklistRepository: BlacklistRepository = {
      isRevoked: jest.fn(),
      revoke: jest.fn(),
      revokeMany: blacklistRevokeManyMock,
    };

    const userReader: Partial<UserAuthReader> = {
      findForRefresh: findForRefreshMock,
    };

    mockLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: AUTH_TOKEN_TTL,
          useValue: {
            accessTokenMs: 15 * 60 * 1000,
            refreshTokenMs: 7 * 24 * 60 * 60 * 1000,
          },
        },
        TokenIssuerService,
        RefreshTokenUseCase,
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
        {
          provide: SESSION_REPOSITORY,
          useValue: sessionRepository,
        },
        {
          provide: BLACKLIST_REPOSITORY,
          useValue: blacklistRepository,
        },
        {
          provide: USER_AUTH_READER,
          useValue: userReader,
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
              if (key === 'AUTH_REFRESH_REUSE_INTERVAL_SECONDS')
                return reuseIntervalSeconds;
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
    findForRefreshMock.mockResolvedValue(activeUser);

    const result = await useCase.execute('raw-refresh-token', {
      ipAddress: '10.0.0.2',
      userAgent: 'NewUA',
    });

    expect(findByTokenMock).toHaveBeenCalledWith(
      hashOpaqueToken('raw-refresh-token'),
    );
    expect(sessionFindByIdMock).toHaveBeenCalledWith('session-1');
    expect(rotateMock).toHaveBeenCalledWith('token-1', {
      tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/) as string,
      userId: 'user-123',
      sessionId: 'session-1',
      jti: expect.any(String) as string,
      expiresAt: expect.any(Date) as Date,
    });
    expect(sessionUpdateActivityMock).toHaveBeenCalledWith('session-1', {
      currentJti: expect.any(String) as string,
      ipAddress: '10.0.0.2',
      userAgent: 'NewUA',
      expiresAt: expect.any(Date) as Date,
    });
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
    expect(signMock).toHaveBeenCalledWith({
      sub: 'user-123',
      email: 'user@example.com',
      sid: 'session-1',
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

  it('should keep the session IP and user agent when the refresh has no metadata', async () => {
    findByTokenMock.mockResolvedValue(validStoredToken);
    findForRefreshMock.mockResolvedValue(activeUser);

    await useCase.execute('raw-refresh-token');

    expect(sessionUpdateActivityMock).toHaveBeenCalledWith('session-1', {
      currentJti: expect.any(String) as string,
      ipAddress: '127.0.0.1',
      userAgent: 'OldUA',
      expiresAt: expect.any(Date) as Date,
    });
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
        revokedSessionCount: 1,
      },
      'Refresh token reuse detected — revoking all active sessions and tokens for user',
    );
    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'revoked-jti', expiresAt: expect.any(Date) as Date },
      { jti: 'old-jti', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:session-1', expiresAt: expect.any(Date) as Date },
    ]);
    expect(revokeAllForUserMock).toHaveBeenCalledWith('user-123');
    expect(sessionRevokeAllForUserMock).toHaveBeenCalledWith('user-123');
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
    findForRefreshMock.mockResolvedValue(null);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedError when concurrent rotation loses the race', async () => {
    findByTokenMock.mockResolvedValue(validStoredToken);
    findForRefreshMock.mockResolvedValue(activeUser);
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
    expect(sessionRevokeAllForUserMock).not.toHaveBeenCalled();
    expect(sessionUpdateActivityMock).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedError when linked session is revoked or missing', async () => {
    findByTokenMock.mockResolvedValue(validStoredToken);
    findForRefreshMock.mockResolvedValue(activeUser);
    sessionFindByIdMock.mockResolvedValue(null);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(rotateMock).not.toHaveBeenCalled();
  });

  it('should create a new session when rotating a legacy refresh token without sessionId', async () => {
    const legacyToken = RefreshToken.create(
      {
        token: hashOpaqueToken('legacy-refresh-token'),
        userId: 'user-123',
        sessionId: null,
        jti: 'legacy-jti',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
      new UniqueEntityId('token-legacy'),
    );
    findByTokenMock.mockResolvedValue(legacyToken);
    findForRefreshMock.mockResolvedValue(activeUser);

    await useCase.execute('legacy-refresh-token');

    expect(sessionCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-123',
        currentJti: expect.any(String) as string,
      }),
    );
    expect(rotateMock).toHaveBeenCalledWith(
      'token-legacy',
      expect.objectContaining({ sessionId: 'legacy-session-1' }),
    );
    expect(sessionUpdateActivityMock).not.toHaveBeenCalled();
  });

  it('should throw ForbiddenError when associated user is inactive', async () => {
    const inactiveUser = testUser({
      id: 'user-123',
      email: 'inactive@example.com',
      name: 'Inactive User',
      status: UserStatus.INACTIVE,
    });
    findByTokenMock.mockResolvedValue(validStoredToken);
    findForRefreshMock.mockResolvedValue(inactiveUser);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      ForbiddenError,
    );
    expect(revokeMock).not.toHaveBeenCalled();
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  it('should throw ForbiddenError when associated user is soft-deleted', async () => {
    const deletedUser = testUser({
      id: 'user-123',
      email: 'deleted@example.com',
      name: 'Deleted User',
      status: UserStatus.ACTIVE,
      deletedAt: new Date(),
    });
    findByTokenMock.mockResolvedValue(validStoredToken);
    findForRefreshMock.mockResolvedValue(deletedUser);

    await expect(useCase.execute('raw-refresh-token')).rejects.toThrow(
      ForbiddenError,
    );
    expect(createTokenMock).not.toHaveBeenCalled();
  });

  describe('reuse interval', () => {
    const rotatedToken = (rotatedAgoMs: number, sessionId: string | null) =>
      RefreshToken.create(
        {
          token: hashOpaqueToken('rotated-token'),
          userId: 'user-123',
          sessionId,
          jti: 'rotated-jti',
          isRevoked: true,
          rotatedAt: new Date(Date.now() - rotatedAgoMs),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
        new UniqueEntityId('token-rotated'),
      );

    const expectFamilyRevoked = () => {
      expect(revokeAllForUserMock).toHaveBeenCalledWith('user-123');
      expect(sessionRevokeAllForUserMock).toHaveBeenCalledWith('user-123');
      expect(issueWithinReuseIntervalMock).not.toHaveBeenCalled();
    };

    beforeEach(() => {
      findForRefreshMock.mockResolvedValue(activeUser);
    });

    it('issues a new pair in the same session for a token rotated inside the window', async () => {
      findByTokenMock.mockResolvedValue(rotatedToken(5_000, 'session-1'));
      issueWithinReuseIntervalMock.mockResolvedValue(true);

      const result = await useCase.execute('rotated-token');

      expect(rotateMock).not.toHaveBeenCalled();
      expect(issueWithinReuseIntervalMock).toHaveBeenCalledWith(
        'token-rotated',
        expect.objectContaining({ sessionId: 'session-1', userId: 'user-123' }),
        expect.any(Date),
      );
      const rotatedSince = issueWithinReuseIntervalMock.mock.calls[0][2];
      expect(Date.now() - rotatedSince.getTime()).toBeGreaterThanOrEqual(
        20_000,
      );
      expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
      expect(revokeAllForUserMock).not.toHaveBeenCalled();
      expect(sessionRevokeAllForUserMock).not.toHaveBeenCalled();
      expect(sessionUpdateActivityMock).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({ currentJti: expect.any(String) as string }),
      );
      expect(mockLogger.info).toHaveBeenCalledWith(
        {
          userId: 'user-123',
          tokenId: 'token-rotated',
          sessionId: 'session-1',
        },
        'Refresh token reused within the reuse interval; issued a new pair for the same session',
      );
    });

    it('revokes the family for a token rotated outside the window', async () => {
      findByTokenMock.mockResolvedValue(rotatedToken(21_000, 'session-1'));

      await expect(useCase.execute('rotated-token')).rejects.toThrow(
        UnauthorizedError,
      );
      expectFamilyRevoked();
    });

    it('honours AUTH_REFRESH_REUSE_INTERVAL_SECONDS and turns off with 0', async () => {
      reuseIntervalSeconds = 0;
      findByTokenMock.mockResolvedValue(rotatedToken(0, 'session-1'));

      await expect(useCase.execute('rotated-token')).rejects.toThrow(
        UnauthorizedError,
      );
      expectFamilyRevoked();
    });

    it('gives no tolerance to legacy tokens without a session', async () => {
      findByTokenMock.mockResolvedValue(rotatedToken(1_000, null));

      await expect(useCase.execute('rotated-token')).rejects.toThrow(
        UnauthorizedError,
      );
      expectFamilyRevoked();
    });

    it('returns 401 without issuing when the session was revoked (logout after rotation)', async () => {
      findByTokenMock.mockResolvedValue(rotatedToken(1_000, 'session-1'));
      sessionFindByIdMock.mockResolvedValue(null);

      await expect(useCase.execute('rotated-token')).rejects.toThrow(
        UnauthorizedError,
      );
      expect(issueWithinReuseIntervalMock).not.toHaveBeenCalled();
      expect(revokeAllForUserMock).not.toHaveBeenCalled();
    });

    it('gives the loser of a parallel rotation a pair through the reuse interval', async () => {
      findByTokenMock.mockResolvedValue(validStoredToken);
      rotateMock.mockResolvedValue(false);
      issueWithinReuseIntervalMock.mockResolvedValue(true);

      const result = await useCase.execute('raw-refresh-token');

      expect(rotateMock).toHaveBeenCalledTimes(1);
      expect(issueWithinReuseIntervalMock).toHaveBeenCalledWith(
        'token-1',
        expect.objectContaining({ sessionId: 'session-1' }),
        expect.any(Date),
      );
      expect(result.accessToken).toBe('new-access-token');
    });

    it('returns 401 when the atomic recheck fails inside the window', async () => {
      findByTokenMock.mockResolvedValue(rotatedToken(5_000, 'session-1'));
      issueWithinReuseIntervalMock.mockResolvedValue(false);

      await expect(useCase.execute('rotated-token')).rejects.toThrow(
        UnauthorizedError,
      );
      expect(revokeAllForUserMock).not.toHaveBeenCalled();
      expect(sessionUpdateActivityMock).not.toHaveBeenCalled();
    });
  });
});
