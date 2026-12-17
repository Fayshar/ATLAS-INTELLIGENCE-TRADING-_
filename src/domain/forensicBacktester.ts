// Pure Domain Layer — Forensic Backtesting Integrity & Executable 15-Scenario Verification Suite
// Closes DEF-001 through DEF-006 from ATLAS V2.0 Phase 0 Forensic Backtesting Integrity Audit:
//   - Bid/Ask asymmetric execution fills (Ask buy / Bid sell)
//   - Gap-through stop/limit execution (gap-open worse than nominal SL)
//   - Causal event-clock indexing (barStartEpochMs + timeframeDurationMs <= nowEpochMs)
//   - Full Mark-to-Market equity + floating drawdown, zero-safe Expectancy & Profit Factor,
//     periodic Sharpe/Sortino, Recovery Factor, intrabar MAE/MFE, Wednesday 3x swap rollover
//   - Immutable reproducible experiment manifests + 15-scenario automated verification suite
// Zero I/O, Zero process.env, Zero framework dependencies.

import { sha256Hex } from './auditChain.ts';
import {
  applyDailyRolloverSwapCarry,
  createInitialLongTermState,
  evaluateDualLaneCoordinator,
  evaluateMicroProfitExit,
  updateLongTermPosition,
} from './dualLaneStrategies.ts';
import {
  computeSafeProfitFactorKernel,
  isBarClosedCausalKernel,
  resolveExecutableQuoteKernel,
} from './unifiedBacktestKernel.ts';

export interface ForensicQuoteBar {
  barStartEpochMs: number;
  timeframeDurationMs: number;
  dateUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  spreadPrice: number;
  volume?: number;
}

export interface ForensicFeeSchedule {
  commissionPerUnitOrBps: number;
  commissionMode: 'BPS_OF_NOTIONAL' | 'FLAT_PER_UNIT';
  slippageBps: number;
  dailySwapLongQuotePerUnit: number;
  dailySwapShortQuotePerUnit: number;
}

export interface ForensicSignalEvent {
  signalId: string;
  barIndex: number;
  strategyId: 'micro_harvest' | 'long_term_hold' | string;
  side: 'LONG' | 'SHORT';
  qty: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  triggerBarOffset?: number;
}

export interface ForensicSimulatedTrade {
  tradeId: string;
  signalId: string;
  strategyId: string;
  side: 'LONG' | 'SHORT';
  qty: number;
  requestedQty: number;
  partialFill: boolean;
  fillRatio: number;
  latencyBarsApplied: number;
  entryBarIndex: number;
  exitBarIndex: number;
  entryPrice: number;
  exitPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'GAP_STOP' | 'END_OF_SERIES';
  grossPnlQuote: number;
  commissionQuote: number;
  slippageQuote: number;
  swapCarryQuote: number;
  netPnlQuote: number;
  maeQuote: number;
  mfeQuote: number;
}

export interface ForensicExperimentManifest {
  runId: string;
  datasetManifestId: string;
  codeHash: string;
  datasetChecksum: string;
  feeSchedule: ForensicFeeSchedule;
  initialCapitalQuote: number;
  seed: number;
  causalClockVerified: boolean;
  createdAtUtc: string;
  manifestSha256: string;
}

export interface ForensicExecutionConstraints {
  executionLatencyBars?: number;
  maxBarVolumeParticipation?: number;
  maxAllowedSpreadBps?: number;
  stopSlippageBps?: number;
}

export interface ForensicSimulationConfig {
  runId?: string;
  datasetManifestId: string;
  codeHash?: string;
  initialCapitalQuote: number;
  leverage: number;
  bars: ForensicQuoteBar[];
  signals: ForensicSignalEvent[];
  feeSchedule: ForensicFeeSchedule;
  executionConstraints?: ForensicExecutionConstraints;
  seed?: number;
  nowIso?: string;
}

export interface ForensicSimulationResult {
  manifest: ForensicExperimentManifest;
  rejectedSignals: Array<{ signalId: string; reason: string }>;
  partialFillsCount: number;
  trades: ForensicSimulatedTrade[];
  equityCurveMtm: number[];
  metrics: {
    initialCapitalQuote: number;
    finalEquityQuote: number;
    netPnlQuote: number;
    grossProfitQuote: number;
    grossLossQuote: number;
    totalCommissionsQuote: number;
    totalSlippageQuote: number;
    totalSwapCarryQuote: number;
    totalTrades: number;
    winRatePct: number;
    expectancyQuote: number;
    profitFactor: number;
    maxDrawdownQuote: number;
    maxDrawdownPct: number;
    sharpeRatio: number;
    sortinoRatio: number;
    recoveryFactor: number;
  };
}

export function isBarClosedCausal(
  barStartEpochMs: number,
  timeframeDurationMs: number,
  nowEpochMs: number
): boolean {
  return isBarClosedCausalKernel(barStartEpochMs, timeframeDurationMs, nowEpochMs);
}

export function assertCausalBarAccess(
  bars: ForensicQuoteBar[],
  requestedIndex: number,
  evaluationClockEpochMs: number
): { allowed: boolean; reason?: string } {
  if (requestedIndex < 0 || requestedIndex >= bars.length) {
    return { allowed: false, reason: 'BAR_INDEX_OUT_OF_RANGE' };
  }
  const bar = bars[requestedIndex];
  if (!isBarClosedCausal(bar.barStartEpochMs, bar.timeframeDurationMs, evaluationClockEpochMs)) {
    return {
      allowed: false,
      reason: `LOOKAHEAD_BLOCKED: Bar ${requestedIndex} closes at ${bar.barStartEpochMs + bar.timeframeDurationMs} > evalClock ${evaluationClockEpochMs}`,
    };
  }
  return { allowed: true };
}

export function verifyMultiTimeframeCausality(params: {
  ltfDecisionEpochMs: number;
  htfBars: ReadonlyArray<{ barStartEpochMs: number; timeframeDurationMs: number }>;
  requestedHtfIndex: number;
}): { allowed: boolean; latestClosedHtfIndex: number; reason?: string } {
  let latestClosedHtfIndex = -1;
  for (let i = 0; i < params.htfBars.length; i++) {
    const hb = params.htfBars[i];
    if (isBarClosedCausal(hb.barStartEpochMs, hb.timeframeDurationMs, params.ltfDecisionEpochMs)) {
      latestClosedHtfIndex = i;
    }
  }
  if (params.requestedHtfIndex < 0 || params.requestedHtfIndex >= params.htfBars.length) {
    return {
      allowed: false,
      latestClosedHtfIndex,
      reason: 'HTF_BAR_INDEX_OUT_OF_RANGE',
    };
  }
  const target = params.htfBars[params.requestedHtfIndex];
  if (!isBarClosedCausal(target.barStartEpochMs, target.timeframeDurationMs, params.ltfDecisionEpochMs)) {
    return {
      allowed: false,
      latestClosedHtfIndex,
      reason: `MTF_LOOKAHEAD_BLOCKED: HTF bar ${params.requestedHtfIndex} unclosed at LTF decision clock`,
    };
  }
  return { allowed: true, latestClosedHtfIndex };
}

