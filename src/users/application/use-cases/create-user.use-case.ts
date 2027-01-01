import { Injectable, Inject } from '@nestjs/common';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import { ConflictError } from '@/core/errors/domain.error';
import { normalizeEmail } from '@/users/domain/value-objects/email';
import { UserCreatedEvent } from '@/users/domain/events/user-created.event';
import {
  EVENT_PUBLISHER,
  type EventPublisher,
} from '@/core/events/event-publisher.port';
import { PasswordPolicy } from '@/users/application/services/password-policy';

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  avatarUrl?: string | null;
}

@Injectable()
export class CreateUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(EVENT_PUBLISHER)
    private readonly eventPublisher: EventPublisher,
    private readonly passwordPolicy: PasswordPolicy,
  ) {}

  async execute(input: CreateUserInput): Promise<User> {
    // User.create stores it normalized too
    if (await this.userRepository.existsByEmail(normalizeEmail(input.email))) {
      throw new ConflictError('Email is already in use');
    }

    await this.passwordPolicy.assertAcceptable(input.password, input);
    const hashedPassword = await this.passwordHasher.hash(input.password);

    const user = User.create({
      name: input.name,
      email: input.email,
      password: hashedPassword,
      avatarUrl: input.avatarUrl ?? null,
      status: UserStatus.PENDING,
    });

    const createdUser = await this.userRepository.create(user);

    await this.eventPublisher.publish(
      new UserCreatedEvent(createdUser.id.toString(), createdUser.email),
    );

    return createdUser;
  }
}
