import { type RefreshToken } from '@/auth/domain/entities/refresh-token.entity';

export const REFRESH_TOKEN_REPOSITORY = Symbol('REFRESH_TOKEN_REPOSITORY');

export interface RefreshTokenRotationInput {
  tokenHash: string;
  userId: string;
  sessionId: string | null;
  jti: string;
  expiresAt: Date;
}

export interface RefreshTokenRepository {
  create(
    tokenHash: string,
    userId: string,
    jti: string,
    expiresAt: Date,
    sessionId: string | null,
  ): Promise<void>;
  findByToken(tokenHash: string): Promise<RefreshToken | null>;
  rotate(
    oldTokenId: string,
    newToken: RefreshTokenRotationInput,
  ): Promise<boolean>;
  // Issues a new token in the same session for a token rotated at or after
  // rotatedSince, if that session is still active, and consumes the old
  // token's tolerance (one extra pair). Never revokes the family.
  issueWithinReuseInterval(
    rotatedTokenId: string,
    newToken: RefreshTokenRotationInput & { sessionId: string },
    rotatedSince: Date,
  ): Promise<boolean>;
  revoke(tokenId: string): Promise<void>;
  revokeByJti(jti: string): Promise<void>;
  revokeBySessionId(sessionId: string): Promise<void>;
  revokeBySessionIds(sessionIds: string[]): Promise<void>;
  revokeAllForUser(userId: string, exceptSessionId?: string): Promise<void>;
}
