/* eslint-disable @typescript-eslint/unbound-method */
import { createHash } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import type { CacheService } from '@/core/cache/cache.service';
import {
  LOCKOUT_FAILURE_SCRIPT,
  RedisLoginLockout,
} from './redis-login-lockout';

const config: Record<string, number> = {
  AUTH_LOCKOUT_WINDOW: 900_000,
  AUTH_LOCKOUT_MAX_ATTEMPTS: 5,
  AUTH_LOCKOUT_BASE_DURATION: 60_000,
  AUTH_LOCKOUT_MAX_DURATION: 900_000,
};
const hash = createHash('sha256').update('user@test.com').digest('hex');
const counterKey = `auth:lockout:${hash}`;
const lockKey = `auth:lockout:${hash}:locked`;

describe('RedisLoginLockout', () => {
  const logger = { warn: vi.fn() } as unknown as PinoLogger;
  const configService = {
    getOrThrow: (key: string) => config[key],
  } as unknown as ConfigService;
  const lockoutWith = (client: unknown) =>
    new RedisLoginLockout(
      { getClient: () => client } as unknown as CacheService,
      configService,
      logger,
    );
  const redisError = new Error('Connection is closed.');

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('isLocked', () => {
    it('reads the lock key of the hashed, normalized e-mail', async () => {
      const exists = vi.fn().mockResolvedValue(1);

      await expect(
        lockoutWith({ exists }).isLocked('  User@Test.com '),
      ).resolves.toBe(true);
      expect(exists).toHaveBeenCalledWith(lockKey);
    });

    it('is false when the key does not exist', async () => {
      const exists = vi.fn().mockResolvedValue(0);
      await expect(
        lockoutWith({ exists }).isLocked('user@test.com'),
      ).resolves.toBe(false);
    });

    it('is false without Redis', async () => {
      await expect(
        lockoutWith(undefined).isLocked('user@test.com'),
      ).resolves.toBe(false);
    });

    it('fails open and warns when Redis fails', async () => {
      const exists = vi.fn().mockRejectedValue(redisError);
      await expect(
        lockoutWith({ exists }).isLocked('user@test.com'),
      ).resolves.toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(
        { err: redisError },
        'Login lockout check in Redis failed',
      );
    });
  });

  describe('registerFailure', () => {
    it('runs the script with both keys and the limits', async () => {
      const evalScript = vi.fn().mockResolvedValue(60_000);

      await expect(
        lockoutWith({ eval: evalScript }).registerFailure('user@test.com'),
      ).resolves.toBe(60_000);
      expect(evalScript).toHaveBeenCalledWith(
        LOCKOUT_FAILURE_SCRIPT,
        2,
        counterKey,
        lockKey,
        900_000,
        5,
        60_000,
        900_000,
      );
    });

    it('is 0 without Redis', async () => {
      await expect(
        lockoutWith(undefined).registerFailure('user@test.com'),
      ).resolves.toBe(0);
    });

    it('fails open and warns when Redis fails', async () => {
      const evalScript = vi.fn().mockRejectedValue(redisError);
      await expect(
        lockoutWith({ eval: evalScript }).registerFailure('user@test.com'),
      ).resolves.toBe(0);
      expect(logger.warn).toHaveBeenCalledWith(
        { err: redisError },
        'Login lockout count in Redis failed',
      );
    });
  });

  describe('reset', () => {
    it('deletes the counter and the lock', async () => {
      const del = vi.fn().mockResolvedValue(1);
      await lockoutWith({ del }).reset('user@test.com');
      expect(del).toHaveBeenCalledWith(counterKey, lockKey);
    });

    it('does nothing without Redis', async () => {
      await expect(
        lockoutWith(undefined).reset('user@test.com'),
      ).resolves.toBeUndefined();
    });

    it('warns when Redis fails', async () => {
      const del = vi.fn().mockRejectedValue(redisError);
      await lockoutWith({ del }).reset('user@test.com');
      expect(logger.warn).toHaveBeenCalledWith(
        { err: redisError },
        'Login lockout reset in Redis failed',
      );
    });
  });
});