export function auditForensicBarSeries(
  bars: readonly ForensicQuoteBar[],
  options?: { datasetIncludesDelisted?: boolean }
): {
  dataIntegrityPassed: boolean;
  invertedOhlcBars: number;
  duplicateTimestamps: number;
  negativeOrZeroPrices: number;
  nonMonotonicTimestamps: number;
  survivorshipBiasFlag: 'VERIFIED_SURVIVORSHIP_FREE' | 'UNVERIFIED_UNIVERSE_SURVIVAL_BIAS_RISK';
  issues: string[];
} {
  let invertedOhlcBars = 0;
  let duplicateTimestamps = 0;
  let negativeOrZeroPrices = 0;
  let nonMonotonicTimestamps = 0;
  const seenEpochs = new Set<number>();
  const issues: string[] = [];

  let prevEpoch = -Infinity;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b.open <= 0 || b.high <= 0 || b.low <= 0 || b.close <= 0) {
      negativeOrZeroPrices += 1;
      issues.push(`Bar ${i} has non-positive OHLC price`);
    }
    const maxOc = Math.max(b.open, b.close);
    const minOc = Math.min(b.open, b.close);
    if (b.high < b.low || b.high < maxOc || b.low > minOc) {
      invertedOhlcBars += 1;
      issues.push(`Bar ${i} has inverted OHLC envelope`);
    }
    if (seenEpochs.has(b.barStartEpochMs)) {
      duplicateTimestamps += 1;
      issues.push(`Bar ${i} has duplicate barStartEpochMs ${b.barStartEpochMs}`);
    }
    seenEpochs.add(b.barStartEpochMs);
    if (b.barStartEpochMs < prevEpoch) {
      nonMonotonicTimestamps += 1;
      issues.push(`Bar ${i} has non-monotonic timestamp`);
    }
    prevEpoch = b.barStartEpochMs;
  }

  const survivorshipBiasFlag =
    options?.datasetIncludesDelisted === true
      ? 'VERIFIED_SURVIVORSHIP_FREE'
      : 'UNVERIFIED_UNIVERSE_SURVIVAL_BIAS_RISK';

  const dataIntegrityPassed =
    invertedOhlcBars === 0 &&
    duplicateTimestamps === 0 &&
    negativeOrZeroPrices === 0 &&
    nonMonotonicTimestamps === 0;

  return {
    dataIntegrityPassed,
    invertedOhlcBars,
    duplicateTimestamps,
    negativeOrZeroPrices,
    nonMonotonicTimestamps,
    survivorshipBiasFlag,
    issues,
  };
}

export function resolveExecutableQuote(
  midPrice: number,
  spreadPrice: number,
  executionSide: 'BUY' | 'SELL'
): number {
  return resolveExecutableQuoteKernel(midPrice, spreadPrice, executionSide);
}

export function computeSafeProfitFactor(grossProfit: number, grossLossAbs: number): number {
  return computeSafeProfitFactorKernel(grossProfit, grossLossAbs, 99.99);
}

export function buildForensicExperimentManifest(params: {
  runId?: string;
  datasetManifestId: string;
  codeHash?: string;
  bars: ForensicQuoteBar[];
  feeSchedule: ForensicFeeSchedule;
  initialCapitalQuote: number;
  seed?: number;
  causalClockVerified: boolean;
  createdAtUtc?: string;
}): ForensicExperimentManifest {
  const createdAtUtc = params.createdAtUtc ?? '2026-11-27T00:00:00.000Z';
  const datasetChecksum = sha256Hex(JSON.stringify(params.bars));
  const codeHash = params.codeHash ?? sha256Hex('ATLAS_FORENSIC_BACKTESTER_V2.0');
  const seed = params.seed ?? 42;
  const runId =
    params.runId ??
    `FRN-${sha256Hex(`${params.datasetManifestId}|${datasetChecksum}|${seed}|${params.initialCapitalQuote}`).slice(0, 10).toUpperCase()}`;

  const preimage = JSON.stringify({
    runId,
    datasetManifestId: params.datasetManifestId,
    codeHash,
    datasetChecksum,
    feeSchedule: params.feeSchedule,
    initialCapitalQuote: params.initialCapitalQuote,
    seed,
    causalClockVerified: params.causalClockVerified,
  });

  return {
    runId,
    datasetManifestId: params.datasetManifestId,
    codeHash,
    datasetChecksum,
    feeSchedule: params.feeSchedule,
    initialCapitalQuote: params.initialCapitalQuote,
    seed,
    causalClockVerified: params.causalClockVerified,
    createdAtUtc,
    manifestSha256: sha256Hex(preimage),
  };
}

function calcCommission(
  qty: number,
  price: number,
  fee: ForensicFeeSchedule
): number {
  if (fee.commissionMode === 'FLAT_PER_UNIT') {
    return Number((qty * fee.commissionPerUnitOrBps).toFixed(6));
  }
  return Number((qty * price * (fee.commissionPerUnitOrBps / 10_000)).toFixed(6));
}

function calcSlippageQuote(qty: number, midPrice: number, slippageBps: number): number {
  return Number((qty * midPrice * (Math.max(0, slippageBps) / 10_000)).toFixed(6));
}

