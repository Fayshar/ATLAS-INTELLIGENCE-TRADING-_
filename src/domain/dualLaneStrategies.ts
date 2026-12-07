// Pure Domain Layer — Dual-Lane Strategy Engine (System A + System B + Unified Margin Isolation)
// Implements:
//   - System A (`strategy_id: "micro_harvest"`): Immediate Micro-Profit Harvest with net-of-friction triggering,
//     hard invalidation stop, stagnation time decay, and anti-churn cooldowns.
//   - System B (`strategy_id: "long_term_hold"`): Long-Term Compounding Hold with monotonic trailing stop ratchet,
//     breakeven lock, thesis invalidation, and daily/Wednesday-3x rollover carry accounting.
//   - Dual-Lane Coordinator & Cross-Lane Risk Guardian enforcing strict `strategy_id` position isolation.
// Zero I/O, Zero process.env, Zero framework dependencies.

export type DualLaneStrategyId = 'micro_harvest' | 'long_term_hold';

export interface MicroProfitConfig {
  minNetProfitQuote: number;
  maxLossQuote: number;
  maxHoldMs: number;
  cooldownMs: number;
}

export const DEFAULT_MICRO_PROFIT_CONFIG: MicroProfitConfig = {
  minNetProfitQuote: 18.0,
  maxLossQuote: 45.0,
  maxHoldMs: 12 * 60 * 1000,
  cooldownMs: 120 * 1000,
};

export interface PositionSnapshot {
  positionId: string;
  symbol: string;
  strategyId: DualLaneStrategyId | string;
  side: 'LONG' | 'SHORT';
  qty: number;
  entryPrice: number;
  markPrice: number;
  bidPrice?: number;
  askPrice?: number;
  grossPnl: number;
  estimatedRoundTripCostQuote: number;
  openDurationMs: number;
  openedAtMs?: number;
  initialRiskQuote?: number;
}

export type ExitAction =
  | 'HOLD'
  | 'EXIT_PROFIT'
  | 'EXIT_STOP'
  | 'EXIT_TIME_DECAY'
  | 'EXIT_TRAIL'
  | 'EXIT_THESIS';

export interface ExitDecision {
  positionId: string;
  symbol: string;
  strategyId: string;
  action: ExitAction;
  shouldExit: boolean;
  reason: string;
  grossPnlQuote: number;
  estimatedFrictionQuote: number;
  netPnlQuote: number;
  rMultiple?: number;
}

export function estimateRoundTripFrictionQuote(params: {
  qty: number;
  entryPrice: number;
  exitPrice: number;
  spreadBps: number;
  feeBpsPerSide: number;
  slippageBpsPerSide?: number;
}): number {
  const qty = Math.max(0, params.qty);
  const entryNotional = qty * Math.max(0, params.entryPrice);
  const exitNotional = qty * Math.max(0, params.exitPrice);
  const avgNotional = (entryNotional + exitNotional) / 2;
  const spreadCost = avgNotional * (Math.max(0, params.spreadBps) / 10_000);
  const commissionCost = (entryNotional + exitNotional) * (Math.max(0, params.feeBpsPerSide) / 10_000);
  const slippageCost = (entryNotional + exitNotional) * (Math.max(0, params.slippageBpsPerSide ?? 0) / 10_000);
  return Number((spreadCost + commissionCost + slippageCost).toFixed(4));
}

