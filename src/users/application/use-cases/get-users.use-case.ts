import { Injectable, Inject } from '@nestjs/common';
import type { PaginatedResult } from '@/core/interfaces/paginated-result.interface';
import type { User } from '../../domain/user.entity';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../domain/user.repository';

@Injectable()
export class GetUsersUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
  ) {}

  execute(page: number, limit: number): Promise<PaginatedResult<User>> {
    return this.userRepository.findAll(page, limit);
  }
}