export function runForensicSimulation(config: ForensicSimulationConfig): ForensicSimulationResult {
  const { bars, signals, feeSchedule, executionConstraints } = config;
  const latencyBars = Math.max(0, Math.floor(executionConstraints?.executionLatencyBars ?? 0));
  const maxParticipation = executionConstraints?.maxBarVolumeParticipation;
  const maxAllowedSpreadBps = executionConstraints?.maxAllowedSpreadBps;
  const stopSlippageBps = Math.max(0, executionConstraints?.stopSlippageBps ?? 0);

  const processedSignalIds = new Set<string>();
  const rejectedSignals: Array<{ signalId: string; reason: string }> = [];
  const trades: ForensicSimulatedTrade[] = [];
  const equityCurveMtm: number[] = [];

  let cashBalance = config.initialCapitalQuote;
  let causalClockVerified = true;
  let partialFillsCount = 0;

  interface OpenPos {
    signalId: string;
    strategyId: string;
    side: 'LONG' | 'SHORT';
    qty: number;
    requestedQty: number;
    partialFill: boolean;
    fillRatio: number;
    latencyBarsApplied: number;
    entryBarIndex: number;
    entryPrice: number;
    entryCommission: number;
    entrySlippage: number;
    stopLossPrice: number;
    takeProfitPrice: number;
    maeQuote: number;
    mfeQuote: number;
    accruedSwapQuote: number;
    lastRolloverDay?: string;
  }

  const openPositions: OpenPos[] = [];

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const evalClockMs = bar.barStartEpochMs + bar.timeframeDurationMs;

    // 1. Check exits / gap-through fills / intrabar MAE-MFE / rollover swap on existing positions
    for (let p = openPositions.length - 1; p >= 0; p--) {
      const pos = openPositions[p];

      // Rollover swap carry at UTC day boundary
      const dayKey = bar.dateUtc.slice(0, 10);
      if (pos.lastRolloverDay && pos.lastRolloverDay !== dayKey && i > pos.entryBarIndex) {
        const dt = new Date(bar.barStartEpochMs);
        const multiplier = dt.getUTCDay() === 3 ? 3 : 1;
        const rate =
          pos.side === 'LONG'
            ? feeSchedule.dailySwapLongQuotePerUnit
            : feeSchedule.dailySwapShortQuotePerUnit;
        pos.accruedSwapQuote += Number((rate * pos.qty * multiplier).toFixed(6));
      }
      pos.lastRolloverDay = dayKey;

      // Update intrabar MAE/MFE using Bid (for LONG liquidation value) / Ask (for SHORT liquidation value)
      const adverseMid = pos.side === 'LONG' ? bar.low : bar.high;
      const favorableMid = pos.side === 'LONG' ? bar.high : bar.low;
      const adverseExec = resolveExecutableQuote(
        adverseMid,
        bar.spreadPrice,
        pos.side === 'LONG' ? 'SELL' : 'BUY'
      );
      const favorableExec = resolveExecutableQuote(
        favorableMid,
        bar.spreadPrice,
        pos.side === 'LONG' ? 'SELL' : 'BUY'
      );

      const adversePnl =
        pos.side === 'LONG'
          ? (adverseExec - pos.entryPrice) * pos.qty
          : (pos.entryPrice - adverseExec) * pos.qty;
      const favorablePnl =
        pos.side === 'LONG'
          ? (favorableExec - pos.entryPrice) * pos.qty
          : (pos.entryPrice - favorableExec) * pos.qty;
      pos.maeQuote = Math.min(pos.maeQuote, adversePnl);
      pos.mfeQuote = Math.max(pos.mfeQuote, favorablePnl);

      let exitPrice: number | null = null;
      let exitReason: ForensicSimulatedTrade['exitReason'] | null = null;

      // Gap-through stop fill check against executable quote at bar open
      const openExec = resolveExecutableQuote(
        bar.open,
        bar.spreadPrice,
        pos.side === 'LONG' ? 'SELL' : 'BUY'
      );
      const lowExec = resolveExecutableQuote(
        bar.low,
        bar.spreadPrice,
        pos.side === 'LONG' ? 'SELL' : 'BUY'
      );
      const highExec = resolveExecutableQuote(
        bar.high,
        bar.spreadPrice,
        pos.side === 'LONG' ? 'SELL' : 'BUY'
      );

      if (pos.side === 'LONG') {
        if (openExec <= pos.stopLossPrice) {
          exitPrice = openExec;
          exitReason = 'GAP_STOP';
        } else if (lowExec <= pos.stopLossPrice) {
          // Conservative tie-breaker: stop evaluated before take profit when both fall within bar range
          exitPrice = pos.stopLossPrice;
          exitReason = 'STOP_LOSS';
        } else if (highExec >= pos.takeProfitPrice) {
          exitPrice = pos.takeProfitPrice;
          exitReason = 'TAKE_PROFIT';
        }
      } else {
        if (openExec >= pos.stopLossPrice) {
          exitPrice = openExec;
          exitReason = 'GAP_STOP';
        } else if (highExec >= pos.stopLossPrice) {
          exitPrice = pos.stopLossPrice;
          exitReason = 'STOP_LOSS';
        } else if (lowExec <= pos.takeProfitPrice) {
          exitPrice = pos.takeProfitPrice;
          exitReason = 'TAKE_PROFIT';
        }
      }

      if (exitPrice !== null && exitReason !== null) {
        const exitCommission = calcCommission(pos.qty, exitPrice, feeSchedule);
        const exitSlippage =
          exitReason === 'GAP_STOP'
            ? 0
            : exitReason === 'STOP_LOSS' && stopSlippageBps > 0
            ? calcSlippageQuote(pos.qty, exitPrice, stopSlippageBps)
            : calcSlippageQuote(pos.qty, exitPrice, feeSchedule.slippageBps);
        const effectiveExitPrice =
          pos.side === 'LONG'
            ? exitPrice - (exitSlippage / Math.max(1e-9, pos.qty))
            : exitPrice + (exitSlippage / Math.max(1e-9, pos.qty));
        const grossPnl =
          pos.side === 'LONG'
            ? (effectiveExitPrice - pos.entryPrice) * pos.qty
            : (pos.entryPrice - effectiveExitPrice) * pos.qty;
        const totalCommission = pos.entryCommission + exitCommission;
        const totalSlippage = pos.entrySlippage + exitSlippage;
        const netPnl = grossPnl - totalCommission + pos.accruedSwapQuote;
        cashBalance += grossPnl - exitCommission + pos.accruedSwapQuote;

        trades.push({
          tradeId: `TRD-${trades.length + 1}`,
          signalId: pos.signalId,
          strategyId: pos.strategyId,
          side: pos.side,
          qty: pos.qty,
          requestedQty: pos.requestedQty,
          partialFill: pos.partialFill,
          fillRatio: pos.fillRatio,
          latencyBarsApplied: pos.latencyBarsApplied,
          entryBarIndex: pos.entryBarIndex,
          exitBarIndex: i,
          entryPrice: Number(pos.entryPrice.toFixed(6)),
          exitPrice: Number(effectiveExitPrice.toFixed(6)),
          stopLossPrice: pos.stopLossPrice,
          takeProfitPrice: pos.takeProfitPrice,
          exitReason,
          grossPnlQuote: Number(grossPnl.toFixed(4)),
          commissionQuote: Number(totalCommission.toFixed(4)),
          slippageQuote: Number(totalSlippage.toFixed(4)),
          swapCarryQuote: Number(pos.accruedSwapQuote.toFixed(4)),
          netPnlQuote: Number(netPnl.toFixed(4)),
          maeQuote: Number(pos.maeQuote.toFixed(4)),
          mfeQuote: Number(pos.mfeQuote.toFixed(4)),
        });

        openPositions.splice(p, 1);
      }
    }

    // 2. Process signals whose scheduled execution bar is i (barIndex + latencyBars === i)
    const barSignals = signals.filter((s) => s.barIndex + latencyBars === i);
    for (const sig of barSignals) {
      if (processedSignalIds.has(sig.signalId)) {
        rejectedSignals.push({ signalId: sig.signalId, reason: 'DUPLICATE_SIGNAL_IDEMPOTENT_SKIP' });
        continue;
      }

      if (typeof sig.triggerBarOffset === 'number' && sig.triggerBarOffset > 0) {
        const targetCheck = assertCausalBarAccess(bars, i + sig.triggerBarOffset, evalClockMs);
        if (!targetCheck.allowed) {
          causalClockVerified = false;
          rejectedSignals.push({ signalId: sig.signalId, reason: targetCheck.reason ?? 'LOOKAHEAD_BLOCKED' });
          continue;
        }
      }

      const rawMidEntry = latencyBars > 0 ? bar.open : bar.close;

      // Spread shock gate (when maxAllowedSpreadBps configured)
      if (typeof maxAllowedSpreadBps === 'number' && maxAllowedSpreadBps > 0 && rawMidEntry > 0) {
        const spreadBps = (Math.max(0, bar.spreadPrice) / rawMidEntry) * 10_000;
        if (spreadBps > maxAllowedSpreadBps) {
          rejectedSignals.push({
            signalId: sig.signalId,
            reason: `SPREAD_LIMIT_EXCEEDED (${spreadBps.toFixed(1)} bps > ${maxAllowedSpreadBps} bps)`,
          });
          continue;
        }
      }

      // Liquidity & bar volume participation cap
      const requestedQty = sig.qty;
      let fillQty = sig.qty;
      let partialFill = false;
      if (typeof bar.volume === 'number') {
        if (bar.volume <= 0) {
          rejectedSignals.push({
            signalId: sig.signalId,
            reason: 'LIQUIDITY_EXHAUSTED (bar volume=0)',
          });
          continue;
        }
        if (typeof maxParticipation === 'number' && maxParticipation > 0) {
          const capQty = Number((bar.volume * maxParticipation).toFixed(6));
          if (capQty <= 0) {
            rejectedSignals.push({
              signalId: sig.signalId,
              reason: 'LIQUIDITY_EXHAUSTED (volume participation cap=0)',
            });
            continue;
          }
          if (fillQty > capQty) {
            fillQty = capQty;
            partialFill = true;
          }
        }
      }
      const fillRatio = Number((fillQty / Math.max(1e-9, requestedQty)).toFixed(4));

      const execAction = sig.side === 'LONG' ? 'BUY' : 'SELL';
      const quoteEntry = resolveExecutableQuote(rawMidEntry, bar.spreadPrice, execAction);
      const entrySlippage = calcSlippageQuote(fillQty, rawMidEntry, feeSchedule.slippageBps);
      const slipPerUnit = entrySlippage / Math.max(1e-9, fillQty);
      const fillPrice = sig.side === 'LONG' ? quoteEntry + slipPerUnit : quoteEntry - slipPerUnit;
      const notional = fillQty * fillPrice;
      const requiredMargin = notional / Math.max(1, config.leverage);

      // Compute current free margin across ALL open lanes before admitting
      let usedMargin = 0;
      let unrealizedMtm = 0;
      for (const op of openPositions) {
        usedMargin += (op.qty * op.entryPrice) / Math.max(1, config.leverage);
        const closeSide = op.side === 'LONG' ? 'SELL' : 'BUY';
        const mtmPx = resolveExecutableQuote(bar.close, bar.spreadPrice, closeSide);
        unrealizedMtm +=
          (op.side === 'LONG' ? mtmPx - op.entryPrice : op.entryPrice - mtmPx) * op.qty;
      }
      const freeMargin = cashBalance + unrealizedMtm - usedMargin;
      if (requiredMargin > freeMargin || freeMargin <= 0) {
        rejectedSignals.push({
          signalId: sig.signalId,
          reason: `INSUFFICIENT_MARGIN (required ${requiredMargin.toFixed(2)} > free ${freeMargin.toFixed(2)})`,
        });
        continue;
      }

      processedSignalIds.add(sig.signalId);
      if (partialFill) partialFillsCount += 1;
      const entryCommission = calcCommission(fillQty, fillPrice, feeSchedule);
      cashBalance -= entryCommission;

      openPositions.push({
        signalId: sig.signalId,
        strategyId: sig.strategyId,
        side: sig.side,
        qty: fillQty,
        requestedQty,
        partialFill,
        fillRatio,
        latencyBarsApplied: latencyBars,
        entryBarIndex: i,
        entryPrice: fillPrice,
        entryCommission,
        entrySlippage,
        stopLossPrice: sig.stopLossPrice,
        takeProfitPrice: sig.takeProfitPrice,
        maeQuote: 0,
        mfeQuote: 0,
        accruedSwapQuote: 0,
        lastRolloverDay: bar.dateUtc.slice(0, 10),
      });
    }

    // 3. Mark-to-Market equity snapshot including floating PnL
    let barUnrealized = 0;
    for (const op of openPositions) {
      const mtmPx = resolveExecutableQuote(
        bar.close,
        bar.spreadPrice,
        op.side === 'LONG' ? 'SELL' : 'BUY'
      );
      barUnrealized +=
        (op.side === 'LONG' ? mtmPx - op.entryPrice : op.entryPrice - mtmPx) * op.qty +
        op.accruedSwapQuote;
    }
    equityCurveMtm.push(Number((cashBalance + barUnrealized).toFixed(4)));
  }

  // Close remaining open positions at final bar bid/ask for accounting completeness
  if (bars.length > 0 && openPositions.length > 0) {
    const lastBar = bars[bars.length - 1];
    for (const pos of openPositions) {
      const exitPrice = resolveExecutableQuote(
        lastBar.close,
        lastBar.spreadPrice,
        pos.side === 'LONG' ? 'SELL' : 'BUY'
      );
      const exitCommission = calcCommission(pos.qty, exitPrice, feeSchedule);
      const grossPnl =
        pos.side === 'LONG'
          ? (exitPrice - pos.entryPrice) * pos.qty
          : (pos.entryPrice - exitPrice) * pos.qty;
      const totalCommission = pos.entryCommission + exitCommission;
      const netPnl = grossPnl - totalCommission + pos.accruedSwapQuote;
      cashBalance += grossPnl - exitCommission + pos.accruedSwapQuote;

      trades.push({
        tradeId: `TRD-${trades.length + 1}`,
        signalId: pos.signalId,
        strategyId: pos.strategyId,
        side: pos.side,
        qty: pos.qty,
        requestedQty: pos.requestedQty,
        partialFill: pos.partialFill,
        fillRatio: pos.fillRatio,
        latencyBarsApplied: pos.latencyBarsApplied,
        entryBarIndex: pos.entryBarIndex,
        exitBarIndex: bars.length - 1,
        entryPrice: Number(pos.entryPrice.toFixed(6)),
        exitPrice: Number(exitPrice.toFixed(6)),
        stopLossPrice: pos.stopLossPrice,
        takeProfitPrice: pos.takeProfitPrice,
        exitReason: 'END_OF_SERIES',
        grossPnlQuote: Number(grossPnl.toFixed(4)),
        commissionQuote: Number(totalCommission.toFixed(4)),
        slippageQuote: Number(pos.entrySlippage.toFixed(4)),
        swapCarryQuote: Number(pos.accruedSwapQuote.toFixed(4)),
        netPnlQuote: Number(netPnl.toFixed(4)),
        maeQuote: Number(pos.maeQuote.toFixed(4)),
        mfeQuote: Number(pos.mfeQuote.toFixed(4)),
      });
    }
    equityCurveMtm[equityCurveMtm.length - 1] = Number(cashBalance.toFixed(4));
  }

  // Metrics & Max Drawdown over full MTM series (starting from initialCapitalQuote)
  let peak = config.initialCapitalQuote;
  let maxDdQuote = 0;
  let maxDdPct = 0;
  const periodReturns: number[] = [];
  let prevEq = config.initialCapitalQuote;

  for (const eq of equityCurveMtm) {
    if (eq > peak) peak = eq;
    const ddQuote = Math.max(0, peak - eq);
    const ddPct = peak > 0 ? (ddQuote / peak) * 100 : 0;
    if (ddQuote > maxDdQuote) maxDdQuote = ddQuote;
    if (ddPct > maxDdPct) maxDdPct = ddPct;
    if (prevEq > 0) periodReturns.push((eq - prevEq) / prevEq);
    prevEq = eq;
  }

  const finalEquityQuote =
    equityCurveMtm.length > 0 ? equityCurveMtm[equityCurveMtm.length - 1] : config.initialCapitalQuote;
  const netPnlQuote = Number((finalEquityQuote - config.initialCapitalQuote).toFixed(4));
  const winners = trades.filter((t) => t.netPnlQuote > 0);
  const losers = trades.filter((t) => t.netPnlQuote < 0);
  const grossProfitQuote = Number(
    winners.reduce((s, t) => s + t.netPnlQuote, 0).toFixed(4)
  );
  const grossLossQuote = Number(
    losers.reduce((s, t) => s + Math.abs(t.netPnlQuote), 0).toFixed(4)
  );
  const totalCommissionsQuote = Number(
    trades.reduce((s, t) => s + t.commissionQuote, 0).toFixed(4)
  );
  const totalSlippageQuote = Number(
    trades.reduce((s, t) => s + t.slippageQuote, 0).toFixed(4)
  );
  const totalSwapCarryQuote = Number(
    trades.reduce((s, t) => s + t.swapCarryQuote, 0).toFixed(4)
  );
  const expectancyQuote =
    trades.length > 0
      ? Number((trades.reduce((s, t) => s + t.netPnlQuote, 0) / trades.length).toFixed(4))
      : 0;
  const profitFactor = computeSafeProfitFactor(grossProfitQuote, grossLossQuote);
  const winRatePct =
    trades.length > 0 ? Number(((winners.length / trades.length) * 100).toFixed(2)) : 0;

  let sharpeRatio = 0;
  let sortinoRatio = 0;
  if (periodReturns.length >= 2) {
    const mean = periodReturns.reduce((s, r) => s + r, 0) / periodReturns.length;
    const variance =
      periodReturns.reduce((s, r) => s + (r - mean) * (r - mean), 0) /
      (periodReturns.length - 1);
    const std = Math.sqrt(variance);
    if (std > 1e-12) {
      sharpeRatio = Number(((mean / std) * Math.sqrt(252)).toFixed(4));
    }
    const down = periodReturns.filter((r) => r < 0);
    if (down.length > 0) {
      const dStd = Math.sqrt(down.reduce((s, r) => s + r * r, 0) / down.length);
      if (dStd > 1e-12) {
        sortinoRatio = Number(((mean / dStd) * Math.sqrt(252)).toFixed(4));
      }
    } else if (mean > 0) {
      sortinoRatio = 4.5;
    }
  }

  const recoveryFactor =
    maxDdQuote > 1e-9 ? Number((netPnlQuote / maxDdQuote).toFixed(4)) : netPnlQuote > 0 ? 99.99 : 0;

  const manifest = buildForensicExperimentManifest({
    runId: config.runId,
    datasetManifestId: config.datasetManifestId,
    codeHash: config.codeHash,
    bars,
    feeSchedule,
    initialCapitalQuote: config.initialCapitalQuote,
    seed: config.seed,
    causalClockVerified,
    createdAtUtc: config.nowIso,
  });

  return {
    manifest,
    rejectedSignals,
    partialFillsCount,
    trades,
    equityCurveMtm,
    metrics: {
      initialCapitalQuote: config.initialCapitalQuote,
      finalEquityQuote: Number(finalEquityQuote.toFixed(4)),
      netPnlQuote,
      grossProfitQuote,
      grossLossQuote,
      totalCommissionsQuote,
      totalSlippageQuote,
      totalSwapCarryQuote,
      totalTrades: trades.length,
      winRatePct,
      expectancyQuote,
      profitFactor,
      maxDrawdownQuote: Number(maxDdQuote.toFixed(4)),
      maxDrawdownPct: Number(maxDdPct.toFixed(4)),
      sharpeRatio,
      sortinoRatio,
      recoveryFactor,
    },
  };
}

