import { describe, expect, it } from 'vitest';
import {
  DAILY_LOSS_LIMIT_USD,
  DEFAULT_RESERVE_FLOOR_PCT,
  ENFORCE_SEPARATION_OF_DUTIES,
  EquityReconciliationError,
  SEVERITY_SCORE_CAP,
  SodViolationError,
  buildDrawdownIncident,
  checkApprovalSod,
  computeHealthBanner,
  computeReserveAdjustedWithdrawable,
  evaluateFreshnessGate,
  getCanonicalCounts,
  reconcileEquityDelta,
  reconcileLegacyDrawdownIncidents,
  validateSnapshotVintages,
} from './stateConsistencyInvariants';
import {
  beginKillSwitchRecoveryFsm,
  completeKillSwitchRecoveryFsm,
  createInitialKillSwitchSnapshot,
  triggerKillSwitchFsm,
} from './killSwitchFsm';
import {
  formatInstrumentChange,
  formatInstrumentQuote,
  formatInstrumentRange,
  formatQuote,
} from '../lib/formatters';

describe('ATLAS Dashboard Audit — State Consistency Invariants (Waves 1–3)', () => {
  it('#1 Kill Switch FSM emits non-null transitionId matching snapshot lastTransitionId', () => {
    const initial = createInitialKillSwitchSnapshot();
    expect(initial.state).toBe('ARMED');
    expect(initial.lastTransitionId).toBeNull();

    const triggered = triggerKillSwitchFsm(initial, {
      actor: 'RISK_GUARDIAN',
      reason: 'Daily loss breach test',
      nowIso: '2026-12-19T18:00:00.000Z',
      existingWorkingOrderIds: ['WO-1'],
      activeUnconsumedAuthIds: ['AUTH-1'],
    });
    expect(triggered.state).toBe('TRIGGERED');
    expect(triggered.lastTransitionId).toBeTruthy();
    expect(triggered.history.at(-1)?.transitionId).toBe(triggered.lastTransitionId);

    const recovery = beginKillSwitchRecoveryFsm(triggered, {
      actor: 'OWNER',
      reason: 'Starting reconciliation',
      reconciliationVerified: true,
      nowIso: '2026-12-19T18:05:00.000Z',
    });
    expect(recovery.ok).toBe(true);
    expect(recovery.snapshot.lastTransitionId).not.toBe(triggered.lastTransitionId);
    expect(recovery.snapshot.history.at(-1)?.transitionId).toBe(recovery.snapshot.lastTransitionId);

    const rearmed = completeKillSwitchRecoveryFsm(recovery.snapshot, {
      actor: 'OWNER',
      reason: 'Verified clean',
      mfaVerified: true,
      reconciliationVerified: true,
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      nowIso: '2026-12-19T18:10:00.000Z',
    });
    expect(rearmed.ok).toBe(true);
    expect(rearmed.snapshot.state).toBe('ARMED');
    expect(rearmed.snapshot.lastTransitionId).toBeTruthy();
    expect(rearmed.snapshot.history.at(-1)?.transitionId).toBe(rearmed.snapshot.lastTransitionId);
  });

  it('#2 Daily Loss Limit SSOT prevents drawdown incidents on positive P&L and tags stale replayed rows', () => {
    expect(DAILY_LOSS_LIMIT_USD).toBe(10_000);
    expect(buildDrawdownIncident({ realizedPnlUsd: 937.71, windowId: 'w1' })).toBeNull();
    expect(buildDrawdownIncident({ realizedPnlUsd: -4_500, windowId: 'w1' })).toBeNull();

    const breach = buildDrawdownIncident({
      realizedPnlUsd: -12_500,
      windowId: 'w2',
      transitionId: 'KST-20261219-ABC123',
    });
    expect(breach).not.toBeNull();
    expect(breach?.message).toContain('$10,000.00');
    expect(breach?.message).not.toContain('$50,000');
    expect(breach?.transitionId).toBe('KST-20261219-ABC123');

    const reconciled = reconcileLegacyDrawdownIncidents<
      { title: string; message: string; resolved: boolean; statusTag?: string }
    >(
      [
        { title: 'Daily Loss Limit Breached', message: '$50,000 limit breached', resolved: false },
        { title: 'Feed Latency', message: 'Minor spike', resolved: false },
      ],
      937.71
    );
    expect(reconciled[0].statusTag).toBe('STALE_REPLAYED');
    expect(reconciled[1].statusTag).toBeUndefined();
  });

  it('#3 Freshness Gate closes on archived datasets and paused replays', () => {
    const archived = evaluateFreshnessGate({
      feedSource: 'HISTORICAL_DATASET',
      replayPaused: false,
      liveFeedIds: ['f1', 'f2', 'f3'],
      totalFeeds: 3,
    });
    expect(archived.valid).toBe(false);
    expect(archived.liveFeedCount).toBe(0);
    expect(archived.dataHealthPct).toBe(0);

    const paused = evaluateFreshnessGate({
      feedSource: 'LIVE_WS',
      replayPaused: true,
      liveFeedIds: ['f1', 'f2'],
      totalFeeds: 2,
    });
    expect(paused.valid).toBe(false);
    expect(paused.liveFeedCount).toBe(0);
    expect(paused.dataHealthPct).toBe(0);

    const live = evaluateFreshnessGate({
      feedSource: 'LIVE_WS',
      replayPaused: false,
      liveFeedIds: ['f1', 'f2', 'f3'],
      totalFeeds: 3,
    });
    expect(live.valid).toBe(true);
    expect(live.liveFeedCount).toBe(3);
    expect(live.dataHealthPct).toBe(100);
  });

  it('#4 Mixed Price Vintages rejects 2024 vs 2026 skew and enforces 0s skew in REPLAY mode', () => {
    expect(() =>
      validateSnapshotVintages(
        [
          { symbol: 'BTCUSD', asOf: '2024-02-01T00:00:00Z' },
          { symbol: 'NVDA', asOf: '2026-12-19T18:00:00Z' },
        ],
        { mode: 'LIVE' }
      )
    ).toThrow(/Mixed price vintage rejected/);

    expect(() =>
      validateSnapshotVintages(
        [
          { symbol: 'BTCUSD', asOf: '2026-12-19T18:00:00Z' },
          { symbol: 'NVDA', asOf: '2026-12-19T18:00:05Z' },
        ],
        { mode: 'REPLAY' }
      )
    ).toThrow(/allowed=0s/);

    expect(
      validateSnapshotVintages(
        [
          { symbol: 'BTCUSD', asOf: '2026-12-19T18:00:00Z' },
          { symbol: 'NVDA', asOf: '2026-12-19T18:00:00Z' },
        ],
        { mode: 'REPLAY' }
      ).valid
    ).toBe(true);
  });

  it('#5 Equity P&L reconciliation rejects unexplained drift and links contributing fills', () => {
    expect(() =>
      reconcileEquityDelta({
        equityDeltaUsd: 937.71,
        fills: [],
        mtmUsd: 0,
        feesUsd: 0,
      })
    ).toThrow(EquityReconciliationError);

    const matched = reconcileEquityDelta({
      equityDeltaUsd: 937.71,
      fills: [
        { id: 'FILL-1', realizedPnl: 600 },
        { id: 'FILL-2', realizedPnl: 342.71 },
      ],
      mtmUsd: 0,
      feesUsd: 5,
    });
    expect(matched.explainedUsd).toBe(937.71);
    expect(matched.driftUsd).toBe(0);
    expect(matched.contributingFillIds).toEqual(['FILL-1', 'FILL-2']);
  });

  it('#6 Withdrawable cash enforces 30% reserve floor, pending withdrawals, and locked margin', () => {
    expect(DEFAULT_RESERVE_FLOOR_PCT).toBe(0.3);
    const res = computeReserveAdjustedWithdrawable({
      equityUsd: 10_000_937.71,
      reserveFloorPct: 0.3,
      pendingWithdrawalsUsd: 0,
      lockedMarginUsd: 0,
    });
    expect(res.withdrawableUsd).toBe(7_000_656.39);
    expect(res.withdrawableUsd).toBeLessThanOrEqual(10_000_937.71 * 0.7);
    expect(res.withdrawableUsd).toBeGreaterThanOrEqual(0);

    const clamped = computeReserveAdjustedWithdrawable({
      equityUsd: 100_000,
      reserveFloorPct: 0.3,
      pendingWithdrawalsUsd: 80_000,
      lockedMarginUsd: 10_000,
    });
    expect(clamped.withdrawableUsd).toBe(0);
  });

  it('#7 Canonical counts aggregator returns a single authoritative count projection', () => {
    const counts = getCanonicalCounts({
      incidents: [{ status: 'OPEN' }, { status: 'OPEN' }, { status: 'ESCALATED' }, { status: 'RESOLVED' }],
      approvals: [{ status: 'PENDING' }, { status: 'APPROVED' }],
      copilotQueue: [{ status: 'PENDING' }, { status: 'PENDING' }],
      lastCompletedCycleId: 14,
    });
    expect(counts).toEqual({
      incidentsOpen: 2,
      incidentsEscalated: 1,
      approvalsPending: 1,
      copilotPending: 2,
      autopilotCycles: 14,
    });
  });

  it('#8 Probability instruments render % and pp vs prior without $ symbol', () => {
    const quoted = formatQuote({ unit: 'PROBABILITY', value: 0.784, changePp: 5.2 });
    expect(quoted).toContain('78.4%');
    expect(quoted).toContain('pp vs prior');
    expect(quoted).not.toContain('$');

    const inst = { symbol: 'PRED-FED-RATE', category: 'Prediction', price: 0.784, change24h: 5.2, low24h: 0.71, high24h: 0.8 };
    expect(formatInstrumentQuote(inst)).toBe('78.4%');
    expect(formatInstrumentChange(inst)).toBe('+5.20 pp vs prior');
    expect(formatInstrumentRange(inst)).toBe('71.0% – 80.0%');
    expect(formatInstrumentRange(inst)).not.toContain('$');
  });

  it('#9 Health banner monotonicity caps postureScore and leaves NOMINAL on active severity', () => {
    expect(SEVERITY_SCORE_CAP.HIGH).toBe(70);
    expect(SEVERITY_SCORE_CAP.CRITICAL).toBe(40);

    const high = computeHealthBanner('HIGH', 100);
    expect(high.status).not.toBe('NOMINAL');
    expect(high.status).toBe('DEGRADED (HIGH)');
    expect(high.postureScore).toBeLessThanOrEqual(70);
    expect(high.cappedBySeverity).toBe(true);

    const nominal = computeHealthBanner('NONE', 98);
    expect(nominal.status).toBe('NOMINAL');
    expect(nominal.postureScore).toBe(98);
    expect(nominal.cappedBySeverity).toBe(false);
  });

  it('#10 Separation of Duties flags self-approval and blocks when enforce=true', () => {
    expect(ENFORCE_SEPARATION_OF_DUTIES).toBe(false);

    const paperAllowed = checkApprovalSod({
      requesterId: 'owner-1',
      approverId: 'owner-1',
    });
    expect(paperAllowed.selfApprovalFlag).toBe(true);
    expect(paperAllowed.blocked).toBe(false);

    expect(() =>
      checkApprovalSod({
        requesterId: 'owner-1',
        approverId: 'owner-1',
        enforce: true,
      })
    ).toThrow(SodViolationError);

    const distinct = checkApprovalSod({
      requesterId: 'dev-1',
      approverId: 'risk-officer-2',
      enforce: true,
    });
    expect(distinct.selfApprovalFlag).toBe(false);
  });
});
