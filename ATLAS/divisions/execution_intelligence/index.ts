// Division 08 — Execution Intelligence & OMS (Canonical Facade)
// Owns: 12-State Order Lifecycle FSM (+ Blueprint VALIDATED alias), Execution Gateway, Broker Integration & Reconciliation.
// Strictly requires a verified single-use grant from 07_RISK_GUARDIAN prior to dispatch.

export * from '../../../src/domain/orderLifecycleFsm.ts';
export * from '../../../src/domain/brokerIntegration.ts';
export * from '../../../src/domain/brokerCapabilityRegistry.ts';
export {
  buildOmsExecutionEventV1,
  type OmsExecutionEventBaseV1,
  type OmsLifecycleEventType,
} from '../../../src/domain/contracts.ts';

import type { ExecutionOrderState12 } from '../../../src/domain/orderLifecycleFsm.ts';

export type BlueprintOrderLifecycleState =
  | 'CREATED'
  | 'VALIDATED'
  | 'SUBMITTED'
  | 'ACKNOWLEDGED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'UNKNOWN'
  | 'RECONCILIATION_REQUIRED';

export function toBlueprintOrderState(state: ExecutionOrderState12): BlueprintOrderLifecycleState {
  if (state === 'PENDING_SUBMISSION') return 'VALIDATED';
  if (state === 'CANCEL_PENDING') return 'ACKNOWLEDGED';
  return state;
}

export const DIVISION_ID = '08_EXECUTION_INTELLIGENCE' as const;
