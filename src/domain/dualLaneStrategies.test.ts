import { describe, expect, it } from 'vitest';
import {
  applyDailyRolloverSwapCarry,
  createInitialLongTermState,
  evaluateCooldownGate,
  evaluateDualLaneCoordinator,
  evaluateMicroProfitExit,
  updateLongTermPosition,
} from './dualLaneStrategies.ts';

describe('Dual-Lane Strategy Engine (System A + System B + Isolation)', () => {
  it('enforces System A net-of-friction trigger, hard stop, stagnation exit & cooldown anti-churn', () => {
    const cfg = {
      minNetProfitQuote: 12,
      maxLossQuote: 30,
      maxHoldMs: 300_000,
      cooldownMs: 60_000,
    };

    // Positive gross (+15) but net (+9) < minNetProfitQuote (12) -> must HOLD
    const frictionBlocked = evaluateMicroProfitExit(
      {
        positionId: 'MA-1',
        symbol: 'BTC/USD',
        strategyId: 'micro_harvest',
        side: 'LONG',
        qty: 0.2,
        entryPrice: 88000,
        markPrice: 88075,
        grossPnl: 15,
        estimatedRoundTripCostQuote: 6,
        openDurationMs: 45_000,
      },
      cfg
    );
    expect(frictionBlocked.shouldExit).toBe(false);
    expect(frictionBlocked.action).toBe('HOLD');
    expect(frictionBlocked.netPnlQuote).toBe(9);

    // Harvest exit once net >= minNetProfitQuote
    const harvest = evaluateMicroProfitExit(
      {
        positionId: 'MA-1',
        symbol: 'BTC/USD',
        strategyId: 'micro_harvest',
        side: 'LONG',
        qty: 0.2,
        entryPrice: 88000,
        markPrice: 88100,
        grossPnl: 20,
        estimatedRoundTripCostQuote: 6,
        openDurationMs: 45_000,
      },
      cfg
    );
    expect(harvest.shouldExit).toBe(true);
    expect(harvest.action).toBe('EXIT_PROFIT');
    expect(harvest.netPnlQuote).toBe(14);

    // Hard stop loss exit
    const stopped = evaluateMicroProfitExit(
      {
        positionId: 'MA-2',
        symbol: 'ETH/USD',
        strategyId: 'micro_harvest',
        side: 'LONG',
        qty: 1,
        entryPrice: 3400,
        markPrice: 3372,
        grossPnl: -28,
        estimatedRoundTripCostQuote: 4,
        openDurationMs: 20_000,
      },
      cfg
    );
    expect(stopped.action).toBe('EXIT_STOP');

    // Stagnation decay exit
    const stale = evaluateMicroProfitExit(
      {
        positionId: 'MA-3',
        symbol: 'SOL/USD',
        strategyId: 'micro_harvest',
        side: 'LONG',
        qty: 10,
        entryPrice: 180,
        markPrice: 180.4,
        grossPnl: 4,
        estimatedRoundTripCostQuote: 2,
        openDurationMs: 305_000,
      },
      cfg
    );
    expect(stale.action).toBe('EXIT_TIME_DECAY');

    // Anti-churn cooldown check
    const cdBlocked = evaluateCooldownGate({
      symbol: 'BTC/USD',
      strategyId: 'micro_harvest',
      lastExitMs: 1_000_000,
      cooldownMs: 60_000,
      nowMs: 1_025_000,
    });
    expect(cdBlocked.allowed).toBe(false);
    expect(cdBlocked.remainingMs).toBe(35_000);
  });

  it('enforces System B monotonic trailing ratchet, breakeven lock & Wednesday 3x swap carry', () => {
    const ltCfg = {
      initialStopPrice: 95,
      trailDistancePrice: 5,
      lockBreakevenAtGainPrice: 7,
      dailySwapLongQuotePerUnit: -0.25,
    };
    let state = createInitialLongTermState({
      positionId: 'LT-1',
      symbol: 'NVDA',
      side: 'LONG',
      entryPrice: 100,
      qty: 10,
      config: ltCfg,
    });

    // Rally to 112 -> extreme=112, BE locked, trailing stop ratchets to 107
    const r1 = updateLongTermPosition('LONG', 100, 112, state, ltCfg);
    state = r1.nextState;
    expect(state.extremeFavorablePrice).toBe(112);
    expect(state.activeStopPrice).toBe(107);
    expect(state.breakevenLocked).toBe(true);
    expect(r1.decision.action).toBe('HOLD');

    // Pullback to 108 -> extreme stays 112, activeStop MUST NOT widen down
    const r2 = updateLongTermPosition('LONG', 100, 108, state, ltCfg);
    state = r2.nextState;
    expect(state.activeStopPrice).toBe(107);
    expect(r2.decision.action).toBe('HOLD');

    // Wednesday 3x triple-swap rollover (2026-11-18 is Wednesday)
    const swapWed = applyDailyRolloverSwapCarry(state, ltCfg, '2026-11-18T22:00:00.000Z');
    expect(swapWed.applied).toBe(true);
    expect(swapWed.multiplier).toBe(3);
    expect(swapWed.swapDeltaQuote).toBe(-7.5);

    // Duplicate same-day rollover is idempotent
    const swapDup = applyDailyRolloverSwapCarry(swapWed.nextState, ltCfg, '2026-11-18T23:00:00.000Z');
    expect(swapDup.applied).toBe(false);
  });

  it('keeps micro_harvest and long_term_hold strictly partitioned on identical symbol with unified margin checks', () => {
    const ltCfg = { initialStopPrice: 80_000, trailDistancePrice: 2_000, lockBreakevenAtGainPrice: 2_500 };
    const ltState = createInitialLongTermState({
      positionId: 'LT-BTC',
      symbol: 'BTC/USD',
      side: 'LONG',
      entryPrice: 84_000,
      qty: 0.5,
      config: ltCfg,
    });

    const report = evaluateDualLaneCoordinator({
      accountEquityQuote: 100_000,
      leverage: 3,
      maxMarginUtilizationPct: 80,
      dailyLossLimitQuote: 5_000,
      dailyRealizedPnlQuote: 0,
      entries: [
        {
          snapshot: {
            positionId: 'MA-BTC',
            symbol: 'BTC/USD',
            strategyId: 'micro_harvest',
            side: 'LONG',
            qty: 0.1,
            entryPrice: 88_000,
            markPrice: 88_400,
            grossPnl: 40,
            estimatedRoundTripCostQuote: 8,
            openDurationMs: 60_000,
          },
          microConfig: { minNetProfitQuote: 15, maxLossQuote: 40, maxHoldMs: 300_000, cooldownMs: 60_000 },
        },
        {
          snapshot: {
            positionId: 'LT-BTC',
            symbol: 'BTC/USD',
            strategyId: 'long_term_hold',
            side: 'LONG',
            qty: 0.5,
            entryPrice: 84_000,
            markPrice: 88_400,
            grossPnl: 2200,
            estimatedRoundTripCostQuote: 20,
            openDurationMs: 86_400_000,
          },
          longTermConfig: ltCfg,
          longTermState: ltState,
        },
      ],
    });

    expect(report.microDecisions[0].action).toBe('EXIT_PROFIT');
    expect(report.longTermUpdates[0].decision.action).toBe('HOLD');
    expect(report.isolationVerified).toBe(true);
    expect(report.crossLaneRisk.newEntriesPermitted).toBe(true);
  });
});
