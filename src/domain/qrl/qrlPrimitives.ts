// Pure Domain Layer — Shared QRL Primitives (Zero I/O, Zero Framework Dependencies)

export interface QrlOhlcvBar {
  timestampMs: number;
  timeframeDurationMs: number;
  dateUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  spreadPrice?: number;
  isNewsWindow?: boolean;
}

/**
 * Deterministic seeded PRNG (Mulberry32) for reproducible Monte Carlo & 10k Randomized Benchmarks.
 */
export function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
