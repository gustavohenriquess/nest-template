import type { User } from '@/users/domain/entities/user.entity';
import type { ExternalIdentityData } from '@/users/domain/entities/external-identity';

export const USER_PROVISIONER = Symbol('USER_PROVISIONER');

export interface ExternalUserInput {
  name: string;
  email: string;
  /** The provider proved the e-mail (D-13): stored as emailVerifiedAt */
  emailVerified: boolean;
  identity: ExternalIdentityData;
}

/** What Auth may write in Users: the user of a first social login. */
export interface UserProvisioner {
  /**
   * Creates an active user without password, roles or permissions, with its
   * external identity. Throws ConflictError when either is already taken.
   */
  createWithExternalIdentity(input: ExternalUserInput): Promise<User>;
}
