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
import { EntityNotFoundError } from '@/core/errors/domain.error';
import { ACCESS_TOKEN_TTL_MS } from '@/auth/domain/auth-token-ttl';

@Injectable()
export class RevokeSessionUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
  ) {}

  async execute(userId: string, sessionId: string): Promise<void> {
    const session = await this.sessionRepository.findById(sessionId);

    if (!session || !session.isActive || session.userId !== userId) {
      throw new EntityNotFoundError('Session not found');
    }

    const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
    // The session key also covers access tokens from earlier refreshes
    await this.blacklistRepository.revokeMany([
      { jti: session.currentJti, expiresAt },
      { jti: sessionRevocationKey(sessionId), expiresAt },
    ]);
    await this.refreshTokenRepository.revokeBySessionId(sessionId);
    await this.sessionRepository.revoke(sessionId);
  }
}
