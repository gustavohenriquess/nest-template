import { Inject, Injectable } from '@nestjs/common';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import type { UserPasswordRehasher } from '@/users/application/ports/user-password-rehasher.port';

@Injectable()
export class UserPasswordRehasherService implements UserPasswordRehasher {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async rehashIfNeeded(
    userId: string,
    storedHash: string,
    password: string,
  ): Promise<void> {
    if (!this.passwordHasher.needsRehash(storedHash)) return;
    await this.userRepository.replacePasswordHash(
      userId,
      storedHash,
      await this.passwordHasher.hash(password),
    );
  }
}
