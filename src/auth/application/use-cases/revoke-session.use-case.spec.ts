import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { AUTH_TOKEN_TTL } from '@/auth/domain/auth-token-ttl';
import { RevokeSessionUseCase } from './revoke-session.use-case';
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
import { NotFoundError } from '@/core/errors/domain.error';

describe('RevokeSessionUseCase', () => {
  let useCase: RevokeSessionUseCase;
  let sessionFindByIdMock: Mock<(...args: [string]) => Promise<Session | null>>;
  let sessionRevokeMock: Mock;
  let refreshRevokeBySessionIdMock: Mock;
  let blacklistRevokeMock: Mock;

  beforeEach(async () => {
    sessionFindByIdMock =
      vi.fn<(...args: [string]) => Promise<Session | null>>();
    sessionRevokeMock = vi.fn().mockResolvedValue(undefined);
    refreshRevokeBySessionIdMock = vi.fn().mockResolvedValue(undefined);
    blacklistRevokeMock = vi.fn().mockResolvedValue(undefined);

    const sessionRepository: Partial<SessionRepository> = {
      findById: sessionFindByIdMock,
      revoke: sessionRevokeMock,
    };
    const refreshTokenRepository: Partial<RefreshTokenRepository> = {
      revokeBySessionId: refreshRevokeBySessionIdMock,
    };
    const blacklistRepository: Partial<BlacklistRepository> = {
      revokeMany: blacklistRevokeMock,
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
        RevokeSessionUseCase,
        { provide: SESSION_REPOSITORY, useValue: sessionRepository },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
        { provide: BLACKLIST_REPOSITORY, useValue: blacklistRepository },
      ],
    }).compile();

    useCase = module.get<RevokeSessionUseCase>(RevokeSessionUseCase);
  });

  it('should blacklist currentJti, revoke refresh tokens, and revoke the owned active session', async () => {
    sessionFindByIdMock.mockResolvedValue(
      Session.create(
        {
          userId: 'user-1',
          currentJti: 'jti-1',
          expiresAt: new Date(Date.now() + 60_000),
        },
        new UniqueEntityId('sess-1'),
      ),
    );

    await useCase.execute('user-1', 'sess-1');

    expect(blacklistRevokeMock).toHaveBeenCalledWith([
      { jti: 'jti-1', expiresAt: expect.any(Date) as Date },
      { jti: 'sid:sess-1', expiresAt: expect.any(Date) as Date },
    ]);
    expect(refreshRevokeBySessionIdMock).toHaveBeenCalledWith('sess-1');
    expect(sessionRevokeMock).toHaveBeenCalledWith('sess-1');
  });

  it('should throw NotFoundError when session does not exist, is revoked, or belongs to another user', async () => {
    sessionFindByIdMock.mockResolvedValueOnce(null);
    await expect(useCase.execute('user-1', 'missing')).rejects.toThrow(
      NotFoundError,
    );

    sessionFindByIdMock.mockResolvedValueOnce(
      Session.create(
        {
          userId: 'user-1',
          currentJti: 'jti-revoked',
          expiresAt: new Date(Date.now() + 60_000),
          revokedAt: new Date(),
        },
        new UniqueEntityId('sess-revoked'),
      ),
    );
    await expect(useCase.execute('user-1', 'sess-revoked')).rejects.toThrow(
      NotFoundError,
    );

    sessionFindByIdMock.mockResolvedValueOnce(
      Session.create(
        {
          userId: 'user-2',
          currentJti: 'jti-other',
          expiresAt: new Date(Date.now() + 60_000),
        },
        new UniqueEntityId('sess-other'),
      ),
    );
    await expect(useCase.execute('user-1', 'sess-other')).rejects.toThrow(
      NotFoundError,
    );

    expect(blacklistRevokeMock).not.toHaveBeenCalled();
    expect(refreshRevokeBySessionIdMock).not.toHaveBeenCalled();
    expect(sessionRevokeMock).not.toHaveBeenCalled();
  });
});
