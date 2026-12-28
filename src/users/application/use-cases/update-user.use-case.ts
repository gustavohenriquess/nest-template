import { Injectable, Inject } from '@nestjs/common';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '../../domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';
import { User, UserStatus } from '../../domain/user.entity';
import { EntityNotFoundError, ConflictError } from '@/core/errors/domain.error';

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
      this.logger.error({ userId: id }, 'User not found');
      throw new EntityNotFoundError('User not found');
    }

    if (input.email && input.email !== user.email) {
      if (await this.userRepository.existsByEmail(input.email)) {
        this.logger.error({ userId: id }, 'Email is already in use');
        throw new ConflictError('Email is already in use');
      }
    }

    let hashedPassword = user.password;
    if (input.password) {
      hashedPassword = await this.passwordHasher.hash(input.password);
    }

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
