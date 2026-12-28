import { Injectable, Inject } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';
import {
  USER_DELETED_EVENT,
  type UserDeletedEvent,
} from '../../domain/events/user-deleted.event';
import { EntityNotFoundError } from '@/core/errors/domain.error';

@Injectable()
export class DeleteUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async execute(id: string): Promise<void> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new EntityNotFoundError('User not found');
    }

    // Auth revokes the sessions before the delete: if that fails, the user
    // still exists and the call can be retried
    const event: UserDeletedEvent = { userId: id };
    await this.eventEmitter.emitAsync(USER_DELETED_EVENT, event);
    await this.userRepository.delete(id);
  }
}
