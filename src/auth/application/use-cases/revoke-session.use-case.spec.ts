import { Test, TestingModule } from '@nestjs/testing';
import { getLoggerToken } from 'nestjs-pino';
import { RevokeSessionUseCase } from './revoke-session.use-case';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/core/auth/interfaces/blacklist.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import { Session } from '@/auth/domain/entities/session.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { EntityNotFoundError } from '@/core/errors/domain.error';

describe('RevokeSessionUseCase', () => {
  let useCase: RevokeSessionUseCase;
  let sessionFindByIdMock: jest.Mock<Promise<Session | null>, [string]>;
  let sessionRevokeMock: jest.Mock;
  let refreshRevokeBySessionIdMock: jest.Mock;
  let blacklistRevokeMock: jest.Mock;

  beforeEach(async () => {
    sessionFindByIdMock = jest.fn<Promise<Session | null>, [string]>();
    sessionRevokeMock = jest.fn().mockResolvedValue(undefined);
    refreshRevokeBySessionIdMock = jest.fn().mockResolvedValue(undefined);
    blacklistRevokeMock = jest.fn().mockResolvedValue(undefined);

    const sessionRepository: Partial<SessionRepository> = {
      findById: sessionFindByIdMock,
      revoke: sessionRevokeMock,
    };
    const refreshTokenRepository: Partial<RefreshTokenRepository> = {
      revokeBySessionId: refreshRevokeBySessionIdMock,
    };
    const blacklistRepository: Partial<BlacklistRepository> = {
      revoke: blacklistRevokeMock,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RevokeSessionUseCase,
        { provide: SESSION_REPOSITORY, useValue: sessionRepository },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
        { provide: BLACKLIST_REPOSITORY, useValue: blacklistRepository },
        {
          provide: getLoggerToken(RevokeSessionUseCase.name),
          useValue: { error: jest.fn(), warn: jest.fn() },
        },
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

    expect(blacklistRevokeMock).toHaveBeenCalledWith('jti-1', expect.any(Date));
    expect(refreshRevokeBySessionIdMock).toHaveBeenCalledWith('sess-1');
    expect(sessionRevokeMock).toHaveBeenCalledWith('sess-1');
  });

  it('should throw EntityNotFoundError when session does not exist, is revoked, or belongs to another user', async () => {
    sessionFindByIdMock.mockResolvedValueOnce(null);
    await expect(useCase.execute('user-1', 'missing')).rejects.toThrow(
      EntityNotFoundError,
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
      EntityNotFoundError,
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
      EntityNotFoundError,
    );

    expect(blacklistRevokeMock).not.toHaveBeenCalled();
    expect(refreshRevokeBySessionIdMock).not.toHaveBeenCalled();
    expect(sessionRevokeMock).not.toHaveBeenCalled();
  });
});
