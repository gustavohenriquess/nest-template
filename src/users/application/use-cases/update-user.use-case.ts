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
import { Email } from '@/users/domain/value-objects/email';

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

    if (input.email && input.email !== user.email) {
      // Checks only a new email, so a stored one that predates the check
      // does not block other edits
      Email.create(input.email);
      if (await this.userRepository.existsByEmail(input.email)) {
        throw new ConflictError('Email is already in use');
      }
    }

    // findById does not load the hash, so undefined keeps the stored password
    const hashedPassword = input.password
      ? await this.passwordHasher.hash(input.password)
      : undefined;

    const updatedUser = await this.userRepository.update(id, {
      name: input.name ?? user.name,
      email: input.email ?? user.email,
      password: hashedPassword,
      avatarUrl:
        input.avatarUrl !== undefined ? input.avatarUrl : user.avatarUrl,
      status: (input.status as UserStatus) ?? user.status,
    });

    return updatedUser;
  }
}
