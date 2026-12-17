import { orchestrateAutonomousExecutionAndProgression } from '../../application/orchestrators/autonomyOrchestrator.ts';
import { evaluateProgressionGateUseCase } from '../../application/useCases/autonomy/EvaluateProgressionGate.ts';
import { runAutonomyCycleUseCase } from '../../application/useCases/autonomy/RunAutonomyCycle.ts';
import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';

export function bindAutonomyUseCases(runtime: AtlasRuntime) {
  return {
    runCycle: (options?: { targetSymbol?: string; forceMaintenance?: boolean; dispatchExternal?: boolean }) =>
      runAutonomyCycleUseCase(runtime, options),
    evaluateProgressionGate: (options?: { runAllAvailableSteps?: boolean; force?: boolean }) =>
      evaluateProgressionGateUseCase(runtime, options),
    orchestrateStep: (options?: { targetSymbol?: string; runAllAvailableSteps?: boolean }) =>
      orchestrateAutonomousExecutionAndProgression(runtime, options),
  };
}
