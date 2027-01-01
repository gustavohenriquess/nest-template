import { randomBytes } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import type { z } from 'zod';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import type { argon2EnvSchema } from '@/core/config/env.schema';
import { ConcurrencyLimiter } from '@/core/utils/concurrency-limiter';

type Argon2Env = z.infer<typeof argon2EnvSchema>;

// libuv default. argon2 runs on its pool, shared with dns.lookup (the pg
// connection), fs and async crypto, so the default leaves one thread for them
const DEFAULT_UV_THREADPOOL_SIZE = 4;

export function argon2Options(
  env: Pick<
    Argon2Env,
    'ARGON2_MEMORY_KIB' | 'ARGON2_TIME_COST' | 'ARGON2_PARALLELISM'
  >,
): argon2.HashOptions {
  return {
    type: argon2.argon2id,
    memoryCost: env.ARGON2_MEMORY_KIB,
    timeCost: env.ARGON2_TIME_COST,
    parallelism: env.ARGON2_PARALLELISM,
  };
}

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
  // Hash of a discarded random value, with the same parameters as new hashes
  private dummyHash?: Promise<string>;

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

  hash(password: string): Promise<string> {
    return this.limiter.run(() => argon2.hash(password, this.options));
  }

  async verify(
    hash: string | null | undefined,
    password: string,
  ): Promise<boolean> {
    const isValid = await this.limiter.run(async () =>
      argon2.verify(hash || (await this.dummy()), password),
    );
    return Boolean(hash) && isValid;
  }

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, this.options);
  }

  private dummy(): Promise<string> {
    this.dummyHash ??= argon2.hash(
      randomBytes(16).toString('hex'),
      this.options,
    );
    return this.dummyHash;
  }
}
