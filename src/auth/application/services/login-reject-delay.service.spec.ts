/* eslint-disable @typescript-eslint/unbound-method */
import type { ConfigService } from '@nestjs/config';
import type { Mocked } from 'vitest';
import type { PasswordHasher } from '@/users/domain/password-hasher';
import {
  EMA_ALPHA,
  LoginRejectDelay,
  OUTLIER_STREAK,
} from './login-reject-delay.service';

describe('LoginRejectDelay', () => {
  let floorMs: number;
  let hasher: Mocked<PasswordHasher>;
  let delay: LoginRejectDelay;

  // The smallest delay: the jitter adds 0 to 10% on top
  const baseOf = () =>
    Math.min(...Array.from({ length: 200 }, () => delay.delayMs()));

  beforeEach(() => {
    floorMs = 0;
    hasher = { hash: vi.fn().mockResolvedValue('hash'), verify: vi.fn() };
    delay = new LoginRejectDelay(
      { getOrThrow: () => floorMs } as unknown as ConfigService,
      hasher,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('waits the AUTH_LOGIN_REJECT_DELAY_MS floor before any sample', () => {
    floorMs = 100;
    const delays = Array.from({ length: 200 }, () => delay.delayMs());

    expect(Math.min(...delays)).toBeGreaterThanOrEqual(100);
    expect(Math.max(...delays)).toBeLessThanOrEqual(110);
    // The jitter does vary
    expect(new Set(delays).size).toBeGreaterThan(1);
  });

  it('starts the average on the first sample and moves it by alpha', () => {
    delay.record(20);
    expect(baseOf()).toBe(20);

    delay.record(30);
    expect(baseOf()).toBe(Math.round(20 + EMA_ALPHA * 10));
  });

  it('keeps the floor when the average is below it', () => {
    floorMs = 50;
    delay.record(20);

    expect(baseOf()).toBe(50);
  });

  it('discards a lone sample over 5x the average (a GC pause)', () => {
    delay.record(20);
    delay.record(500);
    delay.record(20);
    delay.record(500);

    expect(baseOf()).toBe(20);
  });

  it('climbs back when the first value was far too low', () => {
    delay.record(1);
    for (let i = 1; i < OUTLIER_STREAK; i++) delay.record(100);
    // Still discarded: could be pauses
    expect(baseOf()).toBe(1);

    for (let i = 0; i < 60; i++) delay.record(100);
    expect(baseOf()).toBeGreaterThanOrEqual(95);
  });

  it('times a check with the clock, also when it throws', async () => {
    delay.record(20);
    const now = vi
      .spyOn(performance, 'now')
      .mockReturnValueOnce(1000)
      .mockReturnValueOnce(1030)
      .mockReturnValueOnce(2000)
      .mockReturnValueOnce(2030);

    await expect(delay.time(() => Promise.resolve(true))).resolves.toBe(true);
    await expect(
      delay.time(() => Promise.reject(new Error('argon2'))),
    ).rejects.toThrow('argon2');

    expect(now).toHaveBeenCalledTimes(4);
    // 20 -> 21 -> 21.9
    expect(baseOf()).toBe(22);
  });

  it('starts the average on boot with one hash of a random password', async () => {
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValueOnce(40);

    await delay.onApplicationBootstrap();

    expect(hasher.hash).toHaveBeenCalledTimes(1);
    expect(hasher.hash.mock.calls[0][0]).toMatch(/^[a-f0-9]{32}$/);
    expect(hasher.verify).not.toHaveBeenCalled();
    expect(baseOf()).toBe(40);
  });

  it('waits the delay on a timer', async () => {
    vi.useFakeTimers();
    floorMs = 100;
    let done = false;
    const waiting = delay.wait().then(() => (done = true));

    await vi.advanceTimersByTimeAsync(99);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(11);
    await waiting;
    expect(done).toBe(true);
  });
});
