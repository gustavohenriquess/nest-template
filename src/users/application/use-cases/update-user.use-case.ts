import { Injectable, Inject } from '@nestjs/common';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import { NotFoundError, ConflictError } from '@/core/errors/domain.error';
import { Email, normalizeEmail } from '@/users/domain/value-objects/email';
import { UserCredentialsChangedEvent } from '@/users/domain/events/user-credentials-changed.event';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import { PasswordPolicy } from '@/users/application/services/password-policy';

export interface UpdateUserInput {
  name?: string;
  email?: string;
  password?: string;
  avatarUrl?: string | null;
  status?: `${UserStatus}`;
}

@Injectable()
export class UpdateUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
    private readonly passwordPolicy: PasswordPolicy,
    @InjectPinoLogger(UpdateUserUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, input: UpdateUserInput): Promise<User> {
    this.logger.info(
      { userId: id, updatedFields: Object.keys(input) },
      `Updating user with ID: ${id}`,
    );

    const user = await this.userRepository.findById(id);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    // Same address in another case is not a change
    const email =
      input.email === undefined ? undefined : normalizeEmail(input.email);
    if (email && email !== user.email) {
      // Checks only a new email, so a stored one that predates the check
      // does not block other edits
      Email.create(email);
      if (await this.userRepository.existsByEmail(email)) {
        throw new ConflictError('Email is already in use');
      }
    }

    // findById does not load the hash, so undefined keeps the stored password
    let hashedPassword: string | undefined;
    // An empty password is a change too, and the policy refuses it
    if (input.password !== undefined) {
      // Against the email and name the user will have after this update
      await this.passwordPolicy.assertAcceptable(input.password, {
        email: email ?? user.email,
        name: input.name ?? user.name,
      });
      hashedPassword = await this.passwordHasher.hash(input.password);
    }

    const updatedUser = await this.userRepository.update(id, {
      name: input.name ?? user.name,
      email: email ?? user.email,
      password: hashedPassword,
      avatarUrl:
        input.avatarUrl !== undefined ? input.avatarUrl : user.avatarUrl,
      status: (input.status as UserStatus) ?? user.status,
      // The new address has not been proven yet
      ...(email && email !== user.email && { emailVerifiedAt: null }),
    });

    // After the update, so the old password can no longer open a session
    // that would outlive the revocation
    if (
      hashedPassword ||
      (input.status !== undefined &&
        (input.status as UserStatus) !== UserStatus.ACTIVE)
    ) {
      await this.eventPublisher.publish(
        new UserCredentialsChangedEvent(id, !!hashedPassword),
      );
    }

    return updatedUser;
  }
}
