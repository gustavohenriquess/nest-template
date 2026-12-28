import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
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
import { EntityNotFoundError } from '@/core/errors/domain.error';

const ACCESS_TOKEN_BLACKLIST_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class RevokeSessionUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    @InjectPinoLogger(RevokeSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(userId: string, sessionId: string): Promise<void> {
    const session = await this.sessionRepository.findById(sessionId);

    if (!session || !session.isActive || session.userId !== userId) {
      this.logger.error({ userId, sessionId }, 'Session not found');
      throw new EntityNotFoundError('Session not found');
    }

    await this.blacklistRepository.revoke(
      session.currentJti,
      new Date(Date.now() + ACCESS_TOKEN_BLACKLIST_TTL_MS),
    );
    await this.refreshTokenRepository.revokeBySessionId(sessionId);
    await this.sessionRepository.revoke(sessionId);
  }
}
