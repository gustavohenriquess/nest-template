import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CacheService } from '@/core/cache/cache.service';
import type { LoginLockout } from '@/auth/application/ports/login-lockout.port';

// Counts the failure in a window that starts on the first one. From the
// limit on, each failure locks the account for base * 2^(hits - limit), up to
// the max, and keeps the counter alive for the lock plus a window, so the
// next failure after the lock doubles it. Returns the lock in ms or 0
export const LOCKOUT_FAILURE_SCRIPT = `
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], window) end
if hits < limit then return 0 end
local lock = math.floor(math.min(tonumber(ARGV[3]) * 2 ^ (hits - limit), tonumber(ARGV[4])))
redis.call('SET', KEYS[2], 1, 'PX', lock)
if redis.call('PTTL', KEYS[1]) < lock + window then redis.call('PEXPIRE', KEYS[1], lock + window) end
return lock`;

/**
 * Per-account lockout in Redis, shared by every replica. Without Redis (cache
 * off) or while it fails, login goes on without the lockout (fail-open): the
 * IP throttler still limits it. The e-mail is stored hashed.
 */
@Injectable()
export class RedisLoginLockout implements LoginLockout {
  private readonly windowMs: number;
  private readonly maxAttempts: number;
  private readonly baseMs: number;
  private readonly maxMs: number;

  constructor(
    private readonly cacheService: CacheService,
    configService: ConfigService,
    @InjectPinoLogger(RedisLoginLockout.name)
    private readonly logger: PinoLogger,
  ) {
    this.windowMs = configService.getOrThrow<number>('AUTH_LOCKOUT_WINDOW');
    this.maxAttempts = configService.getOrThrow<number>(
      'AUTH_LOCKOUT_MAX_ATTEMPTS',
    );
    this.baseMs = configService.getOrThrow<number>(
      'AUTH_LOCKOUT_BASE_DURATION',
    );
    this.maxMs = configService.getOrThrow<number>('AUTH_LOCKOUT_MAX_DURATION');
  }

  private keys(email: string): [string, string] {
    const hash = createHash('sha256')
      .update(email.trim().toLowerCase())
      .digest('hex');
    return [`auth:lockout:${hash}`, `auth:lockout:${hash}:locked`];
  }

  async isLocked(email: string): Promise<boolean> {
    const client = this.cacheService.getClient();
    if (!client) return false;
    try {
      return (await client.exists(this.keys(email)[1])) === 1;
    } catch (err) {
      this.logger.warn({ err }, 'Login lockout check in Redis failed');
      return false;
    }
  }

  async registerFailure(email: string): Promise<number> {
    const client = this.cacheService.getClient();
    if (!client) return 0;
    try {
      return (await client.eval(
        LOCKOUT_FAILURE_SCRIPT,
        2,
        ...this.keys(email),
        this.windowMs,
        this.maxAttempts,
        this.baseMs,
        this.maxMs,
      )) as number;
    } catch (err) {
      this.logger.warn({ err }, 'Login lockout count in Redis failed');
      return 0;
    }
  }

  async reset(email: string): Promise<void> {
    try {
      await this.cacheService.getClient()?.del(...this.keys(email));
    } catch (err) {
      this.logger.warn({ err }, 'Login lockout reset in Redis failed');
    }
  }
}
