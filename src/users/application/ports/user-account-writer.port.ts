export const USER_ACCOUNT_WRITER = Symbol('USER_ACCOUNT_WRITER');

/** What Auth may change on a user: the recovery and verification flows. */
export interface UserAccountWriter {
  /**
   * Checks the new password against the PasswordPolicy (with the user's
   * e-mail and name) and hashes it in the argon2 queue, changing nothing.
   * Null when the user does not exist; throws on a refused password or a
   * full queue (503).
   */
  hashNewPassword(id: string, password: string): Promise<string | null>;
  /** Stores the hash, verifies the e-mail and ends every session. */
  resetPassword(id: string, passwordHash: string): Promise<void>;
  /** Sets emailVerifiedAt and activates a PENDING user. */
  markEmailVerified(id: string): Promise<void>;
}
