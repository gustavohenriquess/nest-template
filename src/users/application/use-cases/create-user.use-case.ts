import { Injectable, Inject } from '@nestjs/common';
import { CreateUserDto, UserResponseDto } from '../../interface/dto/user.dto';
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

  async execute(dto: CreateUserDto): Promise<UserResponseDto> {
    if (await this.userRepository.existsByEmail(dto.email)) {
      this.logger.error('Email is already in use');
      throw new ConflictError('Email is already in use');
    }

    const hashedPassword = await this.passwordHasher.hash(dto.password);

    const user = new User({
      name: dto.name,
      email: dto.email,
      password: hashedPassword,
      status: UserStatus.PENDING,
    });

    const createdUser = await this.userRepository.create(user);

    return new UserResponseDto(createdUser);
  }
}
