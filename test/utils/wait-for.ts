/**
 * Polls `probe` until it returns a non-null value, for side effects written
 * asynchronously (e.g. @OnEvent listeners). Fails after `timeoutMs` instead
 * of relying on a fixed sleep.
 */
export async function waitFor<T>(
  probe: () => Promise<T | null | undefined>,
  { timeoutMs = 2000, intervalMs = 20 } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== null && value !== undefined) return value;
    if (Date.now() > deadline) {
      throw new Error(`waitFor: condition not met within ${timeoutMs}ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
