import { Inject, Injectable } from '@nestjs/common';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import type { UserAccountWriter } from '@/users/application/ports/user-account-writer.port';
import { UpdateUserUseCase } from '@/users/application/use-cases/update-user.use-case';

@Injectable()
export class UserAccountWriterService implements UserAccountWriter {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    private readonly updateUserUseCase: UpdateUserUseCase,
  ) {}

  // UpdateUserUseCase publishes UserCredentialsChangedEvent, which revokes
  // every session of the user
  async resetPassword(id: string, password: string): Promise<void> {
    await this.updateUserUseCase.execute(id, { password });
    await this.userRepository.markEmailVerified(id);
  }

  markEmailVerified(id: string): Promise<void> {
    return this.userRepository.markEmailVerified(id);
  }
}
