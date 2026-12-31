import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TokenIssuerService } from '@/auth/application/services/token-issuer.service';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
  sessionRevocationKey,
} from '@/auth/domain/repositories/blacklist.repository';
import { ForbiddenError, UnauthorizedError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import {
  USER_AUTH_READER,
  type UserAuthReader,
} from '@/users/application/ports/user-auth-reader.port';
import {
  AUTH_TOKEN_TTL,
  type AuthTokenTtl,
} from '@/auth/domain/auth-token-ttl';

export interface RefreshMetadata {
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class RefreshTokenUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    @Inject(USER_AUTH_READER)
    private readonly userReader: UserAuthReader,
    private readonly tokenIssuer: TokenIssuerService,
    private readonly configService: ConfigService,
    @InjectPinoLogger(RefreshTokenUseCase.name)
    private readonly logger: PinoLogger,
    @Inject(AUTH_TOKEN_TTL)
    private readonly tokenTtl: AuthTokenTtl,
  ) {}

  async execute(
    rawRefreshToken: string,
    metadata?: RefreshMetadata,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: Date;
    refreshTokenExpiresAt: Date;
  }> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const storedToken =
      await this.refreshTokenRepository.findByToken(tokenHash);

    if (!storedToken) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    // Reuse interval (parallel tabs): a token revoked by rotation less than
    // AUTH_REFRESH_REUSE_INTERVAL_SECONDS ago gets a new pair in the same
    // session instead of revoking the family. The window counts from the
    // rotation; tokens revoked by logout have no rotatedAt.
    const reuseIntervalMs =
      (this.configService.get<number>('AUTH_REFRESH_REUSE_INTERVAL_SECONDS') ??
        20) * 1000;
    const rotatedSince = new Date(Date.now() - reuseIntervalMs);
    const reuseSessionId = reuseIntervalMs > 0 ? storedToken.sessionId : null;
    const withinReuseInterval =
      storedToken.isRevoked &&
      reuseSessionId !== null &&
      storedToken.rotatedAt !== null &&
      storedToken.rotatedAt >= rotatedSince;

    if (storedToken.isRevoked && !withinReuseInterval) {
      // Logout, a password change, a deactivation or an eviction revoked the
      // session with its tokens: the family is already dead, so a replay only
      // gets 401. Revoking every session here would let whoever holds an old
      // token log the user out of the sessions opened after it
      const tokenSession = storedToken.sessionId
        ? await this.sessionRepository.findById(storedToken.sessionId)
        : null;
      if (storedToken.sessionId && !tokenSession?.isActive) {
        // warn: an old token replayed is still a sign of compromise
        this.logger.warn(
          {
            userId: storedToken.userId,
            tokenId: storedToken.id.toString(),
            sessionId: storedToken.sessionId,
          },
          'Revoked refresh token of a revoked session presented; no reuse cascade',
        );
        throw new UnauthorizedError('Refresh token has been revoked');
      }

      const activeSessions = await this.sessionRepository.findActiveByUserId(
        storedToken.userId,
      );
      const jtisToBlacklist = Array.from(
        new Set([
          storedToken.jti,
          ...activeSessions.flatMap((session) => [
            session.currentJti,
            sessionRevocationKey(session.id.toString()),
          ]),
        ]),
      );
      const blacklistExpiresAt = new Date(
        Date.now() + this.tokenTtl.accessTokenMs,
      );

      await this.blacklistRepository.revokeMany(
        jtisToBlacklist.map((jti) => ({ jti, expiresAt: blacklistExpiresAt })),
      );
      await this.refreshTokenRepository.revokeAllForUser(storedToken.userId);
      await this.sessionRepository.revokeAllForUser(storedToken.userId);

      this.logger.warn(
        {
          userId: storedToken.userId,
          tokenId: storedToken.id.toString(),
          jti: storedToken.jti,
          revokedSessionCount: activeSessions.length,
        },
        'Refresh token reuse detected — revoking all active sessions and tokens for user',
      );
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    if (storedToken.expiresAt <= new Date()) {
      throw new UnauthorizedError('Refresh token expired');
    }

    const user = await this.userReader.findForRefresh(storedToken.userId);

    if (!user) {
      throw new UnauthorizedError('User not found');
    }

    if (!user.isActive) {
      throw new ForbiddenError('Inactive or pending user');
    }

    const newJti = randomUUID();
    const existingSession = storedToken.sessionId
      ? await this.sessionRepository.findById(storedToken.sessionId)
      : null;

    if (storedToken.sessionId && !existingSession?.isActive) {
      throw new UnauthorizedError('Session has been revoked or expired');
    }

    const sessionId = existingSession
      ? existingSession.id.toString()
      : (
          await this.sessionRepository.create({
            userId: user.id.toString(),
            currentJti: newJti,
            ipAddress: metadata?.ipAddress ?? null,
            userAgent: metadata?.userAgent ?? null,
            expiresAt: new Date(Date.now() + this.tokenTtl.refreshTokenMs),
          })
        ).id.toString();

    const {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = await this.tokenIssuer.issue({
      user,
      sessionId,
      jti: newJti,
      persistToken: async (newToken) => {
        const tokenId = storedToken.id.toString();
        // rotate() also fails when a parallel request rotated this token
        // after we read it: that case gets the reuse interval too
        let persisted =
          !storedToken.isRevoked &&
          (await this.refreshTokenRepository.rotate(tokenId, newToken));
        if (!persisted && reuseSessionId !== null) {
          // Rechecks the window and the session atomically
          persisted =
            await this.refreshTokenRepository.issueWithinReuseInterval(
              tokenId,
              { ...newToken, sessionId: reuseSessionId },
              rotatedSince,
            );
          if (persisted) {
            this.logger.info(
              {
                userId: storedToken.userId,
                tokenId,
                sessionId: reuseSessionId,
              },
              'Refresh token reused within the reuse interval; issued a new pair for the same session',
            );
          }
        }
        if (!persisted) {
          this.logger.warn(
            {
              userId: storedToken.userId,
              tokenId: storedToken.id.toString(),
              jti: storedToken.jti,
            },
            'Concurrent refresh token rotation rejected',
          );
          throw new UnauthorizedError('Refresh token has been revoked');
        }
      },
    });

    if (existingSession) {
      await this.sessionRepository.updateActivity(sessionId, {
        currentJti: newJti,
        ipAddress: metadata?.ipAddress ?? existingSession.ipAddress,
        userAgent: metadata?.userAgent ?? existingSession.userAgent,
        expiresAt: refreshTokenExpiresAt,
      });
    }

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
