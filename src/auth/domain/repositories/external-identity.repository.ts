import type { ExternalIdentityData } from '@/users/domain/entities/external-identity';

export const EXTERNAL_IDENTITY_REPOSITORY = Symbol(
  'EXTERNAL_IDENTITY_REPOSITORY',
);

export interface ExternalIdentityRepository {
  /** The user of this identity; null when unknown or the user was deleted. */
  findUserId(provider: string, subject: string): Promise<string | null>;
  /** The providers of the user's identities. */
  findProviders(userId: string): Promise<string[]>;
  /**
   * Links the identity to an existing user. Throws ConflictError when the
   * identity, or another identity of the user at this provider, exists.
   */
  link(userId: string, identity: ExternalIdentityData): Promise<void>;
}