export function evaluateMicroProfitExit(
  pos: PositionSnapshot,
  cfg: MicroProfitConfig
): ExitDecision {
  const net = Number((pos.grossPnl - pos.estimatedRoundTripCostQuote).toFixed(4));
  const maxLossAbs = Math.abs(cfg.maxLossQuote);

  // 1. Hard invalidation loss limit (net of round-trip friction)
  if (net <= -maxLossAbs) {
    return {
      positionId: pos.positionId,
      symbol: pos.symbol,
      strategyId: pos.strategyId,
      action: 'EXIT_STOP',
      shouldExit: true,
      reason: `Net loss (${net.toFixed(2)}) breached hard invalidation threshold (-${maxLossAbs.toFixed(2)})`,
      grossPnlQuote: Number(pos.grossPnl.toFixed(4)),
      estimatedFrictionQuote: Number(pos.estimatedRoundTripCostQuote.toFixed(4)),
      netPnlQuote: net,
    };
  }

  // 2. Profit harvest strictly requires positive net profit >= minNetProfitQuote
  if (net >= cfg.minNetProfitQuote) {
    return {
      positionId: pos.positionId,
      symbol: pos.symbol,
      strategyId: pos.strategyId,
      action: 'EXIT_PROFIT',
      shouldExit: true,
      reason: `Net harvest target met (${net.toFixed(2)} >= ${cfg.minNetProfitQuote.toFixed(2)} after friction ${pos.estimatedRoundTripCostQuote.toFixed(2)})`,
      grossPnlQuote: Number(pos.grossPnl.toFixed(4)),
      estimatedFrictionQuote: Number(pos.estimatedRoundTripCostQuote.toFixed(4)),
      netPnlQuote: net,
    };
  }

  // 3. Stagnation time-decay exit prevents micro capital lockup
  if (pos.openDurationMs >= cfg.maxHoldMs) {
    return {
      positionId: pos.positionId,
      symbol: pos.symbol,
      strategyId: pos.strategyId,
      action: 'EXIT_TIME_DECAY',
      shouldExit: true,
      reason: `Stagnation decay exit (${Math.round(pos.openDurationMs / 1000)}s >= ${Math.round(cfg.maxHoldMs / 1000)}s maxHoldMs)`,
      grossPnlQuote: Number(pos.grossPnl.toFixed(4)),
      estimatedFrictionQuote: Number(pos.estimatedRoundTripCostQuote.toFixed(4)),
      netPnlQuote: net,
    };
  }

  return {
    positionId: pos.positionId,
    symbol: pos.symbol,
    strategyId: pos.strategyId,
    action: 'HOLD',
    shouldExit: false,
    reason:
      pos.grossPnl > 0 && net < cfg.minNetProfitQuote
        ? `Gross positive (${pos.grossPnl.toFixed(2)}) blocked by net-of-friction floor (${net.toFixed(2)} < ${cfg.minNetProfitQuote.toFixed(2)})`
        : `Holding micro_harvest position (net ${net.toFixed(2)}, elapsed ${Math.round(pos.openDurationMs / 1000)}s)`,
    grossPnlQuote: Number(pos.grossPnl.toFixed(4)),
    estimatedFrictionQuote: Number(pos.estimatedRoundTripCostQuote.toFixed(4)),
    netPnlQuote: net,
  };
}

export function evaluateCooldownGate(params: {
  symbol: string;
  strategyId: DualLaneStrategyId;
  lastExitMs?: number;
  cooldownMs: number;
  nowMs: number;
}): { allowed: boolean; remainingMs: number; reason: string } {
  if (typeof params.lastExitMs !== 'number' || !Number.isFinite(params.lastExitMs)) {
    return { allowed: true, remainingMs: 0, reason: 'NO_PRIOR_COOLDOWN' };
  }
  const elapsed = Math.max(0, params.nowMs - params.lastExitMs);
  if (elapsed < params.cooldownMs) {
    const remainingMs = params.cooldownMs - elapsed;
    return {
      allowed: false,
      remainingMs,
      reason: `ANTI_CHURN_COOLDOWN_ACTIVE (${params.symbol}/${params.strategyId}: ${Math.ceil(remainingMs / 1000)}s remaining)`,
    };
  }
  return { allowed: true, remainingMs: 0, reason: 'COOLDOWN_ELAPSED' };
}

export interface LongTermHoldConfig {
  initialStopPrice: number;
  trailDistancePrice: number;
  lockBreakevenAtGainPrice: number;
  dailySwapLongQuotePerUnit?: number;
  dailySwapShortQuotePerUnit?: number;
}

export interface LongTermState {
  positionId: string;
  strategyId: 'long_term_hold';
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  qty: number;
  extremeFavorablePrice: number;
  activeStopPrice: number;
  breakevenLocked: boolean;
  thesisInvalidated: boolean;
  accruedSwapQuote: number;
  estimatedRoundTripCostQuote: number;
  lastRolloverUtcDay?: string;
  openedAtMs?: number;
}

export interface LongTermUpdateResult {
  nextState: LongTermState;
  decision: ExitDecision;
  trendCaptureEfficiencyPct: number;
  favorableExcursionPrice: number;
  stopRatcheted: boolean;
}

