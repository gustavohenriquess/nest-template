export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /**
   * Resolves to false at once when there is no hash; a caller that must not
   * reveal a missing user by response time waits on its own (LoginUseCase).
   */
  verify(hash: string | null | undefined, password: string): Promise<boolean>;
}
