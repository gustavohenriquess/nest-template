import { Injectable, Inject } from '@nestjs/common';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import { UpdateUserDto, UserResponseDto } from '../../interface/dto/user.dto';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '../../domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';
import { UserStatus } from '../../domain/user.entity';
import { EntityNotFoundError, ConflictError } from '@/core/errors/domain.error';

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

  async execute(id: string, dto: UpdateUserDto): Promise<UserResponseDto> {
    this.logger.info(
      { userId: id, updatedFields: Object.keys(dto) },
      `Updating user with ID: ${id}`,
    );

    const user = await this.userRepository.findById(id);
    if (!user) {
      this.logger.error({ userId: id }, 'User not found');
      throw new EntityNotFoundError('User not found');
    }

    if (dto.email && dto.email !== user.email) {
      if (await this.userRepository.existsByEmail(dto.email)) {
        this.logger.error({ userId: id }, 'Email is already in use');
        throw new ConflictError('Email is already in use');
      }
    }

    let hashedPassword = user.password;
    if (dto.password) {
      hashedPassword = await this.passwordHasher.hash(dto.password);
    }

    const updatedUser = await this.userRepository.update(id, {
      name: dto.name ?? user.name,
      email: dto.email ?? user.email,
      password: hashedPassword,
      avatarUrl: dto.avatarUrl !== undefined ? dto.avatarUrl : user.avatarUrl,
      status: (dto.status as UserStatus) ?? user.status,
    });

    return new UserResponseDto(updatedUser);
  }
}
