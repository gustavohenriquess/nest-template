export const USER_ACCOUNT_WRITER = Symbol('USER_ACCOUNT_WRITER');

/** What Auth may change on a user: the recovery and verification flows. */
export interface UserAccountWriter {
  /** Hashes the new password, verifies the e-mail and ends every session. */
  resetPassword(id: string, password: string): Promise<void>;
  /** Sets emailVerifiedAt and activates a PENDING user. */
  markEmailVerified(id: string): Promise<void>;
}
