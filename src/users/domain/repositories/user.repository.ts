import type {
  ListSort,
  PaginatedResult,
} from '@/core/interfaces/paginated-result.interface';
import {
  type CreateUserProps,
  type User,
} from '@/users/domain/entities/user.entity';
import type { ExternalIdentityData } from '@/users/domain/entities/external-identity';

export type UpdateUserData = Partial<
  Pick<
    CreateUserProps,
    'name' | 'email' | 'password' | 'avatarUrl' | 'status' | 'emailVerifiedAt'
  >
>;

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');

/** Fields a user list may be sorted by; the first is the default. */
export const USER_SORT_FIELDS = ['createdAt', 'name', 'email'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export interface UserRepository {
  create(user: User): Promise<User>;
  /**
   * Creates the user and its external identity atomically. Throws
   * ConflictError when the e-mail or the identity is already taken.
   */
  createWithExternalIdentity(
    user: User,
    identity: ExternalIdentityData,
  ): Promise<User>;
  findAll(
    page: number,
    limit: number,
    sort?: ListSort<UserSortField>,
  ): Promise<PaginatedResult<User>>;
  findById(id: string): Promise<User | null>;
  /** Loads the password hash only when looking up by email (login). */
  findWithRolesAndPermissions(
    where: { id: string } | { email: string },
  ): Promise<User | null>;
  /** Active users with this role or e-mail, with the password hash. */
  findActiveByRoleOrEmail(roleName: string, email: string): Promise<User[]>;
  /** Includes soft-deleted users: `User.email` is globally unique. */
  existsByEmail(email: string): Promise<boolean>;
  /**
   * `emailVerifiedAt: null` marks a new e-mail: the user's unused reset and
   * verification tokens are deleted in the same transaction.
   */
  update(id: string, data: UpdateUserData): Promise<User>;
  /**
   * Sets emailVerifiedAt to now if it is still unset and activates a PENDING
   * user; an INACTIVE one stays inactive.
   */
  markEmailVerified(id: string): Promise<void>;
  /** Only while the stored hash is still `currentHash`; false otherwise. */
  replacePasswordHash(
    id: string,
    currentHash: string,
    newHash: string,
  ): Promise<boolean>;
  delete(id: string): Promise<void>;
}
