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
