import type { DomainEvent } from '@/core/events/event-publisher.port';

export const USER_DELETED_EVENT = 'users.user.deleted';

export class UserDeletedEvent implements DomainEvent {
  public readonly eventName = USER_DELETED_EVENT;

  constructor(public readonly userId: string) {}
}
