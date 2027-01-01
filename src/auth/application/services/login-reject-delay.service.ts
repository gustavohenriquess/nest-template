import { randomBytes, randomInt } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '@/users/domain/password-hasher';

export const EMA_ALPHA = 0.1;
// A sample this many times the average is a GC pause or a hiccup, unless
// OUTLIER_STREAK of them come in a row: then the average was too low
export const OUTLIER_FACTOR = 5;
export const OUTLIER_STREAK = 3;

/**
 * How long a refusal without argon2 (unknown e-mail, locked account) waits:
 * an average (EMA, per instance) of the real argon2 checks, never under
 * AUTH_LOGIN_REJECT_DELAY_MS, plus up to 10% at random.
 */
@Injectable()
export class LoginRejectDelay implements OnApplicationBootstrap {
  private averageMs: number | null = null;
  private outliers = 0;

  constructor(
    private readonly configService: ConfigService,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
  ) {}

  // One hash of a random password gives the first value
  async onApplicationBootstrap(): Promise<void> {
    await this.time(() =>
      this.passwordHasher.hash(randomBytes(16).toString('hex')),
    );
  }

  /** Runs an argon2 call and adds how long it took to the average. */
  async time<T>(check: () => Promise<T>): Promise<T> {
    const startedAt = performance.now();
    try {
      return await check();
    } finally {
      this.record(performance.now() - startedAt);
    }
  }

  record(sampleMs: number): void {
    if (this.averageMs === null) {
      this.averageMs = sampleMs;
      return;
    }
    if (sampleMs > this.averageMs * OUTLIER_FACTOR) {
      this.outliers += 1;
      if (this.outliers < OUTLIER_STREAK) return;
    } else {
      this.outliers = 0;
    }
    this.averageMs += EMA_ALPHA * (sampleMs - this.averageMs);
  }

  delayMs(): number {
    const floorMs = this.configService.getOrThrow<number>(
      'AUTH_LOGIN_REJECT_DELAY_MS',
    );
    const delayMs = Math.round(Math.max(floorMs, this.averageMs ?? 0));
    return delayMs + randomInt(Math.floor(delayMs / 10) + 1);
  }

  wait(): Promise<void> {
    return sleep(this.delayMs());
  }
}
