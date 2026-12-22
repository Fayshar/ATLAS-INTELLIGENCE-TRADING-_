// Pure Domain Layer — 3-State Kill-Switch FSM (Zero I/O, Zero Framework Dependencies)
// Spec Sec 08: ARMED -> TRIGGERED -> RECOVERY_REQUIRED -> ARMED
// Invariant: NEVER blindly cancels live working orders or auto-flattens positions on trigger;
// revokes unused risk grants immediately and requires MFA + reconciliation verification to re-arm.

export type KillSwitchState = 'ARMED' | 'TRIGGERED' | 'RECOVERY_REQUIRED';

export interface KillSwitchTransitionEntry {
  transitionId: string;
  from: KillSwitchState;
  to: KillSwitchState;
  actor: string;
  reason: string;
  atIso: string;
}

export interface KillSwitchFsmSnapshot {
  state: KillSwitchState;
  lastTransitionId: string | null;
  triggeredAtIso: string | null;
  triggeredBy: string | null;
  triggerReason: string | null;
  recoveryStartedAtIso: string | null;
  recoveryStartedBy: string | null;
  lastRecoveredAtIso: string | null;
  reconciliationVerified: boolean;
  preservedWorkingOrderIds: string[];
  revokedAuthorizationIds: string[];
  history: KillSwitchTransitionEntry[];
}

function nextKillSwitchTransitionId(nowIso: string): string {
  const compact = nowIso.replace(/[^0-9]/g, '').slice(0, 14) || Date.now().toString();
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `KST-${compact}-${suffix}`;
}

export function createInitialKillSwitchSnapshot(): KillSwitchFsmSnapshot {
  return {
    state: 'ARMED',
    lastTransitionId: null,
    triggeredAtIso: null,
    triggeredBy: null,
    triggerReason: null,
    recoveryStartedAtIso: null,
    recoveryStartedBy: null,
    lastRecoveredAtIso: null,
    reconciliationVerified: false,
    preservedWorkingOrderIds: [],
    revokedAuthorizationIds: [],
    history: [],
  };
}

export function isKillSwitchBlockingNewEntries(snapshot: KillSwitchFsmSnapshot): boolean {
  return snapshot.state !== 'ARMED';
}

export function triggerKillSwitchFsm(
  current: KillSwitchFsmSnapshot,
  params: {
    actor: string;
    reason: string;
    nowIso: string;
    existingWorkingOrderIds: string[];
    activeUnconsumedAuthIds: string[];
  }
): KillSwitchFsmSnapshot {
  const prevState = current.state;
  const mergedPreserved = Array.from(
    new Set([...current.preservedWorkingOrderIds, ...params.existingWorkingOrderIds])
  );
  const mergedRevoked = Array.from(
    new Set([...current.revokedAuthorizationIds, ...params.activeUnconsumedAuthIds])
  );

  const transitionId = nextKillSwitchTransitionId(params.nowIso);

  return {
    ...current,
    state: 'TRIGGERED',
    lastTransitionId: transitionId,
    triggeredAtIso: current.triggeredAtIso ?? params.nowIso,
    triggeredBy: current.triggeredBy ?? params.actor,
    triggerReason: params.reason,
    reconciliationVerified: false,
    preservedWorkingOrderIds: mergedPreserved,
    revokedAuthorizationIds: mergedRevoked,
    history: [
      ...current.history.slice(-24),
      {
        transitionId,
        from: prevState,
        to: 'TRIGGERED',
        actor: params.actor,
        reason: params.reason,
        atIso: params.nowIso,
      },
    ],
  };
}

export function beginKillSwitchRecoveryFsm(
  current: KillSwitchFsmSnapshot,
  params: {
    actor: string;
    reason: string;
    reconciliationVerified: boolean;
    nowIso: string;
  }
): {
  ok: boolean;
  snapshot: KillSwitchFsmSnapshot;
  errorCode?: 'NOT_TRIGGERED';
  error?: string;
} {
  if (current.state === 'ARMED') {
    return {
      ok: false,
      snapshot: current,
      errorCode: 'NOT_TRIGGERED',
      error: 'Kill switch is already ARMED; recovery workflow is unnecessary.',
    };
  }

  const transitionId = nextKillSwitchTransitionId(params.nowIso);

  return {
    ok: true,
    snapshot: {
      ...current,
      state: 'RECOVERY_REQUIRED',
      lastTransitionId: transitionId,
      recoveryStartedAtIso: params.nowIso,
      recoveryStartedBy: params.actor,
      reconciliationVerified: params.reconciliationVerified,
      history: [
        ...current.history.slice(-24),
        {
          transitionId,
          from: current.state,
          to: 'RECOVERY_REQUIRED',
          actor: params.actor,
          reason: params.reason,
          atIso: params.nowIso,
        },
      ],
    },
  };
}

export function completeKillSwitchRecoveryFsm(
  current: KillSwitchFsmSnapshot,
  params: {
    actor: string;
    reason: string;
    mfaVerified: boolean;
    reconciliationVerified: boolean;
    openDriftCount: number;
    uncertainSymbolsCount: number;
    nowIso: string;
  }
): {
  ok: boolean;
  snapshot: KillSwitchFsmSnapshot;
  errorCode?:
    | 'MFA_STEP_UP_REQUIRED'
    | 'RECONCILIATION_REQUIRED_BEFORE_REARM'
    | 'OPEN_DRIFT_OR_UNCERTAIN_SYMBOLS';
  error?: string;
} {
  if (current.state === 'ARMED') {
    return { ok: true, snapshot: current };
  }

  if (!params.mfaVerified) {
    return {
      ok: false,
      snapshot: current,
      errorCode: 'MFA_STEP_UP_REQUIRED',
      error: 'Step-up MFA verification is mandatory to re-arm the Kill Switch.',
    };
  }

  if (!params.reconciliationVerified && !current.reconciliationVerified) {
    return {
      ok: false,
      snapshot: current,
      errorCode: 'RECONCILIATION_REQUIRED_BEFORE_REARM',
      error: 'Execution/Broker reconciliation verification is required before re-arming Kill Switch.',
    };
  }

  if (params.openDriftCount > 0 || params.uncertainSymbolsCount > 0) {
    return {
      ok: false,
      snapshot: current,
      errorCode: 'OPEN_DRIFT_OR_UNCERTAIN_SYMBOLS',
      error: `Cannot re-arm while ${params.openDriftCount} open drift item(s) or ${params.uncertainSymbolsCount} uncertain symbol(s) remain.`,
    };
  }

  const transitionId = nextKillSwitchTransitionId(params.nowIso);

  return {
    ok: true,
    snapshot: {
      ...current,
      state: 'ARMED',
      lastTransitionId: transitionId,
      triggeredAtIso: null,
      triggeredBy: null,
      triggerReason: null,
      recoveryStartedAtIso: null,
      recoveryStartedBy: null,
      lastRecoveredAtIso: params.nowIso,
      reconciliationVerified: true,
      preservedWorkingOrderIds: [],
      history: [
        ...current.history.slice(-24),
        {
          transitionId,
          from: current.state,
          to: 'ARMED',
          actor: params.actor,
          reason: params.reason,
          atIso: params.nowIso,
        },
      ],
    },
  };
}
