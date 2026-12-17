export interface DomainClock {
  nowMs(): number;
  nowIso(): string;
}

export const pureSystemClock: DomainClock = {
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
};
