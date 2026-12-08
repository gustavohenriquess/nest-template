import { RefreshToken } from '@/auth/domain/entities/refresh-token.entity';

export const REFRESH_TOKEN_REPOSITORY = Symbol('REFRESH_TOKEN_REPOSITORY');

export interface RefreshTokenRepository {
  create(userId: string, jti: string, expiresAt: Date): Promise<string>;
  findByToken(token: string): Promise<RefreshToken | null>;
  revoke(tokenId: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
  cleanupExpired(): Promise<number>;
}
