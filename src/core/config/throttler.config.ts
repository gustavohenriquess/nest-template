import { type ConfigService } from '@nestjs/config';
import { type ThrottlerModuleOptions } from '@nestjs/throttler';

/**
 * Two named throttlers: 'global' for anonymous callers and 'authenticated'
 * with a higher limit; CustomThrottlerGuard picks one per request.
 */
export const throttlerOptionsFactory = (
  config: ConfigService,
): ThrottlerModuleOptions => [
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
];
