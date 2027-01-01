import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { RemoveUntrustedIdentitiesUseCase } from '@/auth/application/use-cases/remove-untrusted-identities.use-case';
import {
  USER_CREDENTIALS_CHANGED_EVENT,
  UserCredentialsChangedEvent,
} from '@/users/domain/events/user-credentials-changed.event';

@Injectable()
export class UserCredentialsChangedListener {
  constructor(
    private readonly logoutAllUseCase: LogoutAllUseCase,
    private readonly removeUntrustedIdentities: RemoveUntrustedIdentitiesUseCase,
  ) {}

  // Errors are not suppressed: UpdateUserUseCase awaits this, so a failed
  // revocation fails the request and the same PATCH can be retried
  @OnEvent(USER_CREDENTIALS_CHANGED_EVENT, { suppressErrors: false })
  handle(event: UserCredentialsChangedEvent): Promise<void> {
    // A set password also unlinks the identities that never proved the
    // e-mail; it ends every session too
    if (event.passwordSet) {
      return this.removeUntrustedIdentities.execute(event.userId);
    }
    return this.logoutAllUseCase.execute({ userId: event.userId });
  }
}
