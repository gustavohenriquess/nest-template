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
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';

export interface LogoutAllInput {
  userId: string;
  currentSid?: string;
  currentJti?: string;
  currentExp?: number;
  exceptCurrent?: boolean;
}

@Injectable()
export class LogoutAllUseCase {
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

  async execute(input: LogoutAllInput): Promise<void> {
    const activeSessions = await this.sessionRepository.findActiveByUserId(
      input.userId,
    );

    const exceptSessionId = input.exceptCurrent ? input.currentSid : undefined;
    const targetSessions = exceptSessionId
      ? activeSessions.filter(
          (session) => session.id.toString() !== exceptSessionId,
        )
      : activeSessions;

    const fallbackExpiresAt = new Date(
      Date.now() + this.tokenTtl.accessTokenMs,
    );
    const blacklistEntries = new Map<string, Date>();

    for (const session of targetSessions) {
      blacklistEntries.set(session.currentJti, fallbackExpiresAt);
      // Also access tokens from the session's earlier refreshes
      blacklistEntries.set(
        sessionRevocationKey(session.id.toString()),
        fallbackExpiresAt,
      );
    }

    if (!input.exceptCurrent && input.currentJti) {
      const expiresAt =
        typeof input.currentExp === 'number'
          ? new Date(input.currentExp * 1000)
          : fallbackExpiresAt;
      blacklistEntries.set(input.currentJti, expiresAt);
    }

    await this.blacklistRepository.revokeMany(
      Array.from(blacklistEntries.entries()).map(([jti, expiresAt]) => ({
        jti,
        expiresAt,
      })),
    );
    await this.refreshTokenRepository.revokeAllForUser(
      input.userId,
      exceptSessionId,
    );
    await this.sessionRepository.revokeAllForUser(
      input.userId,
      exceptSessionId,
    );
  }
}
