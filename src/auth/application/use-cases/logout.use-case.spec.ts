import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import { ACCESS_TOKEN_CODEC } from '@/auth/application/ports/access-token-codec.port';
import { getLoggerToken } from 'nestjs-pino';
import { LogoutUseCase } from './logout.use-case';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/auth/domain/repositories/blacklist.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';
import { Session } from '@/auth/domain/entities/session.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { UnauthorizedError } from '@/core/errors/domain.error';

describe('LogoutUseCase', () => {
  let useCase: LogoutUseCase;
  let blacklistIsRevokedMock: Mock<(...args: [string]) => Promise<boolean>>;
  let blacklistRevokeManyMock: Mock<
    (...args: [Array<{ jti: string; expiresAt: Date }>]) => Promise<void>
  >;
  let findByTokenMock: Mock<
    (...args: [string]) => Promise<RefreshToken | null>
  >;
  let refreshRevokeMock: Mock;
  let refreshRevokeByJtiMock: Mock;
  let refreshRevokeBySessionIdMock: Mock;
  let sessionFindByIdMock: Mock<(...args: [string]) => Promise<Session | null>>;
  let sessionRevokeMock: Mock;
  let sessionRevokeByCurrentJtiMock: Mock;
  let jwtVerifyMock: Mock;
  let mockLogger: { info: Mock; warn: Mock; error: Mock };

  beforeEach(async () => {
    blacklistIsRevokedMock = vi
      .fn<(...args: [string]) => Promise<boolean>>()
      .mockResolvedValue(false);
    blacklistRevokeManyMock = vi
      .fn<
        (...args: [Array<{ jti: string; expiresAt: Date }>]) => Promise<void>
      >()
      .mockResolvedValue(undefined);
    findByTokenMock =
      vi.fn<(...args: [string]) => Promise<RefreshToken | null>>();
    refreshRevokeMock = vi.fn().mockResolvedValue(undefined);
    refreshRevokeByJtiMock = vi.fn().mockResolvedValue(undefined);
    refreshRevokeBySessionIdMock = vi.fn().mockResolvedValue(undefined);
    sessionFindByIdMock = vi
      .fn<(...args: [string]) => Promise<Session | null>>()
      .mockResolvedValue(null);
    sessionRevokeMock = vi.fn().mockResolvedValue(undefined);
    sessionRevokeByCurrentJtiMock = vi.fn().mockResolvedValue(undefined);
    jwtVerifyMock = vi.fn();
    mockLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

    const blacklistRepository: BlacklistRepository = {
      isRevoked: blacklistIsRevokedMock,
      revokeMany: blacklistRevokeManyMock,
    };

    const refreshTokenRepository: RefreshTokenRepository = {
      create: vi.fn(),
      findByToken: findByTokenMock,
      rotate: vi.fn(),
      issueWithinReuseInterval: vi.fn(),
      revoke: refreshRevokeMock,
      revokeByJti: refreshRevokeByJtiMock,
      revokeBySessionId: refreshRevokeBySessionIdMock,
      revokeAllForUser: vi.fn(),
    };

    const sessionRepository: SessionRepository = {
      createWithinLimit: vi.fn(),
      create: vi.fn(),
      findById: sessionFindByIdMock,
      findActiveByUserId: vi.fn(),
      updateActivity: vi.fn(),
      revoke: sessionRevokeMock,
      revokeByCurrentJti: sessionRevokeByCurrentJtiMock,
      revokeAllForUser: vi.fn(),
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
        LogoutUseCase,
        { provide: BLACKLIST_REPOSITORY, useValue: blacklistRepository },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
        { provide: SESSION_REPOSITORY, useValue: sessionRepository },
        { provide: ACCESS_TOKEN_CODEC, useValue: { verify: jwtVerifyMock } },
        {
          provide: getLoggerToken(LogoutUseCase.name),
          useValue: mockLogger,
        },
      ],
    }).compile();

    useCase = module.get<LogoutUseCase>(LogoutUseCase);
  });

  it('should revoke session, refresh tokens, and blacklist jti when only accessToken claims (with sid) are provided', async () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 900;
    await useCase.execute({
      sub: 'user-1',
      sid: 'session-1',
      jti: 'jwt-jti-1',
      exp: expSeconds,
    });

    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'jwt-jti-1', expiresAt: new Date(expSeconds * 1000) },
      { jti: 'sid:session-1', expiresAt: expect.any(Date) as Date },
    ]);
    expect(refreshRevokeBySessionIdMock).toHaveBeenCalledWith('session-1');
    expect(sessionRevokeMock).toHaveBeenCalledWith('session-1');
    expect(mockLogger.info).toHaveBeenCalledWith(
      {
        userId: 'user-1',
        sessionId: 'session-1',
        jti: 'jwt-jti-1',
        revokedJtiCount: 1,
      },
      'User logged out',
    );
  });

  it('should ignore non-string sub/sid and a non-numeric exp in a verified access token', async () => {
    jwtVerifyMock.mockReturnValue({
      jti: 'jwt-jti-odd',
      sub: 42,
      sid: { id: 'session-1' },
      exp: 'soon',
    });

    const before = Date.now();
    await useCase.execute({ accessToken: 'raw-access-token' });

    // No sid: only the jti is blacklisted, for the access token TTL
    const [entries] = blacklistRevokeManyMock.mock.calls[0];
    expect(entries).toHaveLength(1);
    expect(entries[0].jti).toBe('jwt-jti-odd');
    expect(entries[0].expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 15 * 60 * 1000,
    );
    expect(blacklistIsRevokedMock).toHaveBeenCalledWith(
      'jwt-jti-odd',
      undefined,
    );
    expect(sessionRevokeMock).not.toHaveBeenCalled();
    expect(sessionRevokeByCurrentJtiMock).toHaveBeenCalledWith('jwt-jti-odd');
  });

  it('should fall back to revokeByCurrentJti/revokeByJti for legacy JWT without sid', async () => {
    const before = Date.now();
    await useCase.execute({ jti: 'legacy-jti' });
    const after = Date.now();

    const entries = blacklistRevokeManyMock.mock.calls[0][0];
    expect(entries[0].jti).toBe('legacy-jti');
    expect(entries[0].expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 15 * 60 * 1000,
    );
    expect(entries[0].expiresAt.getTime()).toBeLessThanOrEqual(
      after + 15 * 60 * 1000,
    );
    expect(refreshRevokeByJtiMock).toHaveBeenCalledWith('legacy-jti');
    expect(sessionRevokeByCurrentJtiMock).toHaveBeenCalledWith('legacy-jti');
  });

  it('should revoke session and blacklist both token jti and session currentJti on refreshToken-only logout', async () => {
    const storedToken = RefreshToken.create(
      {
        token: hashOpaqueToken('raw-refresh'),
        userId: 'user-1',
        sessionId: 'session-1',
        jti: 'old-token-jti',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 60_000),
      },
      new UniqueEntityId('rt-1'),
    );
    const session = Session.create(
      {
        userId: 'user-1',
        currentJti: 'current-session-jti',
        expiresAt: new Date(Date.now() + 60_000),
      },
      new UniqueEntityId('session-1'),
    );
    findByTokenMock.mockResolvedValue(storedToken);
    sessionFindByIdMock.mockResolvedValue(session);

    await useCase.execute({ refreshToken: 'raw-refresh' });

    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'old-token-jti', expiresAt: expect.any(Date) as Date },
      { jti: 'current-session-jti', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:session-1', expiresAt: expect.any(Date) as Date },
    ]);
    expect(refreshRevokeBySessionIdMock).toHaveBeenCalledWith('session-1');
    expect(sessionRevokeMock).toHaveBeenCalledWith('session-1');
  });

  it('should revoke legacy refreshToken without sessionId on refreshToken-only logout', async () => {
    const legacyToken = RefreshToken.create(
      {
        token: hashOpaqueToken('legacy-refresh'),
        userId: 'user-1',
        sessionId: null,
        jti: 'legacy-rt-jti',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 60_000),
      },
      new UniqueEntityId('rt-legacy'),
    );
    findByTokenMock.mockResolvedValue(legacyToken);

    await useCase.execute({ refreshToken: 'legacy-refresh' });

    expect(refreshRevokeMock).toHaveBeenCalledWith('rt-legacy');
    expect(refreshRevokeByJtiMock).toHaveBeenCalledWith('legacy-rt-jti');
    expect(sessionRevokeByCurrentJtiMock).toHaveBeenCalledWith('legacy-rt-jti');
    expect(mockLogger.info).toHaveBeenCalledWith(
      {
        userId: 'user-1',
        sessionId: undefined,
        jti: 'legacy-rt-jti',
        revokedJtiCount: 1,
      },
      'User logged out',
    );
    expect(JSON.stringify(mockLogger.info.mock.calls)).not.toContain(
      'legacy-refresh',
    );
  });

  it('should verify raw accessToken when jti is omitted and succeed even if accessToken is expired when refreshToken is valid', async () => {
    jwtVerifyMock.mockReturnValueOnce({
      sub: 'user-1',
      sid: 'session-1',
      jti: 'verified-jti',
      exp: 1800000000,
    });
    await useCase.execute({ accessToken: 'valid-raw-jwt' });
    expect(blacklistIsRevokedMock).toHaveBeenCalledWith(
      'verified-jti',
      'session-1',
    );
    expect(sessionRevokeMock).toHaveBeenCalledWith('session-1');

    jwtVerifyMock.mockImplementationOnce(() => {
      throw new Error('jwt expired');
    });
    findByTokenMock.mockResolvedValueOnce(
      RefreshToken.create(
        {
          token: hashOpaqueToken('valid-refresh'),
          userId: 'user-1',
          sessionId: 'session-2',
          jti: 'rt-jti-2',
          isRevoked: false,
          expiresAt: new Date(Date.now() + 60_000),
        },
        new UniqueEntityId('rt-2'),
      ),
    );
    await useCase.execute({
      accessToken: 'expired-jwt',
      refreshToken: 'valid-refresh',
    });
    expect(sessionRevokeMock).toHaveBeenCalledWith('session-2');
  });

  it('should keep the JWT expiry when the refresh token shares the access token jti', async () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 900;
    findByTokenMock.mockResolvedValue(
      RefreshToken.create(
        {
          token: hashOpaqueToken('raw-refresh'),
          userId: 'user-1',
          jti: 'shared-jti',
          isRevoked: false,
          expiresAt: new Date(Date.now() + 60_000),
        },
        new UniqueEntityId('rt-shared'),
      ),
    );

    await useCase.execute({
      sub: 'user-1',
      sid: 'session-1',
      jti: 'shared-jti',
      exp: expSeconds,
      refreshToken: 'raw-refresh',
    });

    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'shared-jti', expiresAt: new Date(expSeconds * 1000) },
      { jti: 'sid:session-1', expiresAt: expect.any(Date) as Date },
    ]);
  });

  it('should ignore cross-user refreshToken and still revoke authenticated user session', async () => {
    const otherUserToken = RefreshToken.create(
      {
        token: hashOpaqueToken('other-refresh'),
        userId: 'user-2',
        sessionId: 'session-other',
        jti: 'other-jti',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 60_000),
      },
      new UniqueEntityId('rt-other'),
    );
    findByTokenMock.mockResolvedValue(otherUserToken);

    await useCase.execute({
      sub: 'user-1',
      sid: 'session-1',
      jti: 'jti-1',
      refreshToken: 'other-refresh',
    });

    expect(mockLogger.warn).toHaveBeenCalledWith(
      { userId: 'user-1', targetUserId: 'user-2', tokenId: 'rt-other' },
      'Ignored cross-user refresh token during logout',
    );
    expect(refreshRevokeBySessionIdMock).toHaveBeenCalledWith('session-1');
    expect(refreshRevokeBySessionIdMock).not.toHaveBeenCalledWith(
      'session-other',
    );
    expect(sessionRevokeMock).toHaveBeenCalledWith('session-1');
    expect(sessionRevokeMock).not.toHaveBeenCalledWith('session-other');
  });

  it('should throw UnauthorizedError when neither valid JWT nor existing refreshToken is provided', async () => {
    findByTokenMock.mockResolvedValue(null);
    await expect(useCase.execute({})).rejects.toThrow(UnauthorizedError);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { hasAccessToken: false, hasRefreshToken: false },
      'Logout rejected: no valid session or refresh token',
    );
    expect(mockLogger.info).not.toHaveBeenCalled();

    blacklistIsRevokedMock.mockResolvedValueOnce(true);
    jwtVerifyMock.mockReturnValueOnce({ jti: 'revoked-jti' });
    await expect(
      useCase.execute({ accessToken: 'revoked-jwt' }),
    ).rejects.toThrow(UnauthorizedError);

    jwtVerifyMock.mockReturnValueOnce({});
    await expect(
      useCase.execute({ accessToken: 'no-jti-jwt' }),
    ).rejects.toThrow(UnauthorizedError);
  });
});
