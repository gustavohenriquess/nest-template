import type { DomainEvent } from '@/core/events/event-publisher.port';

export const USER_CREDENTIALS_CHANGED_EVENT = 'users.user.credentials-changed';

/** The password changed or the user left ACTIVE: existing sessions must end. */
export class UserCredentialsChangedEvent implements DomainEvent {
  public readonly eventName = USER_CREDENTIALS_CHANGED_EVENT;

  constructor(
    public readonly userId: string,
    /**
     * A new password was set (by an admin or a password reset): the account
     * becomes joinable by e-mail
     */
    public readonly passwordSet = false,
  ) {}
}
