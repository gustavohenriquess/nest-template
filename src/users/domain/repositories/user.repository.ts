import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import { type User } from '@/users/domain/entities/user.entity';

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');

/** Fields a user list may be sorted by; the first is the default. */
export const USER_SORT_FIELDS = ['createdAt', 'name', 'email'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export interface UserRepository {
  create(user: User): Promise<User>;
  findAll(
    page: number,
    limit: number,
    sort?: ListSort<UserSortField>,
  ): Promise<PaginatedResult<User>>;
  findById(id: string): Promise<User | null>;
  findWithRolesAndPermissions(
    where: { id: string } | { email: string },
  ): Promise<User | null>;
  /** Includes soft-deleted users: `User.email` is globally unique. */
  existsByEmail(email: string): Promise<boolean>;
  update(id: string, user: Partial<User>): Promise<User>;
  delete(id: string): Promise<void>;
}
