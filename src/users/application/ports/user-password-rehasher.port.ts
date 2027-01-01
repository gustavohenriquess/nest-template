export const USER_PASSWORD_REHASHER = Symbol('USER_PASSWORD_REHASHER');

/** What Auth may write to Users after a login: a fresher password hash. */
export interface UserPasswordRehasher {
  /**
   * When `storedHash` used other argon2 parameters, stores a new hash of
   * `password`, unless the stored hash changed meanwhile (password change).
   */
  rehashIfNeeded(
    userId: string,
    storedHash: string,
    password: string,
  ): Promise<void>;
}
