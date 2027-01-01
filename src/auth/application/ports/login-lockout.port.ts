export const LOGIN_LOCKOUT = Symbol('LOGIN_LOCKOUT');

// Login failures counted per account in the users row, so many IPs cannot
// try passwords on one account without limit
export interface LoginLockout {
  isLocked(userId: string): Promise<boolean>;
  /**
   * Counts a failure, unless the account is already locked. The end of the
   * lock this failure started, or null when it did not lock.
   */
  registerFailure(userId: string): Promise<Date | null>;
  reset(userId: string): Promise<void>;
}
