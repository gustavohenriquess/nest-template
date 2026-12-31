export const LOGIN_AUDIT_REPOSITORY = Symbol('LOGIN_AUDIT_REPOSITORY');

// LOCKED: refused because the account was locked by repeated failures
export type LoginAuditStatus = 'SUCCESS' | 'FAILED' | 'LOCKED';

export interface LoginAuditData {
  userId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  status: LoginAuditStatus;
  jti?: string | null;
  createdAt?: Date;
}

export interface LoginAuditRepository {
  logAttempt(data: LoginAuditData): Promise<void>;
}