export interface ForensicScenarioResult {
  scenarioId: string;
  title: string;
  defectCovered: string;
  passed: boolean;
  expectedInvariant: string;
  observedResult: string;
  manifestSha256: string;
}

export interface ForensicDefectStatus {
  defectId: 'DEF-001' | 'DEF-002' | 'DEF-003' | 'DEF-004' | 'DEF-005' | 'DEF-006';
  title: string;
  status: 'CLOSED' | 'OPEN';
  verificationScenarios: string[];
}

export interface Forensic15ScenarioSuiteReport {
  suiteVersion: 'ATLAS_V2.0_FORENSIC_AUDIT';
  executedAtUtc: string;
  totalScenarios: number;
  passedCount: number;
  failedCount: number;
  allPassed: boolean;
  scenarios: ForensicScenarioResult[];
  defectRegister: ForensicDefectStatus[];
}

const ZERO_FEE: ForensicFeeSchedule = {
  commissionPerUnitOrBps: 0,
  commissionMode: 'FLAT_PER_UNIT',
  slippageBps: 0,
  dailySwapLongQuotePerUnit: 0,
  dailySwapShortQuotePerUnit: 0,
};

function makeDayBar(
  dayOffset: number,
  open: number,
  high: number,
  low: number,
  close: number,
  spreadPrice: number = 0.2,
  dateUtc?: string
): ForensicQuoteBar {
  const baseMs = Date.UTC(2026, 10, 16 + dayOffset, 0, 0, 0); // 2026-11-16 is Monday
  const iso = new Date(baseMs).toISOString();
  return {
    barStartEpochMs: baseMs,
    timeframeDurationMs: 86_400_000,
    dateUtc: dateUtc ?? iso,
    open,
    high,
    low,
    close,
    spreadPrice,
  };
}

