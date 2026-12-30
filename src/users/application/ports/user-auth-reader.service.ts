import { Inject, Injectable } from '@nestjs/common';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import type { User } from '@/users/domain/entities/user.entity';
import type { UserAuthReader } from '@/users/application/ports/user-auth-reader.port';
import { normalizeEmail } from '@/users/domain/value-objects/email';

@Injectable()
export class UserAuthReaderService implements UserAuthReader {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
  ) {}

  findForLogin(email: string): Promise<User | null> {
    return this.userRepository.findWithRolesAndPermissions({
      email: normalizeEmail(email),
    });
  }

  findForRefresh(id: string): Promise<User | null> {
    return this.userRepository.findWithRolesAndPermissions({ id });
  }
}
