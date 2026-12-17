export interface ManagedWorkerHandle {
  workerId: string;
  intervalMs: number;
  stop: () => void;
  getStats: () => {
    runs: number;
    errors: number;
    lastRunAtUtc: string | null;
    lastDurationMs: number;
  };
}

export function startManagedWorker(params: {
  workerId: string;
  intervalMs: number;
  runImmediately?: boolean;
  tick: () => Promise<void> | void;
}): ManagedWorkerHandle {
  let running = false;
  let stopped = false;
  let runs = 0;
  let errors = 0;
  let lastRunAtUtc: string | null = null;
  let lastDurationMs = 0;

  const executeTick = async () => {
    if (stopped || running) return;
    running = true;
    const started = performance.now();
    try {
      await params.tick();
      runs += 1;
      lastRunAtUtc = new Date().toISOString();
    } catch (err) {
      errors += 1;
      console.warn(
        `[ATLAS Worker:${params.workerId}] tick failed:`,
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      lastDurationMs = Number((performance.now() - started).toFixed(2));
      running = false;
    }
  };

  if (params.runImmediately) {
    void executeTick();
  }

  const timer = setInterval(() => {
    void executeTick();
  }, Math.max(500, params.intervalMs));
  timer.unref();

  return {
    workerId: params.workerId,
    intervalMs: params.intervalMs,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    getStats: () => ({
      runs,
      errors,
      lastRunAtUtc,
      lastDurationMs,
    }),
  };
}
