import { Injectable, Inject } from '@nestjs/common';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import { UserDeletedEvent } from '@/users/domain/events/user-deleted.event';
import { NotFoundError } from '@/core/errors/domain.error';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';

@Injectable()
export class DeleteUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
  ) {}

  async execute(id: string): Promise<void> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    // Auth revokes the sessions before the delete: if that fails, the user
    // still exists and the call can be retried
    await this.eventPublisher.publish(new UserDeletedEvent(id));
    await this.userRepository.delete(id);
  }
}
