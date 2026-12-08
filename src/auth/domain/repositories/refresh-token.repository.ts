import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';

export const REFRESH_TOKEN_REPOSITORY = Symbol('REFRESH_TOKEN_REPOSITORY');

export interface RefreshTokenRepository {
  create(
    tokenHash: string,
    userId: string,
    jti: string,
    expiresAt: Date,
  ): Promise<void>;
  findByToken(tokenHash: string): Promise<RefreshToken | null>;
  revoke(tokenId: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
}
