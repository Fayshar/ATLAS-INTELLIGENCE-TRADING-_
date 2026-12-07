// Pure Domain Layer — 12-State Execution Order Lifecycle FSM (Zero I/O, Zero Framework Dependencies)
// Spec Sec 08: Strict transitions + ZERO blind retries on UNKNOWN (halts symbol until reconciliation).

export type ExecutionOrderState12 =
  | 'CREATED'
  | 'PENDING_SUBMISSION'
  | 'SUBMITTED'
  | 'ACKNOWLEDGED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCEL_PENDING'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'UNKNOWN'
  | 'RECONCILIATION_REQUIRED';

export const TERMINAL_ORDER_STATES_12: readonly ExecutionOrderState12[] = [
  'FILLED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
];

export const ALLOWED_ORDER_TRANSITIONS_12: Record<
  ExecutionOrderState12,
  readonly ExecutionOrderState12[]
> = {
  CREATED: ['PENDING_SUBMISSION', 'REJECTED', 'CANCELLED'],
  PENDING_SUBMISSION: ['SUBMITTED', 'REJECTED', 'UNKNOWN', 'CANCELLED', 'RECONCILIATION_REQUIRED'],
  SUBMITTED: [
    'ACKNOWLEDGED',
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCEL_PENDING',
    'CANCELLED',
    'REJECTED',
    'EXPIRED',
    'UNKNOWN',
    'RECONCILIATION_REQUIRED',
  ],
  ACKNOWLEDGED: [
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCEL_PENDING',
    'CANCELLED',
    'EXPIRED',
    'UNKNOWN',
    'RECONCILIATION_REQUIRED',
  ],
  PARTIALLY_FILLED: [
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCEL_PENDING',
    'CANCELLED',
    'EXPIRED',
    'UNKNOWN',
    'RECONCILIATION_REQUIRED',
  ],
  FILLED: [],
  CANCEL_PENDING: ['CANCELLED', 'FILLED', 'PARTIALLY_FILLED', 'UNKNOWN', 'RECONCILIATION_REQUIRED'],
  CANCELLED: [],
  REJECTED: [],
  EXPIRED: [],
  // UNKNOWN cannot directly retry (no PENDING_SUBMISSION/SUBMITTED allowed); MUST go to reconciliation or verified terminal/fill state.
  UNKNOWN: ['RECONCILIATION_REQUIRED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED'],
  RECONCILIATION_REQUIRED: ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'],
};

export interface OrderTransitionHistoryEntry {
  from: ExecutionOrderState12;
  to: ExecutionOrderState12;
  reason: string;
  atIso: string;
}

export interface ExecutionOrderFsmRecord {
  orderId: string;
  symbol: string;
  state: ExecutionOrderState12;
  haltNewOrdersForSymbol: boolean;
  retryBlocked: boolean;
  filledQty: number;
  orderedQty: number;
  history: OrderTransitionHistoryEntry[];
  updatedAtIso: string;
}

export function createOrderFsmRecord(params: {
  orderId: string;
  symbol: string;
  orderedQty: number;
  nowIso: string;
}): ExecutionOrderFsmRecord {
  return {
    orderId: params.orderId,
    symbol: params.symbol,
    state: 'CREATED',
    haltNewOrdersForSymbol: false,
    retryBlocked: false,
    filledQty: 0,
    orderedQty: params.orderedQty,
    history: [],
    updatedAtIso: params.nowIso,
  };
}

export function canTransitionOrderState(
  from: ExecutionOrderState12,
  to: ExecutionOrderState12
): boolean {
  return ALLOWED_ORDER_TRANSITIONS_12[from]?.includes(to) ?? false;
}

export function isTerminalOrderState(state: ExecutionOrderState12): boolean {
  return TERMINAL_ORDER_STATES_12.includes(state);
}

export function transitionOrderState(
  record: ExecutionOrderFsmRecord,
  nextState: ExecutionOrderState12,
  params: {
    reason: string;
    nowIso: string;
    filledQty?: number;
    reconciledByVenueQuery?: boolean;
  }
): {
  ok: boolean;
  record: ExecutionOrderFsmRecord;
  errorCode?: 'TERMINAL_STATE_LOCKED' | 'UNKNOWN_BLIND_RETRY_BLOCKED' | 'INVALID_TRANSITION' | 'RECONCILIATION_PROOF_REQUIRED';
  error?: string;
} {
  if (isTerminalOrderState(record.state)) {
    return {
      ok: false,
      record,
      errorCode: 'TERMINAL_STATE_LOCKED',
      error: `Order ${record.orderId} is in terminal state ${record.state} and cannot transition to ${nextState}.`,
    };
  }

  if (
    (record.state === 'UNKNOWN' || record.state === 'RECONCILIATION_REQUIRED') &&
    (nextState === 'PENDING_SUBMISSION' || nextState === 'SUBMITTED' || nextState === 'CREATED')
  ) {
    return {
      ok: false,
      record,
      errorCode: 'UNKNOWN_BLIND_RETRY_BLOCKED',
      error: `ZERO BLIND RETRIES: Order ${record.orderId} in state ${record.state} cannot resubmit (${nextState}).`,
    };
  }

  if (!canTransitionOrderState(record.state, nextState)) {
    return {
      ok: false,
      record,
      errorCode: 'INVALID_TRANSITION',
      error: `Illegal Order FSM transition ${record.state} -> ${nextState} for ${record.orderId}.`,
    };
  }

  if (
    (record.state === 'UNKNOWN' || record.state === 'RECONCILIATION_REQUIRED') &&
    nextState !== 'RECONCILIATION_REQUIRED' &&
    !params.reconciledByVenueQuery
  ) {
    return {
      ok: false,
      record,
      errorCode: 'RECONCILIATION_PROOF_REQUIRED',
      error: `Leaving ${record.state} for ${nextState} requires explicit reconciledByVenueQuery proof.`,
    };
  }

  const nextFilled =
    typeof params.filledQty === 'number' && Number.isFinite(params.filledQty)
      ? Math.max(record.filledQty, Math.min(record.orderedQty, params.filledQty))
      : record.filledQty;

  const isHaltedState = nextState === 'UNKNOWN' || nextState === 'RECONCILIATION_REQUIRED';
  const nextRecord: ExecutionOrderFsmRecord = {
    ...record,
    state: nextState,
    haltNewOrdersForSymbol: isHaltedState,
    retryBlocked: isHaltedState || record.retryBlocked,
    filledQty: nextFilled,
    updatedAtIso: params.nowIso,
    history: [
      ...record.history,
      {
        from: record.state,
        to: nextState,
        reason: params.reason,
        atIso: params.nowIso,
      },
    ],
  };

  return { ok: true, record: nextRecord };
}

