import * as argon2 from 'argon2';
import type { z } from 'zod';
import type { argon2EnvSchema } from '@/core/config/env.schema';

// Type-only imports from @/: prisma/seed.ts loads this with ts-node, which
// does not resolve the alias at runtime
export function argon2Options(
  env: Pick<
    z.infer<typeof argon2EnvSchema>,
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
