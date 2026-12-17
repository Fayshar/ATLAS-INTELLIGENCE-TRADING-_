import { elapsedMsSince, monotonicNowMs } from '../shared/time/monotonic.ts';

export interface SpanRecord {
  spanName: string;
  correlationId?: string;
  durationMs: number;
  ok: boolean;
  error?: string;
  recordedAtUtc: string;
}

const recentSpans: SpanRecord[] = [];

export function runWithSpan<T>(
  spanName: string,
  fn: () => T,
  correlationId?: string
): T {
  const start = monotonicNowMs();
  try {
    const out = fn();
    recentSpans.unshift({
      spanName,
      correlationId,
      durationMs: elapsedMsSince(start),
      ok: true,
      recordedAtUtc: new Date().toISOString(),
    });
    if (recentSpans.length > 100) recentSpans.length = 100;
    return out;
  } catch (err) {
    recentSpans.unshift({
      spanName,
      correlationId,
      durationMs: elapsedMsSince(start),
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      recordedAtUtc: new Date().toISOString(),
    });
    if (recentSpans.length > 100) recentSpans.length = 100;
    throw err;
  }
}

export function getRecentSpans(): readonly SpanRecord[] {
  return recentSpans;
}
