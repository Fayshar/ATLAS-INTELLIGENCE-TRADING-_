import { isSyntheticSystemActor } from '../cloudAutonomyEngine.ts';

export function requiresHumanCashIntervention(params: {
  actorIdOrEmail?: string | null;
  operationType: 'DEPOSIT' | 'WITHDRAWAL' | 'L3_LIVE_PROMOTION' | 'PAPER_TRADE' | 'NON_CASH_OP';
}): { allowed: boolean; reason?: string } {
  if (
    params.operationType === 'DEPOSIT' ||
    params.operationType === 'WITHDRAWAL'
  ) {
    if (isSyntheticSystemActor(params.actorIdOrEmail)) {
      return {
        allowed: false,
        reason: 'CASH_TRANSACTIONS_ONLY policy prohibits autonomous/synthetic deposits or withdrawals.',
      };
    }
  }
  return { allowed: true };
}
