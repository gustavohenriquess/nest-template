import { Injectable, Inject } from '@nestjs/common';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
import * as argon2 from 'argon2';
import { UpdateUserDto, UserResponseDto } from '../../interface/dto/user.dto';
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
      const existingUser =
        await this.userRepository.findWithRolesAndPermissions({
          email: dto.email,
        });
      if (existingUser) {
        this.logger.error({ userId: id }, 'Email is already in use');
        throw new ConflictError('Email is already in use');
      }
    }

    let hashedPassword = user.password;
    if (dto.password) {
      hashedPassword = await argon2.hash(dto.password);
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
