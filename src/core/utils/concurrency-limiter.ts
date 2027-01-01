import { ServiceUnavailableError } from '@/core/errors/domain.error';

/**
 * Runs at most `maxConcurrent` tasks at a time, in arrival order; up to
 * `maxQueue` more wait for a slot, and beyond that `run` rejects at once with
 * a ServiceUnavailableError (503 with Retry-After) without running the task.
 */
export class ConcurrencyLimiter {
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueue: number,
    private readonly retryAfterSeconds = 1,
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.running < this.maxConcurrent) {
      this.running += 1;
    } else if (this.waiting.length < this.maxQueue) {
      // The slot is handed over by the task that finishes (see finally)
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      throw new ServiceUnavailableError(
        'Service temporarily unavailable, please retry',
        this.retryAfterSeconds,
      );
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running -= 1;
    }
  }
}
