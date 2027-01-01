import type { ExternalIdentityData } from '@/users/domain/entities/external-identity';

export const EXTERNAL_IDENTITY_REPOSITORY = Symbol(
  'EXTERNAL_IDENTITY_REPOSITORY',
);

export interface ExternalIdentityRepository {
  /** The user of this identity; null when unknown or the user was deleted. */
  findUserId(provider: string, subject: string): Promise<string | null>;
  /** The provider and e-mail of each identity of the user. */
  findByUser(
    userId: string,
  ): Promise<Array<{ provider: string; email: string | null }>>;
  /** Unlinks the user's identities at these providers. */
  remove(userId: string, providers: string[]): Promise<void>;
  /**
   * Links the identity to an existing user. Throws ConflictError when the
   * identity, or another identity of the user at this provider, exists.
   */
  link(userId: string, identity: ExternalIdentityData): Promise<void>;
}
