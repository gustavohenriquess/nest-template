import { Inject, Injectable, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  CLEANABLE_TOKEN_REPOSITORIES,
  type CleanableRepository,
} from '@/auth/domain/repositories';

@Injectable()
export class AuthCleanupService {
  constructor(
    @InjectPinoLogger(AuthCleanupService.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(CLEANABLE_TOKEN_REPOSITORIES)
    private readonly cleanableRepositories: CleanableRepository[] = [],
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'auth-token-cleanup' })
  async runCleanup(): Promise<number> {
    try {
      let deletedCount = 0;

      for (const repository of this.cleanableRepositories) {
        deletedCount += await repository.cleanupExpired();
      }

      this.logger.info(
        {
          deletedCount,
          repositoriesCount: this.cleanableRepositories.length,
        },
        'Auth token cleanup completed',
      );

      return deletedCount;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(
        { err: error },
        `Failed to run auth token cleanup: ${errorMessage}`,
      );
      throw error;
    }
  }
}
