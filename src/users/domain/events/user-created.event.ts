import type { DomainEvent } from '@/core/events/event-publisher.port';

export const USER_CREATED_EVENT = 'users.user.created';

export class UserCreatedEvent implements DomainEvent {
  public readonly eventName = USER_CREATED_EVENT;

  constructor(
    public readonly userId: string,
    public readonly email: string,
  ) {}
}
