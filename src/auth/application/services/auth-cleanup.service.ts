import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  type CleanableRepository,
} from '@/auth/domain/repositories';
import {
  DISTRIBUTED_LOCK,
  type DistributedLock,
} from '@/core/interfaces/distributed-lock.interface';

const LOCK_KEY = 'lock:auth-token-cleanup';
// Longer than a normal run; if a replica dies holding it, it frees itself.
// No renewal: cleanup is idempotent (it only deletes expired rows), so a run
// that outlives the TTL can at most overlap another one and cause contention
const LOCK_TTL_MS = 10 * 60 * 1000;

@Injectable()
export class AuthCleanupService {
  constructor(
    @InjectPinoLogger(AuthCleanupService.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(CLEANABLE_TOKEN_REPOSITORIES)
    private readonly cleanableRepositories: CleanableRepository[] = [],
    @Optional()
    @Inject(DISTRIBUTED_LOCK)
    private readonly lock?: DistributedLock,
  ) {}

  async runCleanup(): Promise<number> {
    // null: no lock store, or it failed. Cleanup is idempotent, so running
    // without the lock beats not running
    const lockToken =
      (await this.lock?.acquireLock(LOCK_KEY, LOCK_TTL_MS)) ?? null;
    if (lockToken === false) {
      this.logger.info(
        'Auth token cleanup skipped: another instance holds the lock',
      );
      return 0;
    }

    try {
      return await this.cleanAll();
    } finally {
      if (lockToken !== null) {
        await this.lock!.releaseLock(LOCK_KEY, lockToken);
      }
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
}
