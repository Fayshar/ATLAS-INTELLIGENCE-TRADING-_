import { describe, expect, it } from 'vitest';
import {
  L3_MICRO_LIVE_ENVELOPE,
  evaluateL3MicroSlicePreflight,
  evaluateL3ReadinessChecklistDomain,
  type L3ReadinessEvaluationInput,
} from './l3SupervisedLive.ts';

function makeBaseInput(overrides: Partial<L3ReadinessEvaluationInput> = {}): L3ReadinessEvaluationInput {
  return {
    currentAutonomyLevel: 'L2_GUARDED_PAPER_AUTO',
    envLiveTradingEnabled: false,
    masLiveTradingEnabled: false,
    dualControlEnforced: true,
    gatesAThroughEPassed: true,
    passingGateIds: ['GATE_A', 'GATE_B', 'GATE_C', 'GATE_D', 'GATE_E'],
    pendingGateIds: [],
    quantEvidence: {
      bestDsr: 0.97,
      bestEce: 0.032,
      costRatio: 0.04,
      maxPsi: 0.09,
      cscvPbo: 0.18,
      smsOperationalHealth: 'HEALTHY',
      shadowBarsCount: 310,
      canaryTradesCount: 25,
    },
    paperKeyId: 'rsk-paper-v1',
    liveKeyId: 'rsk-live-v1',
    activeLiveVaultCount: 0,
    activeLiveVaultConnectors: [],
    sandboxVaultCount: 2,
    killSwitchArmed: true,
    openDriftCount: 0,
    uncertainSymbolsCount: 0,
    outboxDeadLetterCount: 0,
    p2pMobileMoneyProhibited: true,
    legalChecklistComplete: false,
    uraSignoffComplete: false,
    nowIso: '2026-12-21T09:50:00.000Z',
    ...overrides,
  };
}

describe('L3 Supervised Live Readiness & Micro-Slice Preflight Engine', () => {
  it('stays fail-closed when ATLAS_LIVE_TRADING_ENABLED is false and live vault is missing', () => {
    const checklist = evaluateL3ReadinessChecklistDomain(makeBaseInput());

    expect(checklist.targetAutonomyLevel).toBe('L3_SUPERVISED_LIVE');
    expect(checklist.liveTradingLocked).toBe(true);
    expect(checklist.readyForLivePromotion).toBe(false);
    expect(checklist.internalPassedCount).toBe(checklist.internalTotalCount);
    expect(checklist.externalPendingCount).toBe(2);
    expect(checklist.blockers.some((b) => b.startsWith('L3_SERVER_LIVE_ENV_LOCK:'))).toBe(true);
    expect(checklist.blockers.some((b) => b.startsWith('L3_LIVE_BROKER_VAULT_SEALED:'))).toBe(true);
  });

  it('flags missing key separation between PAPER_RESEARCH and LIVE_PRODUCTION', () => {
    const checklist = evaluateL3ReadinessChecklistDomain(
      makeBaseInput({ paperKeyId: 'same-key', liveKeyId: 'same-key' })
    );
    const keyItem = checklist.items.find((i) => i.id === 'L3_LIVE_SIGNING_KEY_SEPARATION');
    expect(keyItem?.passed).toBe(false);
    expect(checklist.readyForLivePromotion).toBe(false);
  });

  it('marks readyForLivePromotion true only when all 9 internal, quant, and external gates pass', () => {
    const checklist = evaluateL3ReadinessChecklistDomain(
      makeBaseInput({
        envLiveTradingEnabled: true,
        masLiveTradingEnabled: true,
        activeLiveVaultCount: 1,
        activeLiveVaultConnectors: ['IBKR'],
        legalChecklistComplete: true,
        uraSignoffComplete: true,
      })
    );
    expect(checklist.passedCount).toBe(9);
    expect(checklist.totalCount).toBe(9);
    expect(checklist.readyForLivePromotion).toBe(true);
    expect(checklist.liveTradingLocked).toBe(false);
  });

  it('rejects dry-run micro-slice exceeding $100 cap or failing ATR/BINANCE postOnly rules', () => {
    const checklist = evaluateL3ReadinessChecklistDomain(makeBaseInput());
    const oversized = evaluateL3MicroSlicePreflight({
      symbol: 'BTCUSDT',
      side: 'BUY',
      quantity: 0.01,
      entryPrice: 90_000, // $900 notional > $100 cap
      stopPrice: 89_500,
      takeProfitPrice: 92_000,
      atr14: 600, // stop dist 500 < 1.2 * 600 = 720
      estimatedFeeUsd: 0.5,
      providerId: 'BINANCE',
      orderType: 'MARKET', // maker-only policy violation
      postOnly: false,
      currentOpenLivePositionsCount: 0,
      currentDailyLiveLossUsd: 0,
      checklist,
    });

    expect(oversized.executionDispatched).toBe(false);
    expect(oversized.verdict).toBe('DRY_RUN_ENVELOPE_VIOLATION');
    expect(oversized.envelopeChecks.find((c) => c.id === 'NOTIONAL_SLICE_BOUNDS')?.passed).toBe(false);
    expect(oversized.envelopeChecks.find((c) => c.id === 'ATR_STOP_FLOOR')?.passed).toBe(false);
    expect(oversized.envelopeChecks.find((c) => c.id === 'VENUE_EXECUTION_POLICY')?.passed).toBe(false);
  });

  it('returns BLOCKED_LIVE_LOCK for valid micro-slice while live lock is intact and never dispatches', () => {
    const checklist = evaluateL3ReadinessChecklistDomain(makeBaseInput());
    const slice = evaluateL3MicroSlicePreflight({
      symbol: 'MES',
      side: 'BUY',
      quantity: 1,
      entryPrice: 50,
      stopPrice: 44, // risk $6, ATR 4 => 1.5x ATR
      takeProfitPrice: 65, // reward $15 => R=2.5
      atr14: 4,
      estimatedFeeUsd: 0.25, // c/R = 4.17%
      providerId: 'IBKR',
      orderType: 'LIMIT',
      postOnly: true,
      currentOpenLivePositionsCount: 0,
      currentDailyLiveLossUsd: 0,
      checklist,
    });

    expect(slice.executionDispatched).toBe(false);
    expect(slice.envelopePassed).toBe(true);
    expect(slice.notionalUsd).toBe(50);
    expect(slice.notionalUsd).toBeGreaterThanOrEqual(L3_MICRO_LIVE_ENVELOPE.minSliceNotionalUsd);
    expect(slice.notionalUsd).toBeLessThanOrEqual(L3_MICRO_LIVE_ENVELOPE.maxSliceNotionalUsd);
    expect(slice.verdict).toBe('BLOCKED_LIVE_LOCK');
    expect(slice.livePromotionBlockers.length).toBeGreaterThan(0);
  });
});
