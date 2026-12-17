import {
  getLatestSupervisorReport,
  runAaciSupervisorSweep,
} from '../../application/useCases/intelligence/EvaluateIntelligence.ts';
import { evaluateAndSyncAaciState } from '../../server/services/aaciService.ts';
import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';

export function bindIntelligenceUseCases(runtime: AtlasRuntime) {
  return {
    syncAaciContext: (symbol = 'BTC/USD') => evaluateAndSyncAaciState(runtime, { symbol }),
    runSupervisorSweep: (options?: {
      symbol?: string;
      includeAiBriefing?: boolean;
      broadcast?: boolean;
      emitEvent?: boolean;
    }) => runAaciSupervisorSweep(runtime, options),
    getLatestSupervisorReport: () => getLatestSupervisorReport(runtime),
  };
}
