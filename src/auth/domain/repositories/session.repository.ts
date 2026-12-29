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

export interface UpdateSessionActivityInput {
  currentJti: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: Date;
  lastUsedAt?: Date;
}

export interface SessionRepository {
  create(input: CreateSessionInput): Promise<Session>;
  findById(sessionId: string): Promise<Session | null>;
  findActiveByUserId(userId: string): Promise<Session[]>;
  updateActivity(
    sessionId: string,
    input: UpdateSessionActivityInput,
  ): Promise<void>;
  revoke(sessionId: string): Promise<void>;
  revokeByCurrentJti(jti: string): Promise<void>;
  revokeMany(sessionIds: string[]): Promise<void>;
  revokeAllForUser(userId: string, exceptSessionId?: string): Promise<void>;
}
