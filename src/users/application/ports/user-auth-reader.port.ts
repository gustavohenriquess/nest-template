import type { User } from '@/users/domain/entities/user.entity';

export const USER_AUTH_READER = Symbol('USER_AUTH_READER');

/**
 * What Auth may read from Users: a user with roles and permissions, to sign
 * the token. Writes stay behind USER_REPOSITORY, inside the module.
 */
export interface UserAuthReader {
  /** The only read that loads the password hash, to verify the login. */
  findForLogin(email: string): Promise<User | null>;
  /** Refresh does not check the password, so the hash is not loaded. */
  findForRefresh(id: string): Promise<User | null>;
}
