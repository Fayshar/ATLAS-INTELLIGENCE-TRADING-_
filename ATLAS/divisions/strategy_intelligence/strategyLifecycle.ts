// Pure Domain Layer — 8-State Strategy Lifecycle (Blueprint v1.0, p.5)
// Lifecycle: DISCOVERED -> RESEARCHED -> VALIDATED -> PAPER_TRADING -> APPROVED -> ACTIVE -> MONITORED -> RETIRED

import type { Strategy } from '../../../src/types/atlas.ts';

export type BlueprintStrategyLifecycleState =
  | 'DISCOVERED'
  | 'RESEARCHED'
  | 'VALIDATED'
  | 'PAPER_TRADING'
  | 'APPROVED'
  | 'ACTIVE'
  | 'MONITORED'
  | 'RETIRED';

export const STRATEGY_LIFECYCLE_ORDER: readonly BlueprintStrategyLifecycleState[] = [
  'DISCOVERED',
  'RESEARCHED',
  'VALIDATED',
  'PAPER_TRADING',
  'APPROVED',
  'ACTIVE',
  'MONITORED',
  'RETIRED',
];

export const ALLOWED_STRATEGY_TRANSITIONS: Record<
  BlueprintStrategyLifecycleState,
  readonly BlueprintStrategyLifecycleState[]
> = {
  DISCOVERED: ['RESEARCHED', 'RETIRED'],
  RESEARCHED: ['VALIDATED', 'RETIRED'],
  VALIDATED: ['PAPER_TRADING', 'RETIRED'],
  PAPER_TRADING: ['APPROVED', 'RESEARCHED', 'RETIRED'],
  APPROVED: ['ACTIVE', 'PAPER_TRADING', 'RETIRED'],
  ACTIVE: ['MONITORED', 'RETIRED'],
  MONITORED: ['ACTIVE', 'PAPER_TRADING', 'RETIRED'],
  RETIRED: [],
};

export function mapUiStrategyToLifecycleState(
  strategy: Pick<Strategy, 'stage' | 'status'>
): BlueprintStrategyLifecycleState {
  if (strategy.stage === 'BACKTEST') {
    return strategy.status === 'ACTIVE' ? 'VALIDATED' : 'RESEARCHED';
  }
  if (strategy.stage === 'PAPER') {
    return strategy.status === 'ACTIVE' ? 'PAPER_TRADING' : 'APPROVED';
  }
  return strategy.status === 'ACTIVE' ? 'MONITORED' : 'APPROVED';
}

export function canTransitionStrategyLifecycle(
  from: BlueprintStrategyLifecycleState,
  to: BlueprintStrategyLifecycleState
): boolean {
  return ALLOWED_STRATEGY_TRANSITIONS[from]?.includes(to) ?? false;
}

export function mapTenStagePhaseToBlueprintLifecycle(
  phase:
    | 'MARKET_PATTERN_DISCOVERY'
    | 'HYPOTHESIS_GENERATION'
    | 'FEATURE_SELECTION'
    | 'EXPERIMENT_REGISTRATION'
    | 'BACKTESTING'
    | 'STATISTICAL_VALIDATION'
    | 'OUT_OF_SAMPLE_TESTING'
    | 'SHADOW_EVALUATION'
    | 'PERFORMANCE_DEGRADATION_DETECTION'
    | 'SUSPENDED_RETIRED'
): BlueprintStrategyLifecycleState {
  switch (phase) {
    case 'MARKET_PATTERN_DISCOVERY':
      return 'DISCOVERED';
    case 'HYPOTHESIS_GENERATION':
    case 'FEATURE_SELECTION':
    case 'EXPERIMENT_REGISTRATION':
    case 'BACKTESTING':
      return 'RESEARCHED';
    case 'STATISTICAL_VALIDATION':
    case 'OUT_OF_SAMPLE_TESTING':
      return 'VALIDATED';
    case 'SHADOW_EVALUATION':
      return 'PAPER_TRADING';
    case 'PERFORMANCE_DEGRADATION_DETECTION':
      return 'MONITORED';
    case 'SUSPENDED_RETIRED':
      return 'RETIRED';
  }
}
