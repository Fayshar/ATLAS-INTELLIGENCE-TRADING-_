import { evaluateLiveTradingLock } from '../../config/liveTradingLock.ts';
import {
  selectBestProviderForSymbol,
  submitExternalBrokerOrder,
} from '../../lib/brokerExecutionAdapters.ts';
import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';
import { buildPhase3ReadinessOverview } from '../../server/services/productionService.ts';

export function createAutonomyAdapters(runtime: AtlasRuntime) {
  return {
    getLiveTradingLockStatus: () => {
      const mas = runtime.getMasGovernanceState();
      const phase3 = buildPhase3ReadinessOverview(runtime);
      return evaluateLiveTradingLock({
        autonomyLevel: mas.autonomyLevel,
        masLiveTradingEnabled: mas.liveTradingEnabled,
        killSwitchActive: runtime.systemState.killSwitchActive,
        killSwitchFsmState: runtime.getKillSwitchFsm().state,
        allReleaseGatesPassed: phase3.allSixGatesPassed,
      });
    },
    selectExternalRoute: (symbol: string) => selectBestProviderForSymbol(symbol),
    submitExternalOrder: submitExternalBrokerOrder,
  };
}
