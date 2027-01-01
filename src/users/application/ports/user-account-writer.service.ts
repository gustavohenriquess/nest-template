import { Inject, Injectable } from '@nestjs/common';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import type { UserAccountWriter } from '@/users/application/ports/user-account-writer.port';
import { PasswordPolicy } from '@/users/application/services/password-policy';
import { UserCredentialsChangedEvent } from '@/users/domain/events/user-credentials-changed.event';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';

@Injectable()
export class UserAccountWriterService implements UserAccountWriter {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
    private readonly passwordPolicy: PasswordPolicy,
  ) {}

  async hashNewPassword(id: string, password: string): Promise<string | null> {
    const user = await this.userRepository.findById(id);
    if (!user) return null;
    await this.passwordPolicy.assertAcceptable(password, {
      email: user.email,
      name: user.name,
    });
    return this.passwordHasher.hash(password);
  }

  // UserCredentialsChangedEvent revokes every session of the user, as in
  // UpdateUserUseCase; passwordSet also unlinks the social identities that
  // never proved the e-mail (RemoveUntrustedIdentitiesUseCase)
  async resetPassword(id: string, passwordHash: string): Promise<void> {
    await this.userRepository.update(id, { password: passwordHash });
    await this.eventPublisher.publish(
      new UserCredentialsChangedEvent(id, true),
    );
    await this.userRepository.markEmailVerified(id);
  }

  markEmailVerified(id: string): Promise<void> {
    return this.userRepository.markEmailVerified(id);
  }
}
