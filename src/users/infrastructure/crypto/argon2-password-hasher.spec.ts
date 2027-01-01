import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { ServiceUnavailableError } from '@/core/errors/domain.error';
import {
  Argon2PasswordHasher,
  defaultArgon2Concurrency,
} from './argon2-password-hasher';
import { argon2Options } from './argon2-options';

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

  it('should report only the argon2 time, without the wait in the queue', async () => {
    const single = new Argon2PasswordHasher(
      config({ ARGON2_MAX_CONCURRENCY: 1, ARGON2_MAX_QUEUE: 1 }),
    );
    let release!: () => void;
    const holding = single.runInQueue(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const hash = await hasher.hash('password123');
    const samples: number[] = [];
    const queued = single.verify(hash, 'password123', (ms) => samples.push(ms));

    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await holding;

    await expect(queued).resolves.toBe(true);
    expect(samples).toHaveLength(1);
    expect(samples[0]).toBeGreaterThan(0);
    expect(samples[0]).toBeLessThan(300);
    const hashed: number[] = [];
    await single.hash('password123', (ms) => hashed.push(ms));
    expect(hashed).toHaveLength(1);
  });

  it('should run a task in the same queue and refuse it with a 503 when full', async () => {
    const limited = new Argon2PasswordHasher(
      config({ ARGON2_MAX_CONCURRENCY: 1, ARGON2_MAX_QUEUE: 0 }),
    );
    const running = limited.hash('password123');

    const task = vi.fn(() => Promise.resolve());

    await expect(limited.runInQueue(task)).rejects.toThrow(
      ServiceUnavailableError,
    );
    expect(task).not.toHaveBeenCalled();
    await running;
    await limited.runInQueue(task);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('should refuse a hash beyond the queue with a 503 error', async () => {
    const limited = new Argon2PasswordHasher(
      config({ ARGON2_MAX_CONCURRENCY: 1, ARGON2_MAX_QUEUE: 0 }),
    );
    const hash = await hasher.hash('x');
    const running = limited.hash('password123');

    await expect(limited.verify(hash, 'x')).rejects.toThrow(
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
