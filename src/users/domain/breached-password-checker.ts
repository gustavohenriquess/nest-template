export const BREACHED_PASSWORD_CHECKER = Symbol('BREACHED_PASSWORD_CHECKER');

export interface BreachedPasswordChecker {
  /**
   * Whether the password appears in a known breach. Rejects when the source
   * cannot answer (down, slow or an unexpected response).
   */
  isBreached(password: string): Promise<boolean>;
}
