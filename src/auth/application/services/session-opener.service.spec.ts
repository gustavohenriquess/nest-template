import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import type { SessionRepository } from '@/auth/domain/repositories';
import type { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import { SessionOpenerService } from './session-opener.service';

const user = User.create(
  { name: 'Ana', email: 'ana@gmail.com', status: UserStatus.ACTIVE },
  new UniqueEntityId('user-1'),
);
const tokens = {
  accessToken: 'at',
  refreshToken: 'rt',
  accessTokenExpiresAt: new Date(),
  refreshTokenExpiresAt: new Date(),
};
const metadata = { deviceName: 'Phone', ipAddress: '1.2.3.4', userAgent: 'UA' };

describe('SessionOpenerService', () => {
  const sessionRepository = { createWithinLimit: vi.fn() };
  const tokenIssuer = { issue: vi.fn() };
  const flags: Record<string, unknown> = {};
  const publisher = { publish: vi.fn() };
  const logger = { info: vi.fn(), error: vi.fn() };
  const opener = new SessionOpenerService(
    sessionRepository as unknown as SessionRepository,
    tokenIssuer as unknown as TokenIssuerService,
    { get: (key: string) => flags[key] } as unknown as ConfigService,
    publisher,
    logger as unknown as PinoLogger,
    { accessTokenMs: 900_000, refreshTokenMs: 86_400_000 },
  );
  const session = { id: new UniqueEntityId('session-1') };

  beforeEach(() => {
    vi.clearAllMocks();
    delete flags.AUTH_MAX_ACTIVE_SESSIONS;
    publisher.publish.mockResolvedValue(undefined);
    tokenIssuer.issue.mockResolvedValue(tokens);
  });

  it('should open a session within the default limit, issue its tokens and audit SUCCESS', async () => {
    sessionRepository.createWithinLimit.mockResolvedValue({
      session,
      evictedSessionIds: [],
    });

    await expect(opener.open(user, metadata)).resolves.toEqual(tokens);

    const [input, limit] = sessionRepository.createWithinLimit.mock
      .calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(input).toMatchObject({
      userId: 'user-1',
      deviceName: 'Phone',
      ipAddress: '1.2.3.4',
      userAgent: 'UA',
    });
    expect(limit).toMatchObject({
      maxActiveSessions: 5,
      verifiedPasswordHash: undefined,
    });
    const { jti } = tokenIssuer.issue.mock.calls[0][0] as { jti: string };
    expect(tokenIssuer.issue).toHaveBeenCalledWith({
      user,
      sessionId: 'session-1',
      jti: input.currentJti,
    });
    expect(publisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'SUCCESS', userId: 'user-1', jti }),
    );
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('should log the sessions evicted by AUTH_MAX_ACTIVE_SESSIONS, without metadata', async () => {
    flags.AUTH_MAX_ACTIVE_SESSIONS = 2;
    sessionRepository.createWithinLimit.mockResolvedValue({
      session,
      evictedSessionIds: ['old-1'],
    });

    await opener.open(user);

    expect(sessionRepository.createWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceName: null,
        ipAddress: null,
        userAgent: null,
      }),
      expect.objectContaining({ maxActiveSessions: 2 }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      { userId: 'user-1', evictedCount: 1, maxActiveSessions: 2 },
      'Evicted oldest active sessions due to AUTH_MAX_ACTIVE_SESSIONS limit',
    );
  });

  it('should open nothing when the user is no longer active', async () => {
    sessionRepository.createWithinLimit.mockResolvedValue(null);

    await expect(opener.open(user, metadata)).resolves.toBeNull();
    expect(tokenIssuer.issue).not.toHaveBeenCalled();
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('should log a failed audit publish without failing the login', async () => {
    publisher.publish.mockRejectedValue(new Error('bus down'));

    opener.audit('FAILED', null, null);

    await vi.waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith(
        { err: expect.any(Error) as Error },
        'Failed to publish login event',
      ),
    );
    expect(publisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'FAILED',
        userId: null,
        ipAddress: null,
        userAgent: null,
      }),
    );
  });
});
