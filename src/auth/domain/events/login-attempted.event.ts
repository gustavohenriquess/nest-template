import type { DomainEvent } from '@/core/events/event-publisher.port';
import type { LoginAuditStatus } from '@/auth/domain/repositories/login-audit.repository';

export const LOGIN_ATTEMPTED_EVENT = 'auth.login.attempted';

export interface LoginAttemptedEventProps {
  userId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  status: LoginAuditStatus;
  jti?: string | null;
}

export class LoginAttemptedEvent implements DomainEvent {
  public readonly eventName = LOGIN_ATTEMPTED_EVENT;
  public readonly userId: string | null;
  public readonly ipAddress: string | null;
  public readonly userAgent: string | null;
  public readonly status: LoginAuditStatus;
  public readonly jti: string | null;

  constructor(props: LoginAttemptedEventProps) {
    this.userId = props.userId ?? null;
    this.ipAddress = props.ipAddress ?? null;
    this.userAgent = props.userAgent ?? null;
    this.status = props.status;
    this.jti = props.jti ?? null;
  }
}
