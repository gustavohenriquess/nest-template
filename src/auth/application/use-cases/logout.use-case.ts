import { Inject, Injectable } from '@nestjs/common';
import {
  BLACKLIST_REPOSITORY,
  type BlacklistRepository,
} from '@/core/auth/interfaces/blacklist.repository';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
} from '@/auth/domain/repositories';
import { hashOpaqueToken } from '@/core/utils/opaque-token.helper';

const ACCESS_TOKEN_FALLBACK_TTL_MS = 15 * 60 * 1000;

export interface LogoutInput {
  jti?: string;
  exp?: number;
  refreshToken?: string;
}

@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(BLACKLIST_REPOSITORY)
    private readonly blacklistRepository: BlacklistRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY)
    private readonly refreshTokenRepository: RefreshTokenRepository,
  ) {}

  async execute(input: LogoutInput): Promise<void> {
    if (input.jti) {
      const expiresAt =
        typeof input.exp === 'number'
          ? new Date(input.exp * 1000)
          : new Date(Date.now() + ACCESS_TOKEN_FALLBACK_TTL_MS);

      await this.blacklistRepository.revoke(input.jti, expiresAt);
    }

    if (input.refreshToken) {
      const tokenHash = hashOpaqueToken(input.refreshToken);
      const storedToken =
        await this.refreshTokenRepository.findByToken(tokenHash);

      if (storedToken && !storedToken.isRevoked) {
        await this.refreshTokenRepository.revoke(storedToken.id.toString());
      }
    }
  }
}
