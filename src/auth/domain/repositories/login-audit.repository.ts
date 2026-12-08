import { LoginAuditProps } from '@/auth/domain/entities/login-audit.entity';

export const LOGIN_AUDIT_REPOSITORY = Symbol('LOGIN_AUDIT_REPOSITORY');

export interface LoginAuditData extends Partial<LoginAuditProps> {
  status: string;
}

export interface LoginAuditRepository {
  logAttempt(data: LoginAuditData): Promise<void>;
}
