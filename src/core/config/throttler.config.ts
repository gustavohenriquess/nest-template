import { type ConfigService } from '@nestjs/config';
import {
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';

/**
 * Two named throttlers: 'global' for anonymous callers and 'authenticated'
 * with a higher limit; CustomThrottlerGuard picks one per request. The
 * storage keeps the counters in Redis when the cache is on, so the limit is
 * shared by every replica (see RedisThrottlerStorage).
 */
export const throttlerOptionsFactory = (
  config: ConfigService,
  storage: ThrottlerStorage,
): ThrottlerModuleOptions => ({
  storage,
  throttlers: [
    {
      name: 'global',
      ttl: config.get<number>('THROTTLE_TTL') ?? 60000,
      limit: config.get<number>('THROTTLE_LIMIT') ?? 10,
    },
    {
      name: 'authenticated',
      ttl: config.get<number>('THROTTLE_TTL') ?? 60000,
      limit: config.get<number>('THROTTLE_LIMIT_AUTHENTICATED') ?? 500,
    },
  ],
});
