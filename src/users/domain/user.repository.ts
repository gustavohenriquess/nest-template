import type { PaginatedResult } from '@/core/interfaces/paginated-result.interface';
import { User } from './user.entity';

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');

export interface UserRepository {
  create(user: User): Promise<User>;
  findAll(page: number, limit: number): Promise<PaginatedResult<User>>;
  findById(id: string): Promise<User | null>;
  findWithRolesAndPermissions(
    where: { id: string } | { email: string },
  ): Promise<User | null>;
  /** Includes soft-deleted users: `User.email` is globally unique. */
  existsByEmail(email: string): Promise<boolean>;
  update(id: string, user: Partial<User>): Promise<User>;
  delete(id: string): Promise<void>;
}
