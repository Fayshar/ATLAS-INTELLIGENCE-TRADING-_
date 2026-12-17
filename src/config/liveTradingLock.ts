import type { SharedAutonomyLevel } from '../shared/enums/autonomyLevel.ts';

export interface LiveTradingLockEvaluationInput {
  autonomyLevel: SharedAutonomyLevel;
  masLiveTradingEnabled: boolean;
  killSwitchActive: boolean;
  killSwitchFsmState: string;
  allReleaseGatesPassed: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface LiveTradingLockStatus {
  liveOrderSubmissionAllowed: boolean;
  envLiveFlagEnabled: boolean;
  reason: string;
  blockers: string[];
}

export function isLiveAutonomyTier(level: SharedAutonomyLevel): boolean {
  return (
    level === 'L3_SUPERVISED_LIVE' ||
    level === 'L4_BOUNDED_AUTO_LIVE' ||
    level === 'L5_FULL_AUTONOMOUS'
  );
}

/**
 * Invariant Gate: Real-money live execution is FAIL-CLOSED unless ALL conditions pass:
 *  1) process.env.ATLAS_LIVE_TRADING_ENABLED === 'true'
 *  2) MAS autonomyLevel >= L3_SUPERVISED_LIVE and masLiveTradingEnabled === true
 *  3) Kill Switch FSM === 'ARMED' and killSwitchActive === false
 *  4) Release Gates A–F all PASS
 */
export function evaluateLiveTradingLock(
  input: LiveTradingLockEvaluationInput
): LiveTradingLockStatus {
  const env = input.env ?? process.env;
  const envLiveFlagEnabled = env.ATLAS_LIVE_TRADING_ENABLED === 'true';
  const blockers: string[] = [];

  if (!envLiveFlagEnabled) {
    blockers.push('ATLAS_LIVE_TRADING_ENABLED !== "true"');
  }
  if (!isLiveAutonomyTier(input.autonomyLevel)) {
    blockers.push(`Autonomy tier ${input.autonomyLevel} is below L3_SUPERVISED_LIVE`);
  }
  if (!input.masLiveTradingEnabled) {
    blockers.push('MAS governance liveTradingEnabled is false');
  }
  if (input.killSwitchActive || input.killSwitchFsmState !== 'ARMED') {
    blockers.push(`Kill Switch FSM is ${input.killSwitchFsmState} (active=${input.killSwitchActive})`);
  }
  if (!input.allReleaseGatesPassed) {
    blockers.push('Release Gates A–F not yet verified');
  }

  const allowed = blockers.length === 0;
  return {
    liveOrderSubmissionAllowed: allowed,
    envLiveFlagEnabled,
    reason: allowed
      ? 'Live trading gate unlocked under Release Gates A–F and ATLAS_LIVE_TRADING_ENABLED=true'
      : blockers.join(' · '),
    blockers,
  };
}
