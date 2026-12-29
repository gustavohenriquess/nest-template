export const LOGIN_AUDIT_REPOSITORY = Symbol('LOGIN_AUDIT_REPOSITORY');

export type LoginAuditStatus = 'SUCCESS' | 'FAILED';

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
