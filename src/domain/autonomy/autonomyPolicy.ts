import type { AutonomyLevel } from '../masGovernance.ts';
import { isLiveAutonomyLevel } from '../cloudAutonomyEngine.ts';

export interface AutonomyExecutionPolicyInput {
  autonomyLevel: AutonomyLevel;
  autopilotEnabled: boolean;
  activeTradingMode: 'MANUAL' | 'ASSISTED' | 'AUTO';
  killSwitchActive: boolean;
  killSwitchFsmState: string;
  envLiveTradingEnabled: boolean;
  masLiveTradingEnabled: boolean;
}

export interface AutonomyExecutionPolicyResult {
  canAutoTradePaper: boolean;
  canAutoTradeLive: boolean;
  reason: string;
}

export function evaluateAutonomyExecutionPolicy(
  input: AutonomyExecutionPolicyInput
): AutonomyExecutionPolicyResult {
  if (input.killSwitchActive || input.killSwitchFsmState !== 'ARMED') {
    return {
      canAutoTradePaper: false,
      canAutoTradeLive: false,
      reason: `Kill Switch ${input.killSwitchFsmState} blocks autonomous execution`,
    };
  }
  if (!input.autopilotEnabled || input.activeTradingMode === 'MANUAL') {
    return {
      canAutoTradePaper: false,
      canAutoTradeLive: false,
      reason: 'Autopilot disabled or activeTradingMode is MANUAL',
    };
  }

  const canAutoTradePaper =
    input.autonomyLevel !== 'L0_SHADOW_PAPER' &&
    (input.autonomyLevel === 'L2_GUARDED_PAPER_AUTO' ||
      isLiveAutonomyLevel(input.autonomyLevel) ||
      input.autonomyLevel === 'L1_ASSISTED_COPILOT');

  const canAutoTradeLive =
    isLiveAutonomyLevel(input.autonomyLevel) &&
    input.envLiveTradingEnabled &&
    input.masLiveTradingEnabled;

  return {
    canAutoTradePaper,
    canAutoTradeLive,
    reason: canAutoTradeLive
      ? `Autonomous live + paper execution active at ${input.autonomyLevel}`
      : canAutoTradePaper
      ? `Autonomous paper/sandbox execution active at ${input.autonomyLevel}`
      : `Observe-only at ${input.autonomyLevel}`,
  };
}
