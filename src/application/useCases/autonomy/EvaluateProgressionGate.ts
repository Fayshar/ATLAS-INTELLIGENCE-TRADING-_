import { autoApproveNonCashAaciQueue } from '../../../server/services/aaciService.ts';
import {
  stepAutonomousProgression,
  type AutonomousProgressionOptions,
  type AutonomousProgressionStepResult,
} from '../../../server/services/autonomousProgressionService.ts';
import {
  evaluateAndEnforceCloudWatchdog,
  type CloudWatchdogExecutionResult,
} from '../../../server/services/cloudAutonomyService.ts';
import type { AtlasRuntime } from '../../../server/state/atlasRuntime.ts';

export interface EvaluateProgressionGateResult {
  watchdog: CloudWatchdogExecutionResult;
  aaciApproved: { approvedRecommendations: number; approvedCommands: number };
  progression: AutonomousProgressionStepResult;
}

export async function evaluateProgressionGateUseCase(
  runtime: AtlasRuntime,
  options: AutonomousProgressionOptions = {}
): Promise<EvaluateProgressionGateResult> {
  const nowMs = options.nowMs ?? Date.now();
  const watchdog = evaluateAndEnforceCloudWatchdog(runtime, { nowMs });
  const aaciApproved = autoApproveNonCashAaciQueue(runtime, nowMs);
  const progression = await stepAutonomousProgression(runtime, options);

  return {
    watchdog,
    aaciApproved,
    progression,
  };
}
