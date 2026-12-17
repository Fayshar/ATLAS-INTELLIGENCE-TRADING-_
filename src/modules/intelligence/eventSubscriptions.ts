import { runAaciSupervisorSweep } from '../../application/useCases/intelligence/EvaluateIntelligence.ts';
import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';

export function registerIntelligenceEventSubscriptions(runtime: AtlasRuntime) {
  return {
    onSystemHealthChange: (symbol = 'BTC/USD') =>
      runAaciSupervisorSweep(runtime, { symbol, includeAiBriefing: true, emitEvent: true }),
  };
}
