import { ServiceUnavailableError } from '@/core/errors/domain.error';
import { ConcurrencyLimiter } from './concurrency-limiter';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe('ConcurrencyLimiter', () => {
  it('should run at most maxConcurrent tasks and queue the rest in order', async () => {
    const limiter = new ConcurrencyLimiter(2, 2);
    const gates = [deferred(), deferred(), deferred(), deferred()];
    const started: number[] = [];
    const runs = gates.map((gate, i) =>
      limiter.run(async () => {
        started.push(i);
        await gate.promise;
        return i;
      }),
    );
    await Promise.resolve();
    expect(started).toEqual([0, 1]);

    gates[1].resolve();
    await expect(runs[1]).resolves.toBe(1);
    expect(started).toEqual([0, 1, 2]);

    gates.forEach((gate) => gate.resolve());
    await expect(Promise.all(runs)).resolves.toEqual([0, 1, 2, 3]);
  });

  it('should reject at once, without running the task, when the queue is full', async () => {
    const limiter = new ConcurrencyLimiter(1, 1, 3);
    const gate = deferred();
    const running = limiter.run(() => gate.promise);
    const queued = limiter.run(() => Promise.resolve('queued'));
    const task = vi.fn();

    const rejected = limiter.run(task);

    await expect(rejected).rejects.toThrow(ServiceUnavailableError);
    await expect(rejected).rejects.toMatchObject({ retryAfterSeconds: 3 });
    expect(task).not.toHaveBeenCalled();
    gate.resolve();
    await running;
    await expect(queued).resolves.toBe('queued');
  });

  it('should free the slot when a task fails', async () => {
    const limiter = new ConcurrencyLimiter(1, 0);

    await expect(
      limiter.run(() => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    await expect(limiter.run(() => Promise.resolve('next'))).resolves.toBe(
      'next',
    );
  });
});
