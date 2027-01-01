import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { ServiceUnavailableError } from '@/core/errors/domain.error';
import {
  Argon2PasswordHasher,
  defaultArgon2Concurrency,
} from './argon2-password-hasher';
import { argon2Options } from './argon2-options';

// The real argon2, with hash replaceable per test
vi.mock('argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof argon2>();
  return { ...actual, hash: vi.fn(actual.hash) };
});

const config = (values: Record<string, number> = {}) =>
  new ConfigService({
    ARGON2_MEMORY_KIB: 19456,
    ARGON2_TIME_COST: 2,
    ARGON2_PARALLELISM: 1,
    ...values,
  });

describe('Argon2PasswordHasher', () => {
  const hasher = new Argon2PasswordHasher(config());
  const parameters = (hash: string) => hash.split('$').slice(0, 4);

  it('should hash with argon2id and the configured parameters', async () => {
    expect(parameters(await hasher.hash('password123'))).toEqual([
      '',
      'argon2id',
      'v=19',
      'm=19456,t=2,p=1',
    ]);
  });

  it('should verify only the password that was hashed', async () => {
    const hash = await hasher.hash('password123');

    await expect(hasher.verify(hash, 'password123')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'other')).resolves.toBe(false);
  });

  it('should still verify a hash made with the old parameters', async () => {
    const legacy = await argon2.hash('password123', {
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 4,
    });

    await expect(hasher.verify(legacy, 'password123')).resolves.toBe(true);
    expect(hasher.needsRehash(legacy)).toBe(true);
    expect(hasher.needsRehash(await hasher.hash('password123'))).toBe(false);
  });

  it.each([undefined, null, ''])('should reject a missing hash (%p)', (hash) =>
    expect(hasher.verify(hash, 'password123')).resolves.toBe(false),
  );

  it('should check a missing hash against a dummy hash as expensive as a real one', async () => {
    await hasher.verify(undefined, 'password123');
    const dummy = await hasher['dummy']();

    expect(parameters(dummy)).toEqual(
      parameters(await hasher.hash('password123')),
    );
    await expect(hasher['dummy']()).resolves.toBe(dummy);
  });

  it('should not keep a failed dummy hash', async () => {
    const fresh = new Argon2PasswordHasher(config());
    vi.mocked(argon2.hash).mockRejectedValueOnce(new Error('out of memory'));

    await expect(fresh.verify(undefined, 'x')).rejects.toThrow('out of memory');
    await expect(fresh.verify(undefined, 'x')).resolves.toBe(false);
  });

  it('should refuse a hash beyond the queue with a 503 error', async () => {
    const limited = new Argon2PasswordHasher(
      config({ ARGON2_MAX_CONCURRENCY: 1, ARGON2_MAX_QUEUE: 0 }),
    );
    const running = limited.hash('password123');

    await expect(limited.verify(undefined, 'x')).rejects.toThrow(
      ServiceUnavailableError,
    );
    await running;
  });

  it('should map the environment to argon2 options', () => {
    expect(
      argon2Options({
        ARGON2_MEMORY_KIB: 1024,
        ARGON2_TIME_COST: 3,
        ARGON2_PARALLELISM: 2,
      }),
    ).toEqual({
      type: argon2.argon2id,
      memoryCost: 1024,
      timeCost: 3,
      parallelism: 2,
    });
  });
});

describe('defaultArgon2Concurrency', () => {
  it.each([
    [2, 4, 2],
    [8, 4, 3],
    [8, 16, 8],
    [1, 1, 1],
  ])(
    'should use %i CPUs with a pool of %i threads as %i',
    (cpus, pool, expected) =>
      expect(defaultArgon2Concurrency(cpus, pool)).toBe(expected),
  );

  it('should read UV_THREADPOOL_SIZE, 4 when unset', () => {
    vi.stubEnv('UV_THREADPOOL_SIZE', '');
    expect(defaultArgon2Concurrency(16)).toBe(3);
    vi.stubEnv('UV_THREADPOOL_SIZE', '10');
    expect(defaultArgon2Concurrency(16)).toBe(9);
    vi.unstubAllEnvs();
    expect(defaultArgon2Concurrency()).toBeGreaterThanOrEqual(1);
  });
});
