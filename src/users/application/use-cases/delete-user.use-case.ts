import { Injectable, Inject } from '@nestjs/common';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';
import { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { EntityNotFoundError } from '@/core/errors/domain.error';
import { PinoLogger, InjectPinoLogger } from 'nestjs-pino';

@Injectable()
export class DeleteUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    private readonly logoutAllUseCase: LogoutAllUseCase,
    @InjectPinoLogger(DeleteUserUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    const user = await this.userRepository.findById(id);
    if (!user) {
      this.logger.error({ userId: id }, 'User not found');
      throw new EntityNotFoundError('User not found');
    }

    // Revoke first: if it fails, the user still exists and the call can be retried
    await this.logoutAllUseCase.execute({ userId: id });
    await this.userRepository.delete(id);
  }
}
