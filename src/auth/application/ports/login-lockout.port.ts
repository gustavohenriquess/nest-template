export const LOGIN_LOCKOUT = Symbol('LOGIN_LOCKOUT');

// Login failures counted per account (the e-mail, known or not), so many IPs
// cannot try passwords on one account without limit
export interface LoginLockout {
  isLocked(email: string): Promise<boolean>;
  /** Counts a failure; the lock it started in ms, or 0 when it did not lock. */
  registerFailure(email: string): Promise<number>;
  reset(email: string): Promise<void>;
}
