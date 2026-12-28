import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { issueAuthTokens } from '@/auth/application/helpers/issue-auth-tokens.helper';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/core/auth/interfaces/blacklist.repository';
import { ForbiddenError, UnauthorizedError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { UserStatus } from '@/users/domain/user.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/user.repository';

const ACCESS_TOKEN_BLACKLIST_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectPinoLogger(RefreshTokenUseCase.name)
    private readonly logger: PinoLogger,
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
      this.logger.error('Invalid refresh token');
      throw new UnauthorizedError('Invalid refresh token');
    }

    if (storedToken.isRevoked) {
      const activeSessions = await this.sessionRepository.findActiveByUserId(
        storedToken.userId,
      );
      const jtisToBlacklist = Array.from(
        new Set([
          storedToken.jti,
          ...activeSessions.map((session) => session.currentJti),
        ]),
      );
      const blacklistExpiresAt = new Date(
        Date.now() + ACCESS_TOKEN_BLACKLIST_TTL_MS,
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
      this.logger.error(
        { userId: storedToken.userId, tokenId: storedToken.id.toString() },
        'Refresh token has been revoked',
      );
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    if (!storedToken.isValid) {
      this.logger.error(
        { userId: storedToken.userId, tokenId: storedToken.id.toString() },
        'Refresh token expired',
      );
      throw new UnauthorizedError('Refresh token expired');
    }

    const user = await this.userRepository.findWithRolesAndPermissions({
      id: storedToken.userId,
    });

    if (!user) {
      this.logger.error({ userId: storedToken.userId }, 'User not found');
      throw new UnauthorizedError('User not found');
    }

    if (user.status !== UserStatus.ACTIVE) {
      this.logger.error(
        { userId: user.id, status: user.status },
        'Inactive or pending user',
      );
      throw new ForbiddenError('Inactive or pending user');
    }

    const newJti = randomUUID();
    const existingSession = storedToken.sessionId
      ? await this.sessionRepository.findById(storedToken.sessionId)
      : null;

    if (storedToken.sessionId && !existingSession?.isActive) {
      this.logger.error(
        { userId: user.id, sessionId: storedToken.sessionId },
        'Session has been revoked or expired',
      );
      throw new UnauthorizedError('Session has been revoked or expired');
    }

    const sessionId = existingSession
      ? existingSession.id.toString()
      : (
          await this.sessionRepository.create({
            userId: user.id,
            currentJti: newJti,
            ipAddress: metadata?.ipAddress ?? null,
            userAgent: metadata?.userAgent ?? null,
            expiresAt: new Date(Date.now() + SESSION_TTL_MS),
          })
        ).id.toString();

    const {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = await issueAuthTokens({
      user,
      sessionId,
      jti: newJti,
      jwtService: this.jwtService,
      configService: this.configService,
      refreshTokenRepository: this.refreshTokenRepository,
      persistToken: async (newToken) => {
        const rotated = await this.refreshTokenRepository.rotate(
          storedToken.id.toString(),
          newToken,
        );
        if (!rotated) {
          this.logger.warn(
            {
              userId: storedToken.userId,
              tokenId: storedToken.id.toString(),
              jti: storedToken.jti,
            },
            'Concurrent refresh token rotation rejected',
          );
          this.logger.error(
            { userId: storedToken.userId, tokenId: storedToken.id.toString() },
            'Refresh token has been revoked',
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
