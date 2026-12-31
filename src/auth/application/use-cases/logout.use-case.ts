import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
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
import { UnauthorizedError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import {
  ACCESS_TOKEN_CODEC,
  type AccessTokenCodec,
} from '@/auth/application/ports/access-token-codec.port';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';

export interface LogoutInput {
  sub?: string;
  sid?: string;
  jti?: string;
  exp?: number;
  accessToken?: string;
  refreshToken?: string;
}

interface VerifiedJwtClaims {
  sub?: string;
  sid?: string;
  jti: string;
  exp?: number;
}

@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(ACCESS_TOKEN_CODEC)
    private readonly accessTokenCodec: AccessTokenCodec,
    @InjectPinoLogger(LogoutUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
  ) {}

  private async resolveJwtClaims(
    input: LogoutInput,
  ): Promise<VerifiedJwtClaims | null> {
    if (input.jti) {
      return {
        sub: input.sub,
        sid: input.sid,
        jti: input.jti,
        exp: input.exp,
      };
    }

    if (!input.accessToken) {
      return null;
    }

    try {
      const payload = this.accessTokenCodec.verify(input.accessToken);
      if (typeof payload.jti !== 'string') {
        return null;
      }

      const isRevoked = await this.blacklistRepository.isRevoked(
        payload.jti,
        typeof payload.sid === 'string' ? payload.sid : undefined,
      );
      if (isRevoked) {
        return null;
      }

      return {
        sub: typeof payload.sub === 'string' ? payload.sub : undefined,
        sid: typeof payload.sid === 'string' ? payload.sid : undefined,
        jti: payload.jti,
        exp: typeof payload.exp === 'number' ? payload.exp : undefined,
      };
    } catch {
      return null;
    }
  }

  async execute(input: LogoutInput): Promise<void> {
    const jwtClaims = await this.resolveJwtClaims(input);

    const storedToken = input.refreshToken
      ? await this.refreshTokenRepository.findByToken(
          hashOpaqueToken(input.refreshToken),
        )
      : null;

    let effectiveToken = storedToken;
    if (jwtClaims?.sub && storedToken && storedToken.userId !== jwtClaims.sub) {
      this.logger.warn(
        {
          userId: jwtClaims.sub,
          targetUserId: storedToken.userId,
          tokenId: storedToken.id.toString(),
        },
        'Ignored cross-user refresh token during logout',
      );
      effectiveToken = null;
    }

    if (!jwtClaims && !effectiveToken) {
      this.logger.warn(
        {
          hasAccessToken: Boolean(input.jti || input.accessToken),
          hasRefreshToken: Boolean(input.refreshToken),
        },
        'Logout rejected: no valid session or refresh token',
      );
      throw new UnauthorizedError('No valid session or refresh token provided');
    }

    const fallbackExpiresAt = new Date(
      Date.now() + this.tokenTtl.accessTokenMs,
    );
    const blacklistEntries = new Map<string, Date>();

    if (jwtClaims) {
      const expiresAt =
        typeof jwtClaims.exp === 'number'
          ? new Date(jwtClaims.exp * 1000)
          : fallbackExpiresAt;
      blacklistEntries.set(jwtClaims.jti, expiresAt);
    }

    if (effectiveToken) {
      if (!blacklistEntries.has(effectiveToken.jti)) {
        blacklistEntries.set(effectiveToken.jti, fallbackExpiresAt);
      }

      if (effectiveToken.sessionId) {
        const session = await this.sessionRepository.findById(
          effectiveToken.sessionId,
        );
        if (session && !blacklistEntries.has(session.currentJti)) {
          blacklistEntries.set(session.currentJti, fallbackExpiresAt);
        }
      }
    }

    const targetSessionId = jwtClaims?.sid ?? effectiveToken?.sessionId ?? null;
    const revokedJtiCount = blacklistEntries.size;
    // Also revokes the session's older access tokens (earlier refreshes)
    if (targetSessionId) {
      blacklistEntries.set(
        sessionRevocationKey(targetSessionId),
        fallbackExpiresAt,
      );
    }

    await this.blacklistRepository.revokeMany(
      Array.from(blacklistEntries.entries()).map(([jti, expiresAt]) => ({
        jti,
        expiresAt,
      })),
    );

    if (targetSessionId) {
      await this.refreshTokenRepository.revokeBySessionId(targetSessionId);
      await this.sessionRepository.revoke(targetSessionId);
    } else {
      if (jwtClaims) {
        await this.refreshTokenRepository.revokeByJti(jwtClaims.jti);
        await this.sessionRepository.revokeByCurrentJti(jwtClaims.jti);
      }

      if (effectiveToken) {
        await this.refreshTokenRepository.revoke(effectiveToken.id.toString());
        await this.refreshTokenRepository.revokeByJti(effectiveToken.jti);
        await this.sessionRepository.revokeByCurrentJti(effectiveToken.jti);
      }
    }

    // Audit trail: ids only, never the raw tokens
    this.logger.info(
      {
        userId: jwtClaims?.sub ?? effectiveToken?.userId,
        sessionId: targetSessionId ?? undefined,
        jti: jwtClaims?.jti ?? effectiveToken?.jti,
        revokedJtiCount,
      },
      'User logged out',
    );
  }
}
