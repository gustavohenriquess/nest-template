import { availableParallelism } from 'node:os';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import { ConcurrencyLimiter } from '@/core/utils/concurrency-limiter';
import { argon2Options } from './argon2-options';

// libuv default. argon2 runs on its pool, shared with dns.lookup (the pg
// connection), fs and async crypto, so the default leaves one thread for them
const DEFAULT_UV_THREADPOOL_SIZE = 4;

export function defaultArgon2Concurrency(
  cpus = availableParallelism(),
  uvThreadpoolSize = Number(process.env.UV_THREADPOOL_SIZE) ||
    DEFAULT_UV_THREADPOOL_SIZE,
): number {
  return Math.max(1, Math.min(cpus, uvThreadpoolSize - 1));
}

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  private readonly options: argon2.HashOptions;
  private readonly limiter: ConcurrencyLimiter;

  constructor(configService: ConfigService) {
    this.options = argon2Options({
      ARGON2_MEMORY_KIB: configService.getOrThrow('ARGON2_MEMORY_KIB'),
      ARGON2_TIME_COST: configService.getOrThrow('ARGON2_TIME_COST'),
      ARGON2_PARALLELISM: configService.getOrThrow('ARGON2_PARALLELISM'),
    });
    const maxConcurrent =
      configService.get<number>('ARGON2_MAX_CONCURRENCY') ??
      defaultArgon2Concurrency();
    this.limiter = new ConcurrencyLimiter(
      maxConcurrent,
      configService.get<number>('ARGON2_MAX_QUEUE') ?? maxConcurrent * 16,
    );
  }

  hash(password: string, onArgon2Ms?: (ms: number) => void): Promise<string> {
    return this.timed(() => argon2.hash(password, this.options), onArgon2Ms);
  }

  async verify(
    hash: string | null | undefined,
    password: string,
    onArgon2Ms?: (ms: number) => void,
  ): Promise<boolean> {
    if (!hash) return false;
    return this.timed(() => argon2.verify(hash, password), onArgon2Ms);
  }

  runInQueue(task: () => Promise<void>): Promise<void> {
    return this.limiter.run(task);
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, this.options);
  }

  // The clock starts once the slot is taken: the wait in the queue is left out
  private timed<T>(
    run: () => Promise<T>,
    onArgon2Ms?: (ms: number) => void,
  ): Promise<T> {
    return this.limiter.run(async () => {
      const startedAt = performance.now();
      try {
        return await run();
      } finally {
        onArgon2Ms?.(performance.now() - startedAt);
      }
    });
  }
}
