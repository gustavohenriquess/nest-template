export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /**
   * Resolves to false when there is no hash, taking as long as a real check so
   * callers do not reveal through response time that the user does not exist.
   */
  verify(hash: string | null | undefined, password: string): Promise<boolean>;
  /** The hash was made with other parameters than new hashes use. */
  needsRehash(hash: string): boolean;
}