export function createInitialLongTermState(params: {
  positionId: string;
  symbol: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  qty: number;
  config: LongTermHoldConfig;
  estimatedRoundTripCostQuote?: number;
  openedAtMs?: number;
}): LongTermState {
  return {
    positionId: params.positionId,
    strategyId: 'long_term_hold',
    symbol: params.symbol,
    side: params.side,
    entryPrice: params.entryPrice,
    qty: params.qty,
    extremeFavorablePrice: params.entryPrice,
    activeStopPrice: params.config.initialStopPrice,
    breakevenLocked: false,
    thesisInvalidated: false,
    accruedSwapQuote: 0,
    estimatedRoundTripCostQuote: params.estimatedRoundTripCostQuote ?? 0,
    openedAtMs: params.openedAtMs,
  };
}

export function updateLongTermPosition(
  side: 'LONG' | 'SHORT',
  entryPrice: number,
  currentPrice: number,
  state: LongTermState,
  cfg: LongTermHoldConfig
): LongTermUpdateResult {
  let nextExtreme = state.extremeFavorablePrice;
  let nextStop = state.activeStopPrice;
  let breakevenLocked = state.breakevenLocked;

  if (side === 'LONG') {
    nextExtreme = Math.max(state.extremeFavorablePrice, currentPrice);
    const candidateTrailStop = nextExtreme - Math.max(0, cfg.trailDistancePrice);
    // Monotonic ratchet: LONG stop may only move up, never down
    nextStop = Math.max(nextStop, cfg.initialStopPrice, candidateTrailStop);
    if (nextExtreme - entryPrice >= cfg.lockBreakevenAtGainPrice) {
      nextStop = Math.max(nextStop, entryPrice);
      breakevenLocked = true;
    }
  } else {
    nextExtreme = Math.min(state.extremeFavorablePrice, currentPrice);
    const candidateTrailStop = nextExtreme + Math.max(0, cfg.trailDistancePrice);
    // Monotonic ratchet: SHORT stop may only move down, never up
    nextStop = Math.min(nextStop, cfg.initialStopPrice, candidateTrailStop);
    if (entryPrice - nextExtreme >= cfg.lockBreakevenAtGainPrice) {
      nextStop = Math.min(nextStop, entryPrice);
      breakevenLocked = true;
    }
  }

  const stopRatcheted =
    side === 'LONG' ? nextStop > state.activeStopPrice : nextStop < state.activeStopPrice;

  const nextState: LongTermState = {
    ...state,
    side,
    entryPrice,
    extremeFavorablePrice: Number(nextExtreme.toFixed(6)),
    activeStopPrice: Number(nextStop.toFixed(6)),
    breakevenLocked,
  };

  const priceDelta = side === 'LONG' ? currentPrice - entryPrice : entryPrice - currentPrice;
  const grossPnlQuote = Number((priceDelta * state.qty).toFixed(4));
  const netPnlQuote = Number(
    (grossPnlQuote - state.estimatedRoundTripCostQuote + state.accruedSwapQuote).toFixed(4)
  );
  const initialRiskPerUnit = Math.max(1e-9, Math.abs(entryPrice - cfg.initialStopPrice));
  const rMultiple = Number((priceDelta / initialRiskPerUnit).toFixed(3));
  const favorableExcursionPrice =
    side === 'LONG' ? Math.max(0, nextExtreme - entryPrice) : Math.max(0, entryPrice - nextExtreme);
  const trendCaptureEfficiencyPct =
    favorableExcursionPrice > 1e-9
      ? Number(Math.max(0, Math.min(100, (priceDelta / favorableExcursionPrice) * 100)).toFixed(2))
      : 0;

  const stopTriggered =
    side === 'LONG' ? currentPrice <= nextStop : currentPrice >= nextStop;

  if (state.thesisInvalidated) {
    return {
      nextState,
      decision: {
        positionId: state.positionId,
        symbol: state.symbol,
        strategyId: 'long_term_hold',
        action: 'EXIT_THESIS',
        shouldExit: true,
        reason: 'Macro / higher-timeframe structural thesis invalidated',
        grossPnlQuote,
        estimatedFrictionQuote: Number(state.estimatedRoundTripCostQuote.toFixed(4)),
        netPnlQuote,
        rMultiple,
      },
      trendCaptureEfficiencyPct,
      favorableExcursionPrice: Number(favorableExcursionPrice.toFixed(6)),
      stopRatcheted,
    };
  }

  if (stopTriggered) {
    return {
      nextState,
      decision: {
        positionId: state.positionId,
        symbol: state.symbol,
        strategyId: 'long_term_hold',
        action: 'EXIT_TRAIL',
        shouldExit: true,
        reason: `Trailing stop triggered at ${nextStop.toFixed(4)} (mark ${currentPrice.toFixed(4)}, ${breakevenLocked ? 'breakeven locked' : 'initial/trail stop'})`,
        grossPnlQuote,
        estimatedFrictionQuote: Number(state.estimatedRoundTripCostQuote.toFixed(4)),
        netPnlQuote,
        rMultiple,
      },
      trendCaptureEfficiencyPct,
      favorableExcursionPrice: Number(favorableExcursionPrice.toFixed(6)),
      stopRatcheted,
    };
  }

  return {
    nextState,
    decision: {
      positionId: state.positionId,
      symbol: state.symbol,
      strategyId: 'long_term_hold',
      action: 'HOLD',
      shouldExit: false,
      reason: `Compounding hold active (${rMultiple.toFixed(2)}R, extreme ${nextExtreme.toFixed(4)}, activeStop ${nextStop.toFixed(4)})`,
      grossPnlQuote,
      estimatedFrictionQuote: Number(state.estimatedRoundTripCostQuote.toFixed(4)),
      netPnlQuote,
      rMultiple,
    },
    trendCaptureEfficiencyPct,
    favorableExcursionPrice: Number(favorableExcursionPrice.toFixed(6)),
    stopRatcheted,
  };
}

