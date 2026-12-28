import { Injectable, Inject } from '@nestjs/common';
import type { User } from '../../domain/user.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';
import { EntityNotFoundError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';
@Injectable()
export class GetUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @InjectPinoLogger(GetUserUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<User> {
    const user = await this.userRepository.findById(id);

    if (!user) {
      this.logger.error({ userId: id }, 'User not found');
      throw new EntityNotFoundError('User not found');
    }

    return user;
  }
}
