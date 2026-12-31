import { Inject, Injectable } from '@nestjs/common';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
  sessionRevocationKey,
} from '@/auth/domain/repositories/blacklist.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import { NotFoundError } from '@/core/errors/domain.error';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';

@Injectable()
export class RevokeSessionUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
  ) {}

  async execute(userId: string, sessionId: string): Promise<void> {
    const session = await this.sessionRepository.findById(sessionId);

    if (!session || !session.isActive || session.userId !== userId) {
      throw new NotFoundError('Session not found');
    }

    const expiresAt = new Date(Date.now() + this.tokenTtl.accessTokenMs);
    // The session key also covers access tokens from earlier refreshes
    await this.blacklistRepository.revokeMany([
      { jti: session.currentJti, expiresAt },
      { jti: sessionRevocationKey(sessionId), expiresAt },
    ]);
    await this.refreshTokenRepository.revokeBySessionId(sessionId);
    await this.sessionRepository.revoke(sessionId);
  }
}