export function applyDailyRolloverSwapCarry(
  state: LongTermState,
  cfg: LongTermHoldConfig,
  rolloverUtcIso: string
): {
  nextState: LongTermState;
  applied: boolean;
  multiplier: 1 | 3;
  swapDeltaQuote: number;
} {
  const dt = new Date(rolloverUtcIso);
  if (Number.isNaN(dt.getTime())) {
    return { nextState: state, applied: false, multiplier: 1, swapDeltaQuote: 0 };
  }
  const utcDayKey = dt.toISOString().slice(0, 10);
  if (state.lastRolloverUtcDay === utcDayKey) {
    return { nextState: state, applied: false, multiplier: 1, swapDeltaQuote: 0 };
  }
  // Wednesday UTC rollover (day === 3) applies 3x triple-swap carry accounting
  const multiplier: 1 | 3 = dt.getUTCDay() === 3 ? 3 : 1;
  const perUnitRate =
    state.side === 'LONG'
      ? cfg.dailySwapLongQuotePerUnit ?? -0.02
      : cfg.dailySwapShortQuotePerUnit ?? 0.005;
  const swapDeltaQuote = Number((perUnitRate * state.qty * multiplier).toFixed(4));

  return {
    nextState: {
      ...state,
      accruedSwapQuote: Number((state.accruedSwapQuote + swapDeltaQuote).toFixed(4)),
      lastRolloverUtcDay: utcDayKey,
    },
    applied: true,
    multiplier,
    swapDeltaQuote,
  };
}

export interface DualLanePositionEntry {
  snapshot: PositionSnapshot;
  microConfig?: MicroProfitConfig;
  longTermConfig?: LongTermHoldConfig;
  longTermState?: LongTermState;
}

export interface UnifiedCrossLaneRiskSnapshot {
  accountEquityQuote: number;
  microLaneNotionalQuote: number;
  longTermLaneNotionalQuote: number;
  totalGrossNotionalQuote: number;
  marginRequiredQuote: number;
  freeMarginQuote: number;
  marginUtilizationPct: number;
  microNetFloatingPnlQuote: number;
  longTermNetFloatingPnlQuote: number;
  combinedFloatingPnlQuote: number;
  dailyRealizedPnlQuote: number;
  newEntriesPermitted: boolean;
  riskGuardianReason: string;
}

export interface DualLaneEvaluationReport {
  evaluatedAtUtc: string;
  microDecisions: ExitDecision[];
  longTermUpdates: LongTermUpdateResult[];
  crossLaneRisk: UnifiedCrossLaneRiskSnapshot;
  isolationVerified: boolean;
  isolationNote: string;
}

