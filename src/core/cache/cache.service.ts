import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import Redis from 'ioredis';
import type { DistributedLock } from '@/core/interfaces/distributed-lock.interface';

// Deletes a lock only if the caller still owns it (compare-and-delete)
export const RELEASE_LOCK_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

// A slow or unreachable Redis must degrade to the database fast instead of
// hanging requests. The cache miss path runs up to three commands in a row
// (version, value, lock), so each one gets at most 200ms
const REDIS_COMMAND_TIMEOUT_MS = 200;

@Injectable()
export class CacheService implements OnModuleDestroy, DistributedLock {
  private redisClient: Redis | undefined;
  private readonly isEnabled: boolean;

  constructor(
    private configService: ConfigService,
    @InjectPinoLogger(CacheService.name)
    private readonly logger: PinoLogger,
  ) {
    this.isEnabled = this.configService.get<boolean>('CACHE_ENABLED') ?? false;

    if (this.isEnabled) {
      const host = this.configService.get<string>('REDIS_HOST');
      const port = this.configService.get<number>('REDIS_PORT');
      const password = this.configService.get<string>('REDIS_PASSWORD');

      this.redisClient = new Redis({
        host,
        port,
        password,
        lazyConnect: true,
        commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
        maxRetriesPerRequest: 1,
        // While disconnected, commands fail at once instead of queueing
        enableOfflineQueue: false,
      });

      this.redisClient.on('connect', () => {
        this.logger.info('Redis client connected');
      });

      this.redisClient.on('error', (err) => {
        this.logger.error({ err }, 'Redis connection error');
      });

      // Initially connect to fail fast or at least establish the connection
      this.redisClient.connect().catch((err: unknown) => {
        this.logger.error(
          { err },
          'Failed to connect to Redis during initialization',
        );
      });
    } else {
      this.logger.warn('Cache is DISABLED. Redis will not be connected.');
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.isEnabled || !this.redisClient) {
      return null;
    }

    try {
      const data = await this.redisClient.get(key);
      if (!data) return null;
      return JSON.parse(data) as T;
    } catch (err) {
      this.logger.error({ err, key }, 'Error getting key from Redis');
      return null;
    }
  }

  async set(key: string, value: any, ttlSeconds?: number): Promise<void> {
    if (!this.isEnabled || !this.redisClient) {
      return;
    }

    try {
      const serialized = JSON.stringify(value);
      if (ttlSeconds) {
        await this.redisClient.set(key, serialized, 'EX', ttlSeconds);
      } else {
        await this.redisClient.set(key, serialized);
      }
    } catch (err) {
      this.logger.error({ err, key }, 'Error setting key in Redis');
    }
  }

  async del(key: string): Promise<void> {
    if (!this.isEnabled || !this.redisClient) {
      return;
    }

    try {
      await this.redisClient.del(key);
    } catch (err) {
      this.logger.error({ err, key }, 'Error deleting key from Redis');
    }
  }

  // Null when Redis fails: without the current version the caller cannot tell
  // a fresh entry from one written before the last invalidation
  async getNamespaceVersion(namespace: string): Promise<number | null> {
    if (!this.isEnabled || !this.redisClient) {
      return 0;
    }

    try {
      const versionStr = await this.redisClient.get(`version:${namespace}`);
      return versionStr ? parseInt(versionStr, 10) : 0;
    } catch (err) {
      this.logger.error(
        { err, namespace },
        'Error getting namespace version from Redis',
      );
      return null;
    }
  }

  async incrementNamespaceVersion(namespace: string): Promise<void> {
    if (!this.isEnabled || !this.redisClient) {
      return;
    }

    try {
      await this.redisClient.incr(`version:${namespace}`);
    } catch (err) {
      this.logger.error(
        { err, namespace },
        'Error incrementing namespace version in Redis',
      );
    }
  }

  // Returns the lock token, false when someone else holds the lock, or null
  // when there is no Redis or it failed (the caller proceeds without the lock)
  async acquireLock(
    key: string,
    ttlMs: number,
  ): Promise<string | false | null> {
    if (!this.redisClient) {
      return null;
    }

    const token = randomUUID();
    try {
      const result = await this.redisClient.set(key, token, 'PX', ttlMs, 'NX');
      return result === 'OK' ? token : false;
    } catch (err) {
      this.logger.warn({ err, key }, 'Error acquiring lock in Redis');
      return null;
    }
  }

  async releaseLock(key: string, token: string): Promise<void> {
    try {
      await this.redisClient?.eval(RELEASE_LOCK_SCRIPT, 1, key, token);
    } catch (err) {
      this.logger.warn(
        { err, key },
        'Error releasing lock; it expires on its TTL',
      );
    }
  }

  // Polls the key until it has a value. Null when the timeout runs out or
  // Redis fails, so the caller can go to the source instead
  async waitFor<T>(
    key: string,
    timeoutMs: number,
    intervalMs: number,
  ): Promise<T | null> {
    const deadline = Date.now() + timeoutMs;
    try {
      while (this.redisClient && Date.now() < deadline) {
        await sleep(intervalMs);
        const data = await this.redisClient.get(key);
        if (data) return JSON.parse(data) as T;
      }
    } catch (err) {
      this.logger.warn({ err, key }, 'Error waiting for key in Redis');
    }
    return null;
  }

  getClient(): Redis | undefined {
    return this.redisClient;
  }

  onModuleDestroy() {
    if (this.redisClient) {
      this.redisClient.disconnect();
    }
  }
}
