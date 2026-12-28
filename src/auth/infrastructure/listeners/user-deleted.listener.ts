import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import {
  USER_DELETED_EVENT,
  type UserDeletedEvent,
} from '@/users/domain/events/user-deleted.event';

@Injectable()
export class UserDeletedListener {
  constructor(private readonly logoutAllUseCase: LogoutAllUseCase) {}

  // Errors are not suppressed: DeleteUserUseCase awaits this through emitAsync,
  // so a failed revocation aborts the delete and the call can be retried
  @OnEvent(USER_DELETED_EVENT, { suppressErrors: false })
  handle(event: UserDeletedEvent): Promise<void> {
    return this.logoutAllUseCase.execute({ userId: event.userId });
  }
}
