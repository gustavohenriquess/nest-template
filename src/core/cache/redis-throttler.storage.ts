import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CacheService } from './cache.service';

// Fixed window per key: counts the hit and, past the limit, blocks the key
// for the block duration (or what is left of the window when it is 0).
// Returns hits, window ms left, blocked, block ms left
export const THROTTLE_SCRIPT = `
local limit = tonumber(ARGV[2])
local block = tonumber(ARGV[3])
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  local hits = tonumber(redis.call('GET', KEYS[1]) or limit)
  return {hits + 1, math.max(redis.call('PTTL', KEYS[1]), 0), 1, blockTtl}
end
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if hits <= limit then return {hits, ttl, 0, 0} end
if block <= 0 then return {hits, ttl, 1, ttl} end
redis.call('SET', KEYS[2], 1, 'PX', block)
return {hits, ttl, 1, block}`;

type ThrottlerStorageRecord = Awaited<
  ReturnType<ThrottlerStorage['increment']>
>;

const toSeconds = (ms: number) => Math.ceil(ms / 1000);

/**
 * Throttler counters in Redis, shared by every replica. Without Redis (cache
 * off) or while it fails, the limit falls back to this instance's memory, so
 * requests are still limited and never fail because of Redis.
 */
@Injectable()
export class RedisThrottlerStorage
  implements ThrottlerStorage, OnApplicationShutdown
{
  private readonly memory = new ThrottlerStorageService();

  constructor(
    private readonly cacheService: CacheService,
    @InjectPinoLogger(RedisThrottlerStorage.name)
    private readonly logger: PinoLogger,
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const client = this.cacheService.getClient();
    if (client) {
      const hitsKey = `throttler:${throttlerName}:${key}`;
      try {
        const [totalHits, timeToExpire, isBlocked, timeToBlockExpire] =
          (await client.eval(
            THROTTLE_SCRIPT,
            2,
            hitsKey,
            `${hitsKey}:blocked`,
            ttl,
            limit,
            blockDuration,
          )) as number[];
        return {
          totalHits,
          timeToExpire: toSeconds(timeToExpire),
          isBlocked: isBlocked === 1,
          timeToBlockExpire: toSeconds(timeToBlockExpire),
        };
      } catch (err) {
        this.logger.warn(
          { err },
          'Throttler storage in Redis failed; limiting in memory',
        );
      }
    }
    return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
  }

  onApplicationShutdown() {
    this.memory.onApplicationShutdown();
  }
}
