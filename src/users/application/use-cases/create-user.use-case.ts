import { Injectable, Inject } from '@nestjs/common';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '../../domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';
import { User, UserStatus } from '../../domain/user.entity';
import { ConflictError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
}

@Injectable()
export class CreateUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @InjectPinoLogger(CreateUserUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: CreateUserInput): Promise<User> {
    if (await this.userRepository.existsByEmail(input.email)) {
      this.logger.error('Email is already in use');
      throw new ConflictError('Email is already in use');
    }

    const hashedPassword = await this.passwordHasher.hash(input.password);

    const user = new User({
      name: input.name,
      email: input.email,
      password: hashedPassword,
      status: UserStatus.PENDING,
    });

    const createdUser = await this.userRepository.create(user);

    return createdUser;
  }
}
