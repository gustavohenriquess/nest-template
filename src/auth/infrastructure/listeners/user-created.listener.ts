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

  // Not awaited: POST /users does not wait for the e-mail provider.
  // AccountEmailService never throws; it logs a failed send
  @OnEvent(USER_CREATED_EVENT)
  handle(event: UserCreatedEvent): void {
    void this.accountEmail.send('EMAIL_VERIFICATION', {
      id: event.userId,
      email: event.email,
    });
  }
}
