import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';

export const REFRESH_TOKEN_REPOSITORY = Symbol('REFRESH_TOKEN_REPOSITORY');

export interface RefreshTokenRotationInput {
  tokenHash: string;
  userId: string;
  jti: string;
  expiresAt: Date;
}

export interface RefreshTokenRepository {
  create(
    tokenHash: string,
    userId: string,
    jti: string,
    expiresAt: Date,
  ): Promise<void>;
  findByToken(tokenHash: string): Promise<RefreshToken | null>;
  rotate(
    oldTokenId: string,
    newToken: RefreshTokenRotationInput,
  ): Promise<boolean>;
  revoke(tokenId: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
}
