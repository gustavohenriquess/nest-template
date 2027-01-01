import { type Session } from '@/auth/domain/entities/session.entity';

export const SESSION_REPOSITORY = Symbol('SESSION_REPOSITORY');

export interface CreateSessionInput {
  id?: string;
  userId: string;
  currentJti: string;
  deviceName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: Date;
}

export interface SessionLimit {
  maxActiveSessions: number;
  // Expiry of the blacklist entries of the evicted sessions' access tokens
  revokedAccessExpiresAt: Date;
  // The hash the password login verified; unset for a social login, which
  // checks only that the user is still active
  verifiedPasswordHash?: string;
}

export interface CreatedWithinLimit {
  session: Session;
  evictedSessionIds: string[];
}

export interface UpdateSessionActivityInput {
  currentJti: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: Date;
  lastUsedAt?: Date;
}

export interface SessionRepository {
  create(input: CreateSessionInput): Promise<Session>;
  /**
   * Creates the session and, atomically per user, evicts the least recently
   * used active ones so at most maxActiveSessions stay active: their access
   * tokens are blacklisted and their refresh tokens and sessions revoked.
   * Concurrent logins of the same user never pass the limit.
   * Returns null, creating nothing, when the user is no longer active or,
   * given verifiedPasswordHash, the password changed since the login verified it: a session opened with the
   * old password would outlive the revocation of the credential change.
   */
  createWithinLimit(
    input: CreateSessionInput,
    limit: SessionLimit,
  ): Promise<CreatedWithinLimit | null>;
  findById(sessionId: string): Promise<Session | null>;
  findActiveByUserId(userId: string): Promise<Session[]>;
  updateActivity(
    sessionId: string,
    input: UpdateSessionActivityInput,
  ): Promise<void>;
  revoke(sessionId: string): Promise<void>;
  revokeByCurrentJti(jti: string): Promise<void>;
  revokeAllForUser(userId: string, exceptSessionId?: string): Promise<void>;
}
