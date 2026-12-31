export const DISTRIBUTED_LOCK = Symbol('DISTRIBUTED_LOCK');

// A lock shared by every instance, so the application layer does not depend
// on the store that holds it (Redis, through CacheService)
export interface DistributedLock {
  /**
   * The lock token, false when another instance holds the lock, or null when
   * there is no store or it failed (the caller proceeds without the lock).
   */
  acquireLock(key: string, ttlMs: number): Promise<string | false | null>;
  /** Releases the lock if the token still owns it. Never throws: on failure the lock expires on its TTL. */
  releaseLock(key: string, token: string): Promise<void>;
}
