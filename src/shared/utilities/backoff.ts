export function computeExponentialBackoffMs(params: {
  attempt: number;
  baseMs?: number;
  maxMs?: number;
  jitterRatio?: number;
}): number {
  const baseMs = Math.max(50, params.baseMs ?? 500);
  const maxMs = Math.max(baseMs, params.maxMs ?? 30_000);
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, params.attempt));
  const jitterRatio = Math.max(0, Math.min(0.5, params.jitterRatio ?? 0.15));
  const jitter = exp * jitterRatio * (Math.random() * 2 - 1);
  return Math.max(baseMs, Math.round(exp + jitter));
}