export function mapLegacyOrderStatusTo12State(
  status: string
): ExecutionOrderState12 {
  switch (status) {
    case 'NEW':
      return 'CREATED';
    case 'ROUTING':
      return 'PENDING_SUBMISSION';
    case 'CANCELED':
      return 'CANCELLED';
    case 'CREATED':
    case 'PENDING_SUBMISSION':
    case 'SUBMITTED':
    case 'ACKNOWLEDGED':
    case 'PARTIALLY_FILLED':
    case 'FILLED':
    case 'CANCEL_PENDING':
    case 'CANCELLED':
    case 'REJECTED':
    case 'EXPIRED':
    case 'UNKNOWN':
    case 'RECONCILIATION_REQUIRED':
      return status;
    default:
      return 'UNKNOWN';
  }
}

// ---------------------------------------------------------------------------
// Independent Risk Reservation Lifecycle FSM (Spec 14 §6)
// States: RESERVATION_REQUESTED -> RESERVED -> PARTIALLY_CONSUMED -> FULLY_CONSUMED | RELEASED | EXPIRED | REVOKED
// ---------------------------------------------------------------------------

export type RiskReservationState =
  | 'RESERVATION_REQUESTED'
  | 'RESERVED'
  | 'PARTIALLY_CONSUMED'
  | 'FULLY_CONSUMED'
  | 'RELEASED'
  | 'EXPIRED'
  | 'REVOKED';

export const ALLOWED_RESERVATION_TRANSITIONS: Record<
  RiskReservationState,
  readonly RiskReservationState[]
> = {
  RESERVATION_REQUESTED: ['RESERVED', 'RELEASED', 'EXPIRED', 'REVOKED'],
  RESERVED: ['PARTIALLY_CONSUMED', 'FULLY_CONSUMED', 'RELEASED', 'EXPIRED', 'REVOKED'],
  PARTIALLY_CONSUMED: ['PARTIALLY_CONSUMED', 'FULLY_CONSUMED', 'RELEASED', 'REVOKED'],
  FULLY_CONSUMED: [],
  RELEASED: [],
  EXPIRED: [],
  REVOKED: [],
};

export interface RiskReservationRecord {
  reservationId: string;
  authorizationId: string;
  orderId: string;
  symbol: string;
  reservedNotionalUsd: number;
  consumedNotionalUsd: number;
  releasedNotionalUsd: number;
  state: RiskReservationState;
  updatedAtIso: string;
  history: Array<{
    from: RiskReservationState;
    to: RiskReservationState;
    reason: string;
    atIso: string;
  }>;
}

export function createRiskReservation(params: {
  reservationId: string;
  authorizationId: string;
  orderId: string;
  symbol: string;
  reservedNotionalUsd: number;
  nowIso: string;
}): RiskReservationRecord {
  return {
    reservationId: params.reservationId,
    authorizationId: params.authorizationId,
    orderId: params.orderId,
    symbol: params.symbol,
    reservedNotionalUsd: Math.max(0, params.reservedNotionalUsd),
    consumedNotionalUsd: 0,
    releasedNotionalUsd: 0,
    state: 'RESERVATION_REQUESTED',
    updatedAtIso: params.nowIso,
    history: [],
  };
}

export function transitionRiskReservation(
  record: RiskReservationRecord,
  nextState: RiskReservationState,
  params: {
    reason: string;
    nowIso: string;
    consumeDeltaUsd?: number;
  }
): {
  ok: boolean;
  record: RiskReservationRecord;
  error?: string;
} {
  if (!ALLOWED_RESERVATION_TRANSITIONS[record.state]?.includes(nextState)) {
    return {
      ok: false,
      record,
      error: `Illegal RiskReservation transition ${record.state} -> ${nextState} for ${record.reservationId}.`,
    };
  }
  const delta =
    typeof params.consumeDeltaUsd === 'number' && Number.isFinite(params.consumeDeltaUsd)
      ? Math.max(0, params.consumeDeltaUsd)
      : 0;
  const nextConsumed = Math.min(record.reservedNotionalUsd, record.consumedNotionalUsd + delta);
  const nextReleased =
    nextState === 'RELEASED' || nextState === 'EXPIRED' || nextState === 'REVOKED'
      ? Math.max(0, record.reservedNotionalUsd - nextConsumed)
      : record.releasedNotionalUsd;

  return {
    ok: true,
    record: {
      ...record,
      state: nextState,
      consumedNotionalUsd: Number(nextConsumed.toFixed(2)),
      releasedNotionalUsd: Number(nextReleased.toFixed(2)),
      updatedAtIso: params.nowIso,
      history: [
        ...record.history,
        {
          from: record.state,
          to: nextState,
          reason: params.reason,
          atIso: params.nowIso,
        },
      ],
    },
  };
}

