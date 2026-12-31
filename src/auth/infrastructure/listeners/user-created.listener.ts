import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AccountEmailService } from '@/auth/application/services/account-email.service';
import {
  USER_CREATED_EVENT,
  UserCreatedEvent,
} from '@/users/domain/events/user-created.event';

@Injectable()
export class UserCreatedListener {
  constructor(private readonly accountEmail: AccountEmailService) {}

  // AccountEmailService never throws, so a failed e-mail does not fail the
  // user creation
  @OnEvent(USER_CREATED_EVENT)
  handle(event: UserCreatedEvent): Promise<void> {
    return this.accountEmail.send('EMAIL_VERIFICATION', {
      id: event.userId,
      email: event.email,
    });
  }
}
