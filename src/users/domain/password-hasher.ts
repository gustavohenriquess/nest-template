export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

export interface PasswordHasher {
  /** `onArgon2Ms` gets the argon2 time alone, without the wait in the queue. */
  hash(password: string, onArgon2Ms?: (ms: number) => void): Promise<string>;
  /**
   * Resolves to false at once when there is no hash; a caller that must not
   * reveal a missing user by response time waits on its own (LoginUseCase).
   */
  verify(
    hash: string | null | undefined,
    password: string,
    onArgon2Ms?: (ms: number) => void,
  ): Promise<boolean>;
  /** The hash was made with other parameters than new hashes use. */
  needsRehash(hash: string): boolean;
  /**
   * Runs `task` in the argon2 queue (same wait, same 503 when it is full), for
   * a refusal that must not stand out from a real check under load.
   */
  runInQueue(task: () => Promise<void>): Promise<void>;
}
