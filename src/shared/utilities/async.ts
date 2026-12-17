import { computeExponentialBackoffMs } from './backoff.ts';
import { sleep } from './sleep.ts';

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; baseMs?: number; maxMs?: number } = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (attempt + 1 < maxAttempts) {
        await sleep(computeExponentialBackoffMs({ attempt, baseMs: options.baseMs, maxMs: options.maxMs }));
      }
    }
  }
  throw lastErr;
}
