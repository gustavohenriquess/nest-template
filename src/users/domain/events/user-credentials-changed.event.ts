import type { DomainEvent } from '@/core/events/event-publisher.port';

export const USER_CREDENTIALS_CHANGED_EVENT = 'users.user.credentials-changed';

/** The password changed or the user left ACTIVE: existing sessions must end. */
export class UserCredentialsChangedEvent implements DomainEvent {
  public readonly eventName = USER_CREDENTIALS_CHANGED_EVENT;

  constructor(
    public readonly userId: string,
    /** An admin set the password: the account becomes joinable by e-mail */
    public readonly passwordSet = false,
  ) {}
}
