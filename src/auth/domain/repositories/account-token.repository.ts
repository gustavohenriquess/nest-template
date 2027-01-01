export const ACCOUNT_TOKEN_REPOSITORY = Symbol('ACCOUNT_TOKEN_REPOSITORY');

export type AccountTokenType = 'PASSWORD_RESET' | 'EMAIL_VERIFICATION';

/** One-time tokens sent by e-mail, stored only as their SHA-256 hash. */
export interface AccountTokenRepository {
  /**
   * Stores a new token and deletes the user's unused ones of this type, one
   * call per user at a time. Returns false, storing nothing, when the user
   * was deleted or no longer has this e-mail (changed after it was read).
   */
  replace(input: {
    userId: string;
    email: string;
    type: AccountTokenType;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<boolean>;
  /** The token's user, under the same rules as consume, without using it. */
  findActive(tokenHash: string, type: AccountTokenType): Promise<string | null>;
  /**
   * Marks the token used and returns its user, or null when it does not
   * exist, is of another type, expired, was used or its user was deleted.
   * Atomic: of two calls with the same token, only one gets the user.
   */
  consume(tokenHash: string, type: AccountTokenType): Promise<string | null>;
}
