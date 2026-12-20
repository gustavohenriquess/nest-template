import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { issueAuthTokens } from '@/auth/application/helpers/issue-auth-tokens.helper';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '@/auth/domain/repositories';
import { ForbiddenError, UnauthorizedError } from '@/core/errors/domain.error';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';
import { UserStatus } from '@/users/domain/user.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/user.repository';

@Injectable()
export class RefreshTokenUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectPinoLogger(RefreshTokenUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(rawRefreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    accessTokenExpiresAt: Date;
    refreshTokenExpiresAt: Date;
  }> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const storedToken =
      await this.refreshTokenRepository.findByToken(tokenHash);

    if (!storedToken) {
      throw new UnauthorizedError('Invalid refresh token', this.logger);
    }

    if (storedToken.isRevoked) {
      this.logger.warn(
        {
          userId: storedToken.userId,
          tokenId: storedToken.id.toString(),
          jti: storedToken.jti,
        },
        'Refresh token reuse detected — revoking all active tokens for user',
      );
      await this.refreshTokenRepository.revokeAllForUser(storedToken.userId);
      throw new UnauthorizedError(
        'Refresh token has been revoked',
        this.logger,
      );
    }

    if (!storedToken.isValid) {
      throw new UnauthorizedError('Refresh token expired', this.logger);
    }

    const user = await this.userRepository.findWithRolesAndPermissions({
      id: storedToken.userId,
    });

    if (!user) {
      throw new UnauthorizedError('User not found', this.logger);
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenError('Inactive or pending user', this.logger);
    }

    const {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = await issueAuthTokens({
      user,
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
          throw new UnauthorizedError(
            'Refresh token has been revoked',
            this.logger,
          );
        }
      },
    });

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    };
  }
}