export function evaluateDualLaneCoordinator(params: {
  entries: DualLanePositionEntry[];
  accountEquityQuote: number;
  leverage: number;
  maxMarginUtilizationPct: number;
  dailyLossLimitQuote: number;
  dailyRealizedPnlQuote: number;
  nowUtcIso?: string;
}): DualLaneEvaluationReport {
  const nowIso = params.nowUtcIso ?? new Date().toISOString();
  const microDecisions: ExitDecision[] = [];
  const longTermUpdates: LongTermUpdateResult[] = [];

  let microNotional = 0;
  let longTermNotional = 0;
  let microFloating = 0;
  let longTermFloating = 0;

  for (const entry of params.entries) {
    const snap = entry.snapshot;
    const notional = Math.abs(snap.qty * snap.markPrice);

    // Strict lane partition by strategy_id:
    // System A ("micro_harvest") NEVER touches System B ("long_term_hold") positions even on identical symbols.
    if (snap.strategyId === 'micro_harvest') {
      microNotional += notional;
      const decision = evaluateMicroProfitExit(
        snap,
        entry.microConfig ?? DEFAULT_MICRO_PROFIT_CONFIG
      );
      microFloating += decision.netPnlQuote;
      microDecisions.push(decision);
    } else if (snap.strategyId === 'long_term_hold' && entry.longTermState && entry.longTermConfig) {
      longTermNotional += notional;
      const updated = updateLongTermPosition(
        snap.side,
        entry.longTermState.entryPrice,
        snap.markPrice,
        entry.longTermState,
        entry.longTermConfig
      );
      longTermFloating += updated.decision.netPnlQuote;
      longTermUpdates.push(updated);
    }
  }

  const totalGrossNotionalQuote = Number((microNotional + longTermNotional).toFixed(2));
  const effLeverage = Math.max(1, params.leverage);
  const marginRequiredQuote = Number((totalGrossNotionalQuote / effLeverage).toFixed(2));
  const totalEquity = params.accountEquityQuote + microFloating + longTermFloating;
  const freeMarginQuote = Number((totalEquity - marginRequiredQuote).toFixed(2));
  const marginUtilizationPct =
    totalEquity > 0 ? Number(((marginRequiredQuote / totalEquity) * 100).toFixed(2)) : 100;

  const dailyBreached = params.dailyRealizedPnlQuote + microFloating + longTermFloating <= -Math.abs(params.dailyLossLimitQuote);
  const marginBreached = marginUtilizationPct > params.maxMarginUtilizationPct || freeMarginQuote <= 0;
  const newEntriesPermitted = !dailyBreached && !marginBreached;

  const riskGuardianReason = dailyBreached
    ? 'CROSS_LANE_DAILY_LOSS_CIRCUIT_BREAKER'
    : marginBreached
    ? `CROSS_LANE_MARGIN_CAP_EXCEEDED (${marginUtilizationPct}% > ${params.maxMarginUtilizationPct}%)`
    : 'WITHIN_CROSS_LANE_MARGIN_AND_LOSS_ENVELOPE';

  const microSymbols = new Set(microDecisions.map((d) => d.symbol));
  const sharedSymbols = longTermUpdates
    .map((u) => u.nextState.symbol)
    .filter((sym) => microSymbols.has(sym));

  return {
    evaluatedAtUtc: nowIso,
    microDecisions,
    longTermUpdates,
    crossLaneRisk: {
      accountEquityQuote: Number(params.accountEquityQuote.toFixed(2)),
      microLaneNotionalQuote: Number(microNotional.toFixed(2)),
      longTermLaneNotionalQuote: Number(longTermNotional.toFixed(2)),
      totalGrossNotionalQuote,
      marginRequiredQuote,
      freeMarginQuote,
      marginUtilizationPct,
      microNetFloatingPnlQuote: Number(microFloating.toFixed(2)),
      longTermNetFloatingPnlQuote: Number(longTermFloating.toFixed(2)),
      combinedFloatingPnlQuote: Number((microFloating + longTermFloating).toFixed(2)),
      dailyRealizedPnlQuote: Number(params.dailyRealizedPnlQuote.toFixed(2)),
      newEntriesPermitted,
      riskGuardianReason,
    },
    isolationVerified: true,
    isolationNote:
      sharedSymbols.length > 0
        ? `Dual-lane isolation active on shared symbol(s) [${Array.from(new Set(sharedSymbols)).join(', ')}] partitioned strictly by strategy_id.`
        : 'Strict strategy_id ledger partition enforced across micro_harvest and long_term_hold.',
  };
}
