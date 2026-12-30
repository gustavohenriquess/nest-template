import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import { LogoutAllUseCase } from './logout-all.use-case';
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
import { Session } from '@/auth/domain/entities/session.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

describe('LogoutAllUseCase', () => {
  let useCase: LogoutAllUseCase;
  let findActiveByUserIdMock: Mock<(...args: [string]) => Promise<Session[]>>;
  let sessionRevokeAllMock: Mock;
  let refreshRevokeAllMock: Mock;
  let blacklistRevokeManyMock: Mock;

  const buildSessions = () => {
    const expiresAt = new Date(Date.now() + 60_000);
    return [
      Session.create(
        { userId: 'user-1', currentJti: 'jti-1', expiresAt },
        new UniqueEntityId('sess-1'),
      ),
      Session.create(
        { userId: 'user-1', currentJti: 'jti-2', expiresAt },
        new UniqueEntityId('sess-2'),
      ),
    ];
  };

  beforeEach(async () => {
    findActiveByUserIdMock = vi
      .fn<(...args: [string]) => Promise<Session[]>>()
      .mockResolvedValue(buildSessions());
    sessionRevokeAllMock = vi.fn().mockResolvedValue(undefined);
    refreshRevokeAllMock = vi.fn().mockResolvedValue(undefined);
    blacklistRevokeManyMock = vi.fn().mockResolvedValue(undefined);

    const sessionRepository: Partial<SessionRepository> = {
      findActiveByUserId: findActiveByUserIdMock,
      revokeAllForUser: sessionRevokeAllMock,
    };
    const refreshTokenRepository: Partial<RefreshTokenRepository> = {
      revokeAllForUser: refreshRevokeAllMock,
    };
    const blacklistRepository: Partial<BlacklistRepository> = {
      revokeMany: blacklistRevokeManyMock,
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
        LogoutAllUseCase,
        { provide: SESSION_REPOSITORY, useValue: sessionRepository },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
        { provide: BLACKLIST_REPOSITORY, useValue: blacklistRepository },
      ],
    }).compile();

    useCase = module.get<LogoutAllUseCase>(LogoutAllUseCase);
  });

  it('should revoke all sessions, refresh tokens, and blacklist all jtis when exceptCurrent is false', async () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 900;

    await useCase.execute({
      userId: 'user-1',
      currentSid: 'sess-1',
      currentJti: 'jti-1',
      currentExp: expSeconds,
      exceptCurrent: false,
    });

    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'jti-1', expiresAt: new Date(expSeconds * 1000) },
      { jti: 'sid:sess-1', expiresAt: expect.any(Date) as Date },
      { jti: 'jti-2', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:sess-2', expiresAt: expect.any(Date) as Date },
    ]);
    expect(refreshRevokeAllMock).toHaveBeenCalledWith('user-1', undefined);
    expect(sessionRevokeAllMock).toHaveBeenCalledWith('user-1', undefined);
  });

  it('should exclude current session when exceptCurrent is true', async () => {
    await useCase.execute({
      userId: 'user-1',
      currentSid: 'sess-1',
      currentJti: 'jti-1',
      exceptCurrent: true,
    });

    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'jti-2', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:sess-2', expiresAt: expect.any(Date) as Date },
    ]);
    expect(refreshRevokeAllMock).toHaveBeenCalledWith('user-1', 'sess-1');
    expect(sessionRevokeAllMock).toHaveBeenCalledWith('user-1', 'sess-1');
  });

  it('should use fallback TTL when currentExp is omitted', async () => {
    await useCase.execute({
      userId: 'user-1',
      currentJti: 'jti-extra',
    });

    expect(blacklistRevokeManyMock).toHaveBeenCalledWith([
      { jti: 'jti-1', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:sess-1', expiresAt: expect.any(Date) as Date },
      { jti: 'jti-2', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:sess-2', expiresAt: expect.any(Date) as Date },
      { jti: 'jti-extra', expiresAt: expect.any(Date) as Date },
    ]);
  });
});
