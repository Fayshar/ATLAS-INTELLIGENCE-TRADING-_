export interface Clock {
  nowMs(): number;
  nowIso(): string;
}

export const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
};

export function createFixedClock(fixedMs: number): Clock {
  return {
    nowMs: () => fixedMs,
    nowIso: () => new Date(fixedMs).toISOString(),
  };
}
