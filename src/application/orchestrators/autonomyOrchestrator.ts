import type { AtlasRuntime } from '../../server/state/atlasRuntime.ts';
import {
  evaluateProgressionGateUseCase,
  type EvaluateProgressionGateResult,
} from '../useCases/autonomy/EvaluateProgressionGate.ts';
import {
  runAutonomyCycleUseCase,
  type RunAutonomyCycleOutput,
} from '../useCases/autonomy/RunAutonomyCycle.ts';

export interface AutonomyOrchestratorStepResult {
  autonomyCycle: RunAutonomyCycleOutput;
  progressionGate: EvaluateProgressionGateResult;
}

export async function orchestrateAutonomousExecutionAndProgression(
  runtime: AtlasRuntime,
  options: {
    targetSymbol?: string;
    nowMs?: number;
    runAllAvailableSteps?: boolean;
    dispatchExternal?: boolean;
  } = {}
): Promise<AutonomyOrchestratorStepResult> {
  const nowMs = options.nowMs ?? Date.now();
  const autonomyCycle = await runAutonomyCycleUseCase(runtime, {
    targetSymbol: options.targetSymbol,
    dispatchExternal: options.dispatchExternal,
    nowMs,
  });
  const progressionGate = await evaluateProgressionGateUseCase(runtime, {
    nowMs,
    runAllAvailableSteps: options.runAllAvailableSteps,
  });
  runtime.evaluateAndPersistDualLanes();
  return {
    autonomyCycle,
    progressionGate,
  };
}
