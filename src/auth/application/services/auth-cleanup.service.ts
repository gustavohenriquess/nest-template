import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  type CleanableRepository,
} from '@/auth/domain/repositories';
import { CacheService } from '@/core/cache/cache.service';

const LOCK_KEY = 'lock:auth-token-cleanup';
// Longer than a normal run; if a replica dies holding it, it frees itself.
// No renewal: cleanup is idempotent (it only deletes expired rows), so a run
// that outlives the TTL can at most overlap another one and cause contention
const LOCK_TTL_MS = 10 * 60 * 1000;
// Deletes the lock only if this run still owns it
const RELEASE_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

@Injectable()
export class AuthCleanupService {
  constructor(
    @InjectPinoLogger(AuthCleanupService.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(CLEANABLE_TOKEN_REPOSITORIES)
    private readonly cleanableRepositories: CleanableRepository[] = [],
    @Optional()
    private readonly cacheService?: CacheService,
  ) {}

  async runCleanup(): Promise<number> {
    const lockToken = await this.acquireLock();
    if (lockToken === false) {
      this.logger.info(
        'Auth token cleanup skipped: another instance holds the lock',
      );
      return 0;
    }

    try {
      return await this.cleanAll();
    } finally {
      await this.releaseLock(lockToken);
    }
  }

  // One failing repository must not stop the others; the first error is
  // rethrown after all of them ran
  private async cleanAll(): Promise<number> {
    let deletedCount = 0;
    let firstError: unknown;

    for (const repository of this.cleanableRepositories) {
      try {
        deletedCount += await repository.cleanupExpired();
      } catch (error) {
        firstError ??= error;
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        this.logger.error(
          { err: error, repository: repository.constructor.name },
          `Failed to run auth token cleanup: ${errorMessage}`,
        );
      }
    }

    this.logger.info(
      {
        deletedCount,
        repositoriesCount: this.cleanableRepositories.length,
      },
      'Auth token cleanup completed',
    );

    if (firstError !== undefined) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- rethrows the original rejection
      throw firstError;
    }
    return deletedCount;
  }

  // Returns the lock token, null when there is no Redis (single instance, no
  // lock needed) or false when another instance holds the lock
  private async acquireLock(): Promise<string | null | false> {
    const redis = this.cacheService?.getClient();
    if (!redis) {
      return null;
    }

    const token = randomUUID();
    try {
      const result = await redis.set(LOCK_KEY, token, 'PX', LOCK_TTL_MS, 'NX');
      return result === 'OK' ? token : false;
    } catch (error) {
      // Cleanup is idempotent, so running without the lock beats not running
      this.logger.warn(
        { err: error },
        'Auth token cleanup lock unavailable, running without it',
      );
      return null;
    }
  }

  private async releaseLock(token: string | null): Promise<void> {
    const redis = this.cacheService?.getClient();
    if (!redis || token === null) {
      return;
    }

    try {
      await redis.eval(RELEASE_LOCK_SCRIPT, 1, LOCK_KEY, token);
    } catch (error) {
      this.logger.warn(
        { err: error },
        'Failed to release auth token cleanup lock; it expires on its TTL',
      );
    }
  }
}
