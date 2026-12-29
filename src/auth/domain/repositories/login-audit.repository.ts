export const LOGIN_AUDIT_REPOSITORY = Symbol('LOGIN_AUDIT_REPOSITORY');

export interface LoginAuditData {
  userId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  status: string;
  jti?: string | null;
  createdAt?: Date;
}

export interface LoginAuditRepository {
  logAttempt(data: LoginAuditData): Promise<void>;
}
