import { Test, TestingModule } from '@nestjs/testing';
import { LogoutUseCase } from './logout.use-case';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/core/auth/interfaces/blacklist.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '@/auth/domain/repositories';
import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';

describe('LogoutUseCase', () => {
  let useCase: LogoutUseCase;
  let blacklistRevokeMock: jest.Mock<Promise<void>, [string, Date]>;
  let findByTokenMock: jest.Mock<Promise<RefreshToken | null>, [string]>;
  let refreshRevokeMock: jest.Mock<Promise<void>, [string]>;

  beforeEach(async () => {
    blacklistRevokeMock = jest
      .fn<Promise<void>, [string, Date]>()
      .mockResolvedValue(undefined);
    findByTokenMock = jest.fn<Promise<RefreshToken | null>, [string]>();
    refreshRevokeMock = jest
      .fn<Promise<void>, [string]>()
      .mockResolvedValue(undefined);

    const blacklistRepository: BlacklistRepository = {
      isRevoked: jest.fn(),
      revoke: blacklistRevokeMock,
      revokeMany: jest.fn(),
    };

    const refreshTokenRepository: RefreshTokenRepository = {
      create: jest.fn(),
      findByToken: findByTokenMock,
      rotate: jest.fn(),
      revoke: refreshRevokeMock,
      revokeByJti: jest.fn(),
      revokeBySessionId: jest.fn(),
      revokeBySessionIds: jest.fn(),
      revokeAllForUser: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LogoutUseCase,
        {
          provide: BLACKLIST_REPOSITORY,
          useValue: blacklistRepository,
        },
        {
          provide: REFRESH_TOKEN_REPOSITORY,
          useValue: refreshTokenRepository,
        },
      ],
    }).compile();

    useCase = module.get<LogoutUseCase>(LogoutUseCase);
  });

  it('should add jti to blacklist using exp claim and revoke active refresh token', async () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 900;
    const storedToken = RefreshToken.create(
      {
        token: hashOpaqueToken('raw-refresh-token'),
        userId: 'user-123',
        jti: 'jwt-jti-123',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
      new UniqueEntityId('refresh-id-1'),
    );
    findByTokenMock.mockResolvedValue(storedToken);

    await useCase.execute({
      jti: 'jwt-jti-123',
      exp: expSeconds,
      refreshToken: 'raw-refresh-token',
    });

    expect(blacklistRevokeMock).toHaveBeenCalledWith(
      'jwt-jti-123',
      new Date(expSeconds * 1000),
    );
    expect(findByTokenMock).toHaveBeenCalledWith(
      hashOpaqueToken('raw-refresh-token'),
    );
    expect(refreshRevokeMock).toHaveBeenCalledWith('refresh-id-1');
  });

  it('should use fallback 15m expiration when exp is missing and skip refresh revocation when refreshToken is omitted', async () => {
    const before = Date.now();
    await useCase.execute({ jti: 'jwt-jti-only' });
    const after = Date.now();

    expect(blacklistRevokeMock).toHaveBeenCalledTimes(1);
    const [calledJti, calledExpiresAt] = blacklistRevokeMock.mock.calls[0];
    expect(calledJti).toBe('jwt-jti-only');
    expect(calledExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + 15 * 60 * 1000,
    );
    expect(calledExpiresAt.getTime()).toBeLessThanOrEqual(
      after + 15 * 60 * 1000,
    );
    expect(findByTokenMock).not.toHaveBeenCalled();
    expect(refreshRevokeMock).not.toHaveBeenCalled();
  });

  it('should skip refresh revocation when token is not found or already revoked', async () => {
    findByTokenMock.mockResolvedValue(null);

    await useCase.execute({
      jti: 'jwt-jti-123',
      exp: 1800000000,
      refreshToken: 'missing-token',
    });

    expect(blacklistRevokeMock).toHaveBeenCalledWith(
      'jwt-jti-123',
      new Date(1800000000 * 1000),
    );
    expect(refreshRevokeMock).not.toHaveBeenCalled();

    const alreadyRevoked = RefreshToken.create(
      {
        token: hashOpaqueToken('revoked-token'),
        userId: 'user-123',
        jti: 'jwt-jti-123',
        isRevoked: true,
        expiresAt: new Date(Date.now() + 60_000),
      },
      new UniqueEntityId('refresh-id-2'),
    );
    findByTokenMock.mockResolvedValue(alreadyRevoked);

    await useCase.execute({ refreshToken: 'revoked-token' });

    expect(refreshRevokeMock).not.toHaveBeenCalled();
  });
});
