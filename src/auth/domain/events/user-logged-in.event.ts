import type { DomainEvent } from '@/core/events/event-publisher.port';

export const USER_LOGGED_IN_EVENT = 'auth.user.logged_in';

export type LoginAuditStatus = 'SUCCESS' | 'FAILED';

export interface UserLoggedInEventProps {
  userId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  status: LoginAuditStatus;
  jti?: string | null;
}

export class UserLoggedInEvent implements DomainEvent {
  public readonly eventName = USER_LOGGED_IN_EVENT;
  public readonly userId: string | null;
  public readonly ipAddress: string | null;
  public readonly userAgent: string | null;
  public readonly status: LoginAuditStatus;
  public readonly jti: string | null;

  constructor(props: UserLoggedInEventProps) {
    this.userId = props.userId ?? null;
    this.ipAddress = props.ipAddress ?? null;
    this.userAgent = props.userAgent ?? null;
    this.status = props.status;
    this.jti = props.jti ?? null;
  }
}
