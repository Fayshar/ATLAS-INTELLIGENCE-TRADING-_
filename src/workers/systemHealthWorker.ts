import { runAaciSupervisorSweep } from '../application/useCases/intelligence/EvaluateIntelligence.ts';
import type { AtlasRuntime } from '../server/state/atlasRuntime.ts';
import { startManagedWorker, type ManagedWorkerHandle } from './workerRuntime.ts';

export function startSystemHealthWorker(
  runtime: AtlasRuntime,
  options: { intervalMs?: number } = {}
): ManagedWorkerHandle {
  const intervalMs = options.intervalMs ?? 6000;
  return startManagedWorker({
    workerId: 'aaci-supervisor-health',
    intervalMs,
    runImmediately: true,
    tick: async () => {
      await runAaciSupervisorSweep(runtime, {
        symbol: 'BTC/USD',
        includeAiBriefing: false,
        broadcast: runtime.wsClients.size > 0,
      });
    },
  });
}