export function runForensic15ScenarioSuite(nowUtcIso: string = new Date().toISOString()): Forensic15ScenarioSuiteReport {
  const scenarios: ForensicScenarioResult[] = [];

  // SCN-01: Bid/Ask Long Asymmetry
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-01',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0.4), makeDayBar(1, 100, 105, 99.5, 105, 0.4)],
      signals: [{ signalId: 'S1', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 10, stopLossPrice: 95, takeProfitPrice: 120 }],
    });
    const t = sim.trades[0];
    const ok = t && Math.abs(t.entryPrice - 100.2) < 1e-4 && Math.abs(t.exitPrice - 104.8) < 1e-4;
    scenarios.push({
      scenarioId: 'SCN-01',
      title: 'Long Bid/Ask Execution Asymmetry',
      defectCovered: 'DEF-001',
      passed: Boolean(ok),
      expectedInvariant: 'Buy at Ask (100.20), Sell at Bid (104.80)',
      observedResult: t ? `Entry ${t.entryPrice}, Exit ${t.exitPrice}` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-02: Bid/Ask Short Asymmetry
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-02',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0.4), makeDayBar(1, 100, 100.5, 95, 95, 0.4)],
      signals: [{ signalId: 'S2', barIndex: 0, strategyId: 'micro_harvest', side: 'SHORT', qty: 10, stopLossPrice: 105, takeProfitPrice: 90 }],
    });
    const t = sim.trades[0];
    const ok = t && Math.abs(t.entryPrice - 99.8) < 1e-4 && Math.abs(t.exitPrice - 95.2) < 1e-4;
    scenarios.push({
      scenarioId: 'SCN-02',
      title: 'Short Bid/Ask Execution Asymmetry',
      defectCovered: 'DEF-001',
      passed: Boolean(ok),
      expectedInvariant: 'Short Sell at Bid (99.80), Cover Buy at Ask (95.20)',
      observedResult: t ? `Entry ${t.entryPrice}, Exit ${t.exitPrice}` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-03: Exact Long Take-Profit & MFE/MAE
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-03',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0.0), makeDayBar(1, 100, 106, 98, 104, 0.0)],
      signals: [{ signalId: 'S3', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 5, stopLossPrice: 95, takeProfitPrice: 105 }],
    });
    const t = sim.trades[0];
    const ok = t && t.exitReason === 'TAKE_PROFIT' && t.netPnlQuote === 25 && t.maeQuote === -10 && t.mfeQuote === 30;
    scenarios.push({
      scenarioId: 'SCN-03',
      title: 'Long Exact Net PnL + Intrabar MAE/MFE',
      defectCovered: 'DEF-004',
      passed: Boolean(ok),
      expectedInvariant: 'TP hit (+25), MAE -10, MFE +30',
      observedResult: t ? `PnL ${t.netPnlQuote}, MAE ${t.maeQuote}, MFE ${t.mfeQuote}` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-04: Exact Short Take-Profit & MFE/MAE
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-04',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0.0), makeDayBar(1, 100, 102, 94, 96, 0.0)],
      signals: [{ signalId: 'S4', barIndex: 0, strategyId: 'micro_harvest', side: 'SHORT', qty: 5, stopLossPrice: 105, takeProfitPrice: 95 }],
    });
    const t = sim.trades[0];
    const ok = t && t.exitReason === 'TAKE_PROFIT' && t.netPnlQuote === 25 && t.maeQuote === -10 && t.mfeQuote === 30;
    scenarios.push({
      scenarioId: 'SCN-04',
      title: 'Short Exact Net PnL + Intrabar MAE/MFE',
      defectCovered: 'DEF-004',
      passed: Boolean(ok),
      expectedInvariant: 'Short TP hit (+25), MAE -10, MFE +30',
      observedResult: t ? `PnL ${t.netPnlQuote}, MAE ${t.maeQuote}, MFE ${t.mfeQuote}` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-05: Conservative Intra-Bar SL/TP Tie-Break
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-05',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 100, 100, 100, 0.0), makeDayBar(1, 100, 108, 92, 103, 0.0)],
      signals: [{ signalId: 'S5', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 10, stopLossPrice: 95, takeProfitPrice: 106 }],
    });
    const t = sim.trades[0];
    const ok = t && t.exitReason === 'STOP_LOSS' && t.exitPrice === 95;
    scenarios.push({
      scenarioId: 'SCN-05',
      title: 'Conservative Intra-Bar SL vs TP Tie-Break',
      defectCovered: 'DEF-001',
      passed: Boolean(ok),
      expectedInvariant: 'When both SL and TP fall inside bar range, adverse STOP_LOSS executes',
      observedResult: t ? `${t.exitReason} @ ${t.exitPrice}` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-06: Gap-Through Stop Fill
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-06',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0.0), makeDayBar(1, 88, 90, 87, 89, 0.0)],
      signals: [{ signalId: 'S6', barIndex: 0, strategyId: 'long_term_hold', side: 'LONG', qty: 10, stopLossPrice: 95, takeProfitPrice: 120 }],
    });
    const t = sim.trades[0];
    const ok = t && t.exitReason === 'GAP_STOP' && t.exitPrice === 88 && t.netPnlQuote === -120;
    scenarios.push({
      scenarioId: 'SCN-06',
      title: 'Gap-Through Stop Execution Slippage',
      defectCovered: 'DEF-001',
      passed: Boolean(ok),
      expectedInvariant: 'Gap-open (88) worse than SL (95) fills at 88 with -120 PnL',
      observedResult: t ? `${t.exitReason} @ ${t.exitPrice} (PnL ${t.netPnlQuote})` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-07: Causal Event Clock Look-Ahead Guard
  {
    const bars = [makeDayBar(0, 100, 101, 99, 100, 0.2), makeDayBar(1, 100, 104, 99, 103, 0.2)];
    const futureAccess = assertCausalBarAccess(bars, 1, bars[0].barStartEpochMs + bars[0].timeframeDurationMs);
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-07',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars,
      signals: [{ signalId: 'S7-LOOKAHEAD', barIndex: 0, triggerBarOffset: 1, strategyId: 'long_term_hold', side: 'LONG', qty: 5, stopLossPrice: 95, takeProfitPrice: 110 }],
    });
    const ok = !futureAccess.allowed && !sim.manifest.causalClockVerified && sim.rejectedSignals.length === 1;
    scenarios.push({
      scenarioId: 'SCN-07',
      title: 'Causal Event Clock Look-Ahead Block',
      defectCovered: 'DEF-002',
      passed: ok,
      expectedInvariant: 'Future bar (t+1) access blocked when evalClock <= close(t)',
      observedResult: `Rejected=${sim.rejectedSignals.length}, causalVerified=${sim.manifest.causalClockVerified}`,
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-08: Variable Spread Widening & Slippage
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-08',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: { ...ZERO_FEE, slippageBps: 10 },
      bars: [makeDayBar(0, 100, 101, 99, 100, 1.0), makeDayBar(1, 100, 103, 99, 102, 2.0)],
      signals: [{ signalId: 'S8', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 10, stopLossPrice: 90, takeProfitPrice: 120 }],
    });
    const t = sim.trades[0];
    const ok = t && t.slippageQuote > 0 && t.netPnlQuote < (102 - 100) * 10;
    scenarios.push({
      scenarioId: 'SCN-08',
      title: 'Wide Spread & Slippage Friction Audit',
      defectCovered: 'DEF-001',
      passed: Boolean(ok),
      expectedInvariant: 'Entry/exit slippage + widened exit spread (2.0) reduce net PnL below mid delta (+20)',
      observedResult: t ? `Net ${t.netPnlQuote}, Slippage ${t.slippageQuote}` : 'NO_TRADE',
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-09: Commission & System A Net-of-Friction Guard
  {
    const microDecisionBlocked = evaluateMicroProfitExit(
      {
        positionId: 'P-MICRO-1',
        symbol: 'EUR/USD',
        strategyId: 'micro_harvest',
        side: 'LONG',
        qty: 10_000,
        entryPrice: 1.08,
        markPrice: 1.0805,
        grossPnl: 5.0,
        estimatedRoundTripCostQuote: 6.2,
        openDurationMs: 45_000,
      },
      { minNetProfitQuote: 4.0, maxLossQuote: 20, maxHoldMs: 600_000, cooldownMs: 60_000 }
    );
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-09',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: { ...ZERO_FEE, commissionPerUnitOrBps: 25, commissionMode: 'BPS_OF_NOTIONAL' },
      bars: [makeDayBar(0, 100, 101, 99, 100, 0), makeDayBar(1, 100, 101, 99, 100.3, 0)],
      signals: [{ signalId: 'S9', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 10, stopLossPrice: 90, takeProfitPrice: 120 }],
    });
    const ok =
      !microDecisionBlocked.shouldExit &&
      microDecisionBlocked.action === 'HOLD' &&
      sim.metrics.totalCommissionsQuote > 0 &&
      sim.metrics.netPnlQuote < 0;
    scenarios.push({
      scenarioId: 'SCN-09',
      title: 'Commission Accounting & Micro-Profit Friction Gate',
      defectCovered: 'DEF-001',
      passed: ok,
      expectedInvariant: 'Positive gross (+5) < friction (6.2) holds; 25bps commissions turn +3 gross into net loss',
      observedResult: `MicroAction=${microDecisionBlocked.action}, Comm=${sim.metrics.totalCommissionsQuote}, Net=${sim.metrics.netPnlQuote}`,
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-10: Wednesday 3x Triple Swap Carry
  {
    // 2026-11-16 (Mon) -> 2026-11-17 (Tue) -> 2026-11-18 (Wed 3x) -> 2026-11-19 (Thu)
    const ltInit = createInitialLongTermState({
      positionId: 'LT-CARRY',
      symbol: 'EUR/USD',
      side: 'LONG',
      entryPrice: 1.08,
      qty: 100,
      config: { initialStopPrice: 1.06, trailDistancePrice: 0.01, lockBreakevenAtGainPrice: 0.015, dailySwapLongQuotePerUnit: -0.05 },
    });
    const rTue = applyDailyRolloverSwapCarry(ltInit, { initialStopPrice: 1.06, trailDistancePrice: 0.01, lockBreakevenAtGainPrice: 0.015, dailySwapLongQuotePerUnit: -0.05 }, '2026-11-17T22:00:00Z');
    const rWed = applyDailyRolloverSwapCarry(rTue.nextState, { initialStopPrice: 1.06, trailDistancePrice: 0.01, lockBreakevenAtGainPrice: 0.015, dailySwapLongQuotePerUnit: -0.05 }, '2026-11-18T22:00:00Z');
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-10',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: { ...ZERO_FEE, dailySwapLongQuotePerUnit: -1.0 },
      bars: [makeDayBar(0, 100, 100, 100, 100, 0), makeDayBar(1, 100, 100, 100, 100, 0), makeDayBar(2, 100, 100, 100, 100, 0)],
      signals: [{ signalId: 'S10', barIndex: 0, strategyId: 'long_term_hold', side: 'LONG', qty: 10, stopLossPrice: 90, takeProfitPrice: 120 }],
    });
    // Day 1 (Tue = 1x = -10) + Day 2 (Wed = 3x = -30) => -40 swap carry
    const ok = rTue.multiplier === 1 && rWed.multiplier === 3 && sim.metrics.totalSwapCarryQuote === -40;
    scenarios.push({
      scenarioId: 'SCN-10',
      title: 'Multi-Day Rollover & Wednesday 3x Triple Swap',
      defectCovered: 'DEF-003',
      passed: ok,
      expectedInvariant: 'Tue=1x (-10), Wed=3x (-30) -> cumulative -40.00 swap carry',
      observedResult: `Tue=${rTue.multiplier}x, Wed=${rWed.multiplier}x, SimSwap=${sim.metrics.totalSwapCarryQuote}`,
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-11: Insufficient Margin Gate
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-11',
      initialCapitalQuote: 1000,
      leverage: 2,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 100, 100, 100, 0)],
      signals: [{ signalId: 'S11-OVERLEV', barIndex: 0, strategyId: 'long_term_hold', side: 'LONG', qty: 50, stopLossPrice: 90, takeProfitPrice: 110 }],
    });
    const ok = sim.trades.length === 0 && sim.rejectedSignals.length === 1 && sim.rejectedSignals[0].reason.includes('INSUFFICIENT_MARGIN');
    scenarios.push({
      scenarioId: 'SCN-11',
      title: 'Insufficient Free Margin Entry Rejection',
      defectCovered: 'DEF-004',
      passed: ok,
      expectedInvariant: '2500 required margin > 1000 free margin rejects order prior to fill',
      observedResult: `Trades=${sim.trades.length}, Rejection=${sim.rejectedSignals[0]?.reason ?? 'NONE'}`,
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-12: Floating Drawdown & MTM Max Drawdown Sequence
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-12',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [
        makeDayBar(0, 100, 100, 100, 100, 0),
        makeDayBar(1, 100, 110, 100, 110, 0), // +1000 floating (eq 11000)
        makeDayBar(2, 110, 110, 85, 85, 0),  // drops to 85 (-1500 floating -> eq 8500 -> DD 2500 / 22.7273%)
        makeDayBar(3, 85, 105, 85, 105, 0),  // recovers to 105 (eq 10500)
      ],
      signals: [{ signalId: 'S12', barIndex: 0, strategyId: 'long_term_hold', side: 'LONG', qty: 100, stopLossPrice: 70, takeProfitPrice: 120 }],
    });
    const ok = sim.metrics.maxDrawdownQuote === 2500 && Math.abs(sim.metrics.maxDrawdownPct - 22.7273) < 0.01;
    scenarios.push({
      scenarioId: 'SCN-12',
      title: 'MTM Floating Peak-to-Trough Max Drawdown',
      defectCovered: 'DEF-004',
      passed: ok,
      expectedInvariant: 'Closed+floating peak 11000 -> trough 8500 records MaxDD 2500 (22.73%) despite final profit',
      observedResult: `MaxDD $${sim.metrics.maxDrawdownQuote} (${sim.metrics.maxDrawdownPct}%)`,
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-13: Missing Candles & Zero-Safe Math Invariants
  {
    const sim = runForensicSimulation({
      datasetManifestId: 'SCN-13',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0), makeDayBar(4, 102, 103, 101, 102, 0)],
      signals: [],
    });
    const ok =
      sim.metrics.totalTrades === 0 &&
      sim.metrics.expectancyQuote === 0 &&
      sim.metrics.profitFactor === 0 &&
      Number.isFinite(sim.metrics.sharpeRatio);
    scenarios.push({
      scenarioId: 'SCN-13',
      title: 'Missing Candle Gap & Zero-Safe Math Invariants',
      defectCovered: 'DEF-004',
      passed: ok,
      expectedInvariant: 'Zero trades produces finite Expectancy=0, PF=0, Sharpe=0 without NaN/div0',
      observedResult: `Trades=${sim.metrics.totalTrades}, PF=${sim.metrics.profitFactor}, Exp=${sim.metrics.expectancyQuote}`,
      manifestSha256: sim.manifest.manifestSha256,
    });
  }

  // SCN-14: Duplicate Signal Idempotency + Reproducible Manifest Hash
  {
    const cfg: ForensicSimulationConfig = {
      datasetManifestId: 'SCN-14',
      initialCapitalQuote: 10_000,
      leverage: 10,
      feeSchedule: ZERO_FEE,
      seed: 1337,
      bars: [makeDayBar(0, 100, 101, 99, 100, 0.2), makeDayBar(1, 100, 106, 99, 105, 0.2)],
      signals: [
        { signalId: 'DUP-01', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 5, stopLossPrice: 90, takeProfitPrice: 120 },
        { signalId: 'DUP-01', barIndex: 0, strategyId: 'micro_harvest', side: 'LONG', qty: 5, stopLossPrice: 90, takeProfitPrice: 120 },
      ],
    };
    const simA = runForensicSimulation(cfg);
    const simB = runForensicSimulation(cfg);
    const ok =
      simA.trades.length === 1 &&
      simA.rejectedSignals.some((r) => r.reason === 'DUPLICATE_SIGNAL_IDEMPOTENT_SKIP') &&
      simA.manifest.manifestSha256 === simB.manifest.manifestSha256;
    scenarios.push({
      scenarioId: 'SCN-14',
      title: 'Duplicate Signal Idempotency & Determinism',
      defectCovered: 'DEF-005',
      passed: ok,
      expectedInvariant: 'Duplicate signalId ignored cleanly; repeated seeded run has identical SHA-256 manifest',
      observedResult: `Trades=${simA.trades.length}, ManifestMatch=${simA.manifest.manifestSha256 === simB.manifest.manifestSha256}`,
      manifestSha256: simA.manifest.manifestSha256,
    });
  }

  // SCN-15: Dual-Lane Isolation (micro_harvest vs long_term_hold same symbol) & Monotonic Ratchet
  {
    const ltCfg = { initialStopPrice: 95, trailDistancePrice: 4, lockBreakevenAtGainPrice: 6 };
    let ltState = createInitialLongTermState({
      positionId: 'LT-BTC',
      symbol: 'BTC/USD',
      side: 'LONG',
      entryPrice: 100,
      qty: 2,
      config: ltCfg,
    });
    const up = updateLongTermPosition('LONG', 100, 112, ltState, ltCfg);
    ltState = up.nextState; // trail stop ratchets to 108, breakeven locked
    const pullback = updateLongTermPosition('LONG', 100, 109, ltState, ltCfg); // stop MUST NOT widen back down!

    const coord = evaluateDualLaneCoordinator({
      accountEquityQuote: 25_000,
      leverage: 5,
      maxMarginUtilizationPct: 80,
      dailyLossLimitQuote: 2500,
      dailyRealizedPnlQuote: 0,
      nowUtcIso,
      entries: [
        {
          snapshot: {
            positionId: 'MICRO-BTC',
            symbol: 'BTC/USD',
            strategyId: 'micro_harvest',
            side: 'LONG',
            qty: 0.5,
            entryPrice: 100,
            markPrice: 109,
            grossPnl: 30,
            estimatedRoundTripCostQuote: 5,
            openDurationMs: 60_000,
          },
          microConfig: { minNetProfitQuote: 15, maxLossQuote: 30, maxHoldMs: 300_000, cooldownMs: 60_000 },
        },
        {
          snapshot: {
            positionId: 'LT-BTC',
            symbol: 'BTC/USD',
            strategyId: 'long_term_hold',
            side: 'LONG',
            qty: 2,
            entryPrice: 100,
            markPrice: 109,
            grossPnl: 18,
            estimatedRoundTripCostQuote: 1,
            openDurationMs: 86_400_000,
          },
          longTermConfig: ltCfg,
          longTermState: pullback.nextState,
        },
      ],
    });

    const microDecision = coord.microDecisions[0];
    const ltDecision = coord.longTermUpdates[0]?.decision;
    const ok =
      microDecision?.action === 'EXIT_PROFIT' &&
      ltDecision?.action === 'HOLD' &&
      pullback.nextState.activeStopPrice === 108 &&
      coord.isolationVerified;

    scenarios.push({
      scenarioId: 'SCN-15',
      title: 'Dual-Lane Same-Symbol Isolation & Monotonic Trail',
      defectCovered: 'DEF-006',
      passed: ok,
      expectedInvariant: 'micro_harvest exits (+25 net) while long_term_hold BTC/USD holds with monotonic stop 108',
      observedResult: `Micro=${microDecision?.action}, LT=${ltDecision?.action} (stop ${pullback.nextState.activeStopPrice})`,
      manifestSha256: sha256Hex(`SCN-15|${microDecision?.action}|${ltDecision?.action}|${pullback.nextState.activeStopPrice}`),
    });
  }

  const passedCount = scenarios.filter((s) => s.passed).length;
  const failedCount = scenarios.length - passedCount;

  const isClosed = (ids: string[]) => ids.every((id) => scenarios.find((s) => s.scenarioId === id)?.passed);

  const defectRegister: ForensicDefectStatus[] = [
    {
      defectId: 'DEF-001',
      title: 'Bid/Ask execution asymmetry, gap-through stop fills, spread & commission realism',
      status: isClosed(['SCN-01', 'SCN-02', 'SCN-05', 'SCN-06', 'SCN-08', 'SCN-09']) ? 'CLOSED' : 'OPEN',
      verificationScenarios: ['SCN-01', 'SCN-02', 'SCN-05', 'SCN-06', 'SCN-08', 'SCN-09'],
    },
    {
      defectId: 'DEF-002',
      title: 'Causal event-clock enforcement blocking future bar (t+k) look-ahead bias',
      status: isClosed(['SCN-07']) ? 'CLOSED' : 'OPEN',
      verificationScenarios: ['SCN-07'],
    },
    {
      defectId: 'DEF-003',
      title: 'Multi-day overnight swap financing & Wednesday 3x triple-swap carry',
      status: isClosed(['SCN-10']) ? 'CLOSED' : 'OPEN',
      verificationScenarios: ['SCN-10'],
    },
    {
      defectId: 'DEF-004',
      title: 'MTM floating drawdown, intrabar MAE/MFE, margin gating & zero-safe math',
      status: isClosed(['SCN-03', 'SCN-04', 'SCN-11', 'SCN-12', 'SCN-13']) ? 'CLOSED' : 'OPEN',
      verificationScenarios: ['SCN-03', 'SCN-04', 'SCN-11', 'SCN-12', 'SCN-13'],
    },
    {
      defectId: 'DEF-005',
      title: 'Duplicate signal idempotency & deterministic SHA-256 experiment manifests',
      status: isClosed(['SCN-14']) ? 'CLOSED' : 'OPEN',
      verificationScenarios: ['SCN-14'],
    },
    {
      defectId: 'DEF-006',
      title: 'System A / System B same-symbol lane isolation & monotonic trailing stop ratchet',
      status: isClosed(['SCN-15']) ? 'CLOSED' : 'OPEN',
      verificationScenarios: ['SCN-15'],
    },
  ];

  return {
    suiteVersion: 'ATLAS_V2.0_FORENSIC_AUDIT',
    executedAtUtc: nowUtcIso,
    totalScenarios: scenarios.length,
    passedCount,
    failedCount,
    allPassed: failedCount === 0,
    scenarios,
    defectRegister,
  };
}
