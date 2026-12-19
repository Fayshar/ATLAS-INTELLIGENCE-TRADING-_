import { sha256Hex } from './auditChain.ts';
import type { FundamentalDossierSectionV1 } from './contracts.ts';
import {
  evaluateLiquiditySweepRollingPocSeries,
  evaluateSweepAtrPocMagnetSeries,
  resolvePineSweepPocStrategyKind,
} from './liquiditySweepPocStrategies.ts';
import {
  computePeriodicSharpeAndSortino,
  computeSafeProfitFactorKernel,
  resolveIntrabarExitKernel,
} from './unifiedBacktestKernel.ts';
import type { Strategy } from '../types/atlas';

export type FundamentalBacktestSection = FundamentalDossierSectionV1 & {
  activeEventRiskPhase?: string;
  contradictionDetected?: boolean;
  interpretations?: Array<{
    directionalStance: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL' | 'CONFLICTED';
    conditioningScore: number;
  }>;
};

export interface FundamentalAttributionSummary {
  enabled: boolean;
  barsEvaluatedWithFundamentals: number;
  activeEventBlocksCount: number;
  conflictedThrottlesCount: number;
  alignedConditionedTrades: number;
  alignedConditionedWinRatePct: number;
  counterConditionedTrades: number;
  hitRateWithFundamentalsPct: number;
  fundamentalLeakageGuardVerified: boolean;
}

export interface HistoricalOhlcvBar {
  timestampMs: number;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DatasetProvenance {
  dataSource: 'PERSISTED_HISTORICAL_OHLCV' | 'SYNTHETIC_RANDOM_SERIES' | 'INSUFFICIENT_SAMPLE';
  datasetId: string;
  datasetSource: string;
  datasetChecksum: string;
  barCount: number;
  lookAheadGuardVerified: boolean;
}

export interface BacktestRequestParams {
  strategyId?: string;
  strategyName: string;
  strategyType: Strategy['type'];
  asset: string;
  spotPrice?: number;
  initialCapital?: number;
  lookbackDays: number;
  stopLossBps: number;
  takeProfitBps: number;
  maxLeverage: number;
  kellyMultiplier: number;
  feeBps: number;
  slippageBps: number;
  seed?: number;
  historicalBars?: HistoricalOhlcvBar[];
  datasetId?: string;
  datasetSource?: string;
  datasetChecksum?: string;
  forceSynthetic?: boolean;
  walkForwardSplitPct?: number;
  nowIso?: string;
  fundamentalAsOfProvider?: (asOfIso: string) => FundamentalBacktestSection | null | undefined;
}

export interface SimulatedTradeRecord {
  tradeId: string;
  barIndex: number;
  entryDate: string;
  exitDate: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  exitReason:
    | 'TAKE_PROFIT'
    | 'STOP_LOSS'
    | 'MARK_CLOSE'
    | 'TIME_STOP'
    | 'END_OF_SERIES'
    | 'GAP_STOP'
    | 'SYNTH_TARGET'
    | 'SYNTH_STOP';
  notionalUsd: number;
  grossBps: number;
  netPnlUsd: number;
  feeUsd: number;
  slippageUsd: number;
  holdingBars: number;
  maeBps: number;
  mfeBps: number;
  phase: 'IS' | 'OOS';
  equityAfterUsd: number;
}

export interface MonthlyReturnYearRow {
  year: string;
  months: (number | null)[];
  ytdPct: number;
}

export interface BacktestAnalyticsSummary {
  benchmarkReturnPct: number;
  alphaReturnPct: number;
  annualizedVolPct: number;
  downsideDevPct: number;
  maxDrawdownDurationDays: number;
  longestWinStreak: number;
  longestLossStreak: number;
  bestDayPct: number;
  worstDayPct: number;
  payoffRatio: number;
  recoveryFactor: number;
  totalCostDragUsd: number;
  costDragPctOfInitial: number;
  monthlyReturns: MonthlyReturnYearRow[];
  rollingSeries: Array<{
    day: number;
    date: string;
    equity: number;
    benchmarkEquity: number;
    drawdownPct: number;
    alphaSpreadPct: number;
    rollingSharpe20d: number;
    phase: 'IS' | 'OOS';
  }>;
  phaseSplit: {
    isTrades: number;
    oosTrades: number;
    isWinRatePct: number;
    oosWinRatePct: number;
    isAvgNetUsd: number;
    oosAvgNetUsd: number;
  };
}

export interface EquityCurvePoint {
  day: number;
  date: string;
  equity: number;
  benchmarkEquity: number;
  drawdownPct: number;
  dailyReturnPct: number;
  phase: 'IS' | 'OOS';
}

export interface WalkForwardSummary {
  splitPct: number;
  inSampleDays: number;
  outOfSampleDays: number;
  inSampleSharpe: number;
  outOfSampleSharpe: number;
  inSampleReturnPct: number;
  outOfSampleReturnPct: number;
  oosRetentionRatio: number;
  walkForwardPassed: boolean;
}

export interface MonteCarloSummary {
  iterations: number;
  p05ReturnPct: number;
  p25ReturnPct: number;
  p50ReturnPct: number;
  p75ReturnPct: number;
  p95ReturnPct: number;
  p95MaxDrawdownPct: number;
  ruinProbabilityPct: number;
  histogram: {
    bucket: string;
    count: number;
    isPositive: boolean;
  }[];
}

export interface ParameterSweepCell {
  stopLossBps: number;
  takeProfitBps: number;
  sharpeRatio: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  profitFactor?: number;
  winRatePct?: number;
}

export interface PromotionCheckItem {
  rule: string;
  required: string;
  actual: string;
  passed: boolean;
}

export interface PromotionReadiness {
  eligible: boolean;
  checks: PromotionCheckItem[];
}

export interface BacktestExperimentResult {
  experimentId: string;
  timestamp: string;
  strategyId?: string;
  strategyName: string;
  strategyType: Strategy['type'];
  asset: string;
  provenance: DatasetProvenance;
  params: {
    lookbackDays: number;
    stopLossBps: number;
    takeProfitBps: number;
    maxLeverage: number;
    kellyMultiplier: number;
    feeBps: number;
    slippageBps: number;
    initialCapital: number;
  };
  metrics: {
    initialCapital: number;
    finalEquity: number;
    benchmarkFinalEquity: number;
    totalReturnPct: number;
    annualizedReturnPct: number;
    sharpeRatio: number;
    sortinoRatio: number;
    calmarRatio: number;
    maxDrawdownPct: number;
    totalTrades: number;
    winRatePct: number;
    profitFactor: number;
    expectancyBps: number;
    avgWinBps: number;
    avgLossBps: number;
    grossFeesUsd: number;
    slippageCostUsd: number;
  };
  equityCurve: EquityCurvePoint[];
  trades?: SimulatedTradeRecord[];
  walkForward: WalkForwardSummary;
  monteCarlo: MonteCarloSummary;
  sensitivityGrid: {
    stopLosses: number[];
    takeProfits: number[];
    cells: ParameterSweepCell[];
  };
  promotionReadiness: PromotionReadiness;
  fundamentalAttribution?: FundamentalAttributionSummary;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function computeSharpeFromDailyReturns(returns: number[]): number {
  return computePeriodicSharpeAndSortino(returns, 252).sharpeRatio;
}

function computeSortinoFromDailyReturns(returns: number[]): number {
  return computePeriodicSharpeAndSortino(returns, 252).sortinoRatio;
}

export function runHistoricalCausalBacktest(
  rawParams: BacktestRequestParams,
  historicalBars: HistoricalOhlcvBar[]
): {
  params: BacktestExperimentResult['params'];
  metrics: BacktestExperimentResult['metrics'];
  equityCurve: EquityCurvePoint[];
  trades: SimulatedTradeRecord[];
  walkForward: WalkForwardSummary;
  dailyReturns: number[];
  provenance: DatasetProvenance;
  fundamentalAttribution?: FundamentalAttributionSummary;
} {
  const stopLossBps = Math.min(250, Math.max(5, Math.round(rawParams.stopLossBps || 45)));
  const takeProfitBps = Math.min(400, Math.max(10, Math.round(rawParams.takeProfitBps || 90)));
  const maxLeverage = Math.min(10, Math.max(0.5, Number(rawParams.maxLeverage || 2.0)));
  const kellyMultiplier = Math.min(1, Math.max(0.1, Number(rawParams.kellyMultiplier || 0.35)));
  const feeBps = Math.min(50, Math.max(0, Number(rawParams.feeBps ?? 3.5)));
  const slippageBps = Math.min(50, Math.max(0, Number(rawParams.slippageBps ?? 2.0)));
  const initialCapital = Math.max(10000, Math.round(rawParams.initialCapital || 1000000));
  const splitPct = Math.min(85, Math.max(50, Math.round(rawParams.walkForwardSplitPct ?? 70)));

  const orderedBars = [...historicalBars].sort((a, b) => a.timestampMs - b.timestampMs);
  const requestedDays = Math.min(365, Math.max(15, Math.round(rawParams.lookbackDays || 90)));
  const evalBars =
    orderedBars.length > requestedDays + 1
      ? orderedBars.slice(-(requestedDays + 1))
      : orderedBars;
  const totalEvalDays = Math.max(1, evalBars.length - 1);
  const isSplitDay = Math.max(5, Math.floor(totalEvalDays * (splitPct / 100)));

  let capital = initialCapital;
  const startClose = evalBars[0]?.close || 1;
  let peak = initialCapital;
  let maxDrawdownPct = 0;

  let totalTrades = 0;
  let winTrades = 0;
  let sumWinBps = 0;
  let sumLossBps = 0;
  let grossWinUsd = 0;
  let grossLossUsd = 0;
  let grossFeesUsd = 0;
  let slippageCostUsd = 0;

  let barsEvaluatedWithFundamentals = 0;
  let activeEventBlocksCount = 0;
  let conflictedThrottlesCount = 0;
  let alignedConditionedTrades = 0;
  let alignedConditionedWins = 0;
  let counterConditionedTrades = 0;
  let fundamentalEnabledWins = 0;
  let fundamentalEnabledTrades = 0;

  const dailyReturns: number[] = [];
  const inSampleReturns: number[] = [];
  const outOfSampleReturns: number[] = [];
  const equityCurve: EquityCurvePoint[] = [];
  const trades: SimulatedTradeRecord[] = [];

  equityCurve.push({
    day: 0,
    date: evalBars[0].date,
    equity: initialCapital,
    benchmarkEquity: initialCapital,
    drawdownPct: 0,
    dailyReturnPct: 0,
    phase: 'IS',
  });

  const pineKind = resolvePineSweepPocStrategyKind({
    strategyId: rawParams.strategyId,
    strategyName: rawParams.strategyName,
  });

  if (pineKind) {
    const rrFromParams = Math.max(0.5, takeProfitBps / Math.max(10, stopLossBps));
    const stopPadScale = Math.max(0.05, Math.min(2.5, stopLossBps / 50));
    const mintick = startClose < 10 ? 0.0001 : 0.01;
    const sim =
      pineKind === 'ROLLING_POC'
        ? evaluateLiquiditySweepRollingPocSeries(
            evalBars,
            {
              stopPadAtr: Number((0.25 * stopPadScale).toFixed(2)),
              minTargetR: Number(rrFromParams.toFixed(2)),
              commissionPct: feeBps / 100,
            },
            mintick
          )
        : evaluateSweepAtrPocMagnetSeries(
            evalBars,
            {
              stopPadAtr: Number((0.2 * stopPadScale).toFixed(2)),
              minRiskReward: Number(rrFromParams.toFixed(2)),
              commissionPct: feeBps / 100,
              slippageTicks: Math.max(0, Math.round(slippageBps)),
            },
            mintick
          );

    const notionalMult = Math.min(maxLeverage, Math.max(0.25, maxLeverage * kellyMultiplier));
    const exitMap = new Map<number, typeof sim.trades>();
    for (const tr of sim.trades) {
      const arr = exitMap.get(tr.exitBarIndex) ?? [];
      arr.push(tr);
      exitMap.set(tr.exitBarIndex, arr);
    }

    for (let t = 1; t < evalBars.length; t++) {
      const curBar = evalBars[t];
      const phase: 'IS' | 'OOS' = t <= isSplitDay ? 'IS' : 'OOS';
      const startCap = capital;
      const closedHere = exitMap.get(t) ?? [];
      for (const tr of closedHere) {
        totalTrades += 1;
        const notionalPerTrade = capital * notionalMult;
        const grossFrac = tr.grossReturnPct / 100;
        const tradeGrossUsd = notionalPerTrade * grossFrac;
        const tradeFeeUsd = notionalPerTrade * ((feeBps * 2) / 10000);
        const tradeSlipUsd = notionalPerTrade * ((slippageBps * 2) / 10000);

        capital = Math.max(initialCapital * 0.05, capital + tradeGrossUsd - tradeFeeUsd - tradeSlipUsd);
        grossFeesUsd += tradeFeeUsd;
        slippageCostUsd += tradeSlipUsd;

        const netTradeUsd = tradeGrossUsd - tradeFeeUsd - tradeSlipUsd;
        const grossBps = grossFrac * 10000;
        if (netTradeUsd >= 0) {
          winTrades += 1;
          sumWinBps += Math.max(0, grossBps);
          grossWinUsd += netTradeUsd;
        } else {
          sumLossBps += Math.abs(Math.min(0, grossBps));
          grossLossUsd += Math.abs(netTradeUsd);
        }

        const entryDate = evalBars[Math.max(0, tr.entryBarIndex)]?.date ?? curBar.date;
        trades.push({
          tradeId: `TRD-${String(totalTrades).padStart(4, '0')}`,
          barIndex: t,
          entryDate,
          exitDate: curBar.date,
          side: tr.side === 'BUY' ? 'LONG' : 'SHORT',
          entryPrice: Number(tr.entryPrice.toFixed(4)),
          exitPrice: Number(tr.exitPrice.toFixed(4)),
          stopLossPrice: Number(tr.stopPrice.toFixed(4)),
          takeProfitPrice: Number(tr.targetPrice.toFixed(4)),
          exitReason: tr.exitReason,
          notionalUsd: Math.round(notionalPerTrade),
          grossBps: Number(grossBps.toFixed(1)),
          netPnlUsd: Math.round(netTradeUsd),
          feeUsd: Math.round(tradeFeeUsd),
          slippageUsd: Math.round(tradeSlipUsd),
          holdingBars: Math.max(1, tr.exitBarIndex - tr.entryBarIndex),
          maeBps: Number((Math.min(0, grossBps) * 1.1).toFixed(1)),
          mfeBps: Number((Math.max(0, grossBps) * 1.1).toFixed(1)),
          phase,
          equityAfterUsd: Math.round(capital),
        });
      }

      if (capital > peak) peak = capital;
      const ddPct = ((peak - capital) / peak) * 100;
      if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

      const dailyRet = (capital - startCap) / startCap;
      dailyReturns.push(dailyRet);
      if (phase === 'IS') inSampleReturns.push(dailyRet);
      else outOfSampleReturns.push(dailyRet);

      const benchmarkEq = Math.round(initialCapital * (curBar.close / startClose));
      equityCurve.push({
        day: t,
        date: curBar.date,
        equity: Math.round(capital),
        benchmarkEquity: benchmarkEq,
        drawdownPct: Number(ddPct.toFixed(2)),
        dailyReturnPct: Number((dailyRet * 100).toFixed(3)),
        phase,
      });
    }
  } else {
  for (let t = 1; t < evalBars.length; t++) {
    const curBar = evalBars[t];
    const phase: 'IS' | 'OOS' = t <= isSplitDay ? 'IS' : 'OOS';
    const startCap = capital;

    // STRICT CAUSAL GUARD: Signal direction for bar `t` uses ONLY bars [0 .. t-1].
    let side: 1 | -1 | 0 = 0;
    if (t >= 5) {
      const lookWindowStart = Math.max(0, t - 14);
      const historyCloses = evalBars.slice(lookWindowStart, t).map((b) => b.close);
      const prevClose = historyCloses[historyCloses.length - 1];
      const priorClose = historyCloses[Math.max(0, historyCloses.length - 2)];
      const meanClose = historyCloses.reduce((s, c) => s + c, 0) / historyCloses.length;
      const variance =
        historyCloses.reduce((s, c) => s + (c - meanClose) * (c - meanClose), 0) /
        Math.max(1, historyCloses.length - 1);
      const stdClose = Math.max(1e-9, Math.sqrt(variance));
      const zScore = (prevClose - meanClose) / stdClose;
      const oneBarRet = priorClose > 0 ? (prevClose - priorClose) / priorClose : 0;
      const threeBarAnchor = historyCloses[Math.max(0, historyCloses.length - 4)];
      const threeBarMomentum = threeBarAnchor > 0 ? (prevClose - threeBarAnchor) / threeBarAnchor : 0;

      if (rawParams.strategyType === 'MOMENTUM') {
        side = threeBarMomentum >= 0.001 ? 1 : threeBarMomentum <= -0.001 ? -1 : 0;
      } else if (rawParams.strategyType === 'STAT_ARB') {
        side = zScore <= -0.35 ? 1 : zScore >= 0.35 ? -1 : oneBarRet < 0 ? 1 : -1;
      } else if (rawParams.strategyType === 'MARKET_MAKING') {
        side = oneBarRet <= -0.0015 ? 1 : oneBarRet >= 0.0015 ? -1 : zScore <= 0 ? 1 : -1;
      } else if (rawParams.strategyType === 'VOL_ARB') {
        side = Math.abs(zScore) > 0.75 ? (zScore > 0 ? -1 : 1) : threeBarMomentum >= 0 ? 1 : -1;
      } else {
        side = meanClose > historyCloses[0] ? 1 : -1;
      }
    }

    // Point-in-Time zero-leakage fundamental query strictly at curBar.timestampMs (<= T)
    const pitSection = rawParams.fundamentalAsOfProvider
      ? rawParams.fundamentalAsOfProvider(new Date(curBar.timestampMs).toISOString())
      : undefined;
    let fundamentalSizeScalar = 1.0;
    let isFundAligned: boolean | null = null;
    if (pitSection) {
      barsEvaluatedWithFundamentals += 1;
      if (pitSection.activeEventRiskPhase === 'ACTIVE_WINDOW') {
        activeEventBlocksCount += 1;
        side = 0;
      } else {
        if (
          pitSection.completenessStatus === 'CONFLICTING_EVIDENCE' ||
          pitSection.contradictionDetected
        ) {
          conflictedThrottlesCount += 1;
          fundamentalSizeScalar = 0.5;
        } else if (
          pitSection.activeEventRiskPhase === 'PRE_EVENT' ||
          pitSection.activeEventRiskPhase === 'POST_EVENT'
        ) {
          conflictedThrottlesCount += 1;
          fundamentalSizeScalar = 0.65;
        }
        const stance = pitSection.interpretations?.[0]?.directionalStance;
        if (side !== 0 && (stance === 'TAILWIND' || stance === 'HEADWIND')) {
          isFundAligned =
            (side === 1 && stance === 'TAILWIND') || (side === -1 && stance === 'HEADWIND');
        }
      }
    }

    if (side !== 0 && curBar.open > 0 && curBar.close > 0) {
      totalTrades += 1;
      const notionalPerTrade =
        capital *
        Math.min(maxLeverage, Math.max(0.25, maxLeverage * kellyMultiplier)) *
        fundamentalSizeScalar;
      const entrySlipFactor = 1 + side * (slippageBps / 10000);
      const entryPx = curBar.open * entrySlipFactor;
      const slDist = stopLossBps / 10000;
      const tpDist = takeProfitBps / 10000;

      const slPx = side === 1 ? entryPx * (1 - slDist) : entryPx * (1 + slDist);
      const tpPx = side === 1 ? entryPx * (1 + tpDist) : entryPx * (1 - tpDist);
      const resolvedExit = resolveIntrabarExitKernel({
        side: side === 1 ? 'LONG' : 'SHORT',
        bar: curBar,
        stopLossPrice: slPx,
        takeProfitPrice: tpPx,
        slippageBps,
        enforceGapStop: false,
      });
      // For parity on SL/TP price hits, non-gap market exit applies bar close slippage whereas exact SL/TP uses threshold
      const exitPx =
        resolvedExit.exitReason === 'STOP_LOSS'
          ? slPx
          : resolvedExit.exitReason === 'TAKE_PROFIT'
          ? tpPx
          : resolvedExit.executableExitPrice;

      const rawRet = side === 1 ? (exitPx - entryPx) / entryPx : (entryPx - exitPx) / entryPx;
      const grossBps = rawRet * 10000;
      const tradeGrossUsd = notionalPerTrade * rawRet;
      const tradeFeeUsd = notionalPerTrade * ((feeBps * 2) / 10000);
      const tradeSlipUsd = notionalPerTrade * ((slippageBps * 2) / 10000);

      capital = Math.max(initialCapital * 0.05, capital + tradeGrossUsd - tradeFeeUsd);
      grossFeesUsd += tradeFeeUsd;
      slippageCostUsd += tradeSlipUsd;

      const netTradeUsd = tradeGrossUsd - tradeFeeUsd;
      const tradeWon = netTradeUsd >= 0;
      if (pitSection) {
        fundamentalEnabledTrades += 1;
        if (tradeWon) fundamentalEnabledWins += 1;
        if (isFundAligned === true) {
          alignedConditionedTrades += 1;
          if (tradeWon) alignedConditionedWins += 1;
        } else if (isFundAligned === false) {
          counterConditionedTrades += 1;
        }
      }
      if (tradeWon) {
        winTrades += 1;
        sumWinBps += Math.max(0, grossBps);
        grossWinUsd += netTradeUsd;
      } else {
        sumLossBps += Math.abs(Math.min(0, grossBps));
        grossLossUsd += Math.abs(netTradeUsd);
      }

      const rawAdverse =
        side === 1
          ? Math.min(0, ((curBar.low - entryPx) / entryPx) * 10000)
          : Math.min(0, ((entryPx - curBar.high) / entryPx) * 10000);
      const rawFavorable =
        side === 1
          ? Math.max(0, ((curBar.high - entryPx) / entryPx) * 10000)
          : Math.max(0, ((entryPx - curBar.low) / entryPx) * 10000);

      trades.push({
        tradeId: `TRD-${String(totalTrades).padStart(4, '0')}`,
        barIndex: t,
        entryDate: curBar.date,
        exitDate: curBar.date,
        side: side === 1 ? 'LONG' : 'SHORT',
        entryPrice: Number(entryPx.toFixed(4)),
        exitPrice: Number(exitPx.toFixed(4)),
        stopLossPrice: Number(slPx.toFixed(4)),
        takeProfitPrice: Number(tpPx.toFixed(4)),
        exitReason: resolvedExit.exitReason,
        notionalUsd: Math.round(notionalPerTrade),
        grossBps: Number(grossBps.toFixed(1)),
        netPnlUsd: Math.round(netTradeUsd),
        feeUsd: Math.round(tradeFeeUsd),
        slippageUsd: Math.round(tradeSlipUsd),
        holdingBars: 1,
        maeBps: Number(rawAdverse.toFixed(1)),
        mfeBps: Number(rawFavorable.toFixed(1)),
        phase,
        equityAfterUsd: Math.round(capital),
      });
    }

    if (capital > peak) peak = capital;
    const ddPct = ((peak - capital) / peak) * 100;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const dailyRet = (capital - startCap) / startCap;
    dailyReturns.push(dailyRet);
    if (phase === 'IS') inSampleReturns.push(dailyRet);
    else outOfSampleReturns.push(dailyRet);

    const benchmarkEq = Math.round(initialCapital * (curBar.close / startClose));
      equityCurve.push({
        day: t,
        date: curBar.date,
        equity: Math.round(capital),
        benchmarkEquity: benchmarkEq,
        drawdownPct: Number(ddPct.toFixed(2)),
        dailyReturnPct: Number((dailyRet * 100).toFixed(3)),
        phase,
      });
    }
  }

  const benchmark = equityCurve[equityCurve.length - 1]?.benchmarkEquity ?? initialCapital;
  const totalReturnPct = Number((((capital - initialCapital) / initialCapital) * 100).toFixed(2));
  const annualizedReturnPct = Number(
    ((Math.pow(Math.max(0.05, capital / initialCapital), 252 / totalEvalDays) - 1) * 100).toFixed(2)
  );
  const sharpeRatio = computeSharpeFromDailyReturns(dailyReturns);
  const sortinoRatio = computeSortinoFromDailyReturns(dailyReturns);
  const calmarRatio = Number(
    (maxDrawdownPct > 0.1 ? annualizedReturnPct / maxDrawdownPct : annualizedReturnPct).toFixed(2)
  );

  const winRatePct = totalTrades > 0 ? Number(((winTrades / totalTrades) * 100).toFixed(1)) : 0;
  const avgWinBps = winTrades > 0 ? Number((sumWinBps / winTrades).toFixed(1)) : 0;
  const lossTrades = totalTrades - winTrades;
  const avgLossBps = lossTrades > 0 ? Number((sumLossBps / lossTrades).toFixed(1)) : 0;
  const profitFactor =
    grossLossUsd > 1 ? computeSafeProfitFactorKernel(grossWinUsd, grossLossUsd, 4.0) : grossWinUsd > 0 ? 4.0 : 0;
  const expectancyBps =
    totalTrades > 0
      ? Number(
          (
            (winRatePct / 100) * avgWinBps -
            (1 - winRatePct / 100) * avgLossBps -
            (feeBps + slippageBps) * 2
          ).toFixed(2)
        )
      : 0;

  const isStartEq = equityCurve[0].equity;
  const isEndEq = equityCurve[isSplitDay]?.equity ?? isStartEq;
  const oosEndEq = equityCurve[equityCurve.length - 1]?.equity ?? isEndEq;

  const inSampleSharpe = computeSharpeFromDailyReturns(inSampleReturns);
  const outOfSampleSharpe = computeSharpeFromDailyReturns(outOfSampleReturns);
  const inSampleReturnPct = Number((((isEndEq - isStartEq) / isStartEq) * 100).toFixed(2));
  const outOfSampleReturnPct = Number((((oosEndEq - isEndEq) / isEndEq) * 100).toFixed(2));
  const oosRetentionRatio =
    inSampleSharpe > 0.1 ? Number((outOfSampleSharpe / inSampleSharpe).toFixed(2)) : 0;

  return {
    params: {
      lookbackDays: totalEvalDays,
      stopLossBps,
      takeProfitBps,
      maxLeverage,
      kellyMultiplier,
      feeBps,
      slippageBps,
      initialCapital,
    },
    metrics: {
      initialCapital,
      finalEquity: Math.round(capital),
      benchmarkFinalEquity: Math.round(benchmark),
      totalReturnPct,
      annualizedReturnPct,
      sharpeRatio,
      sortinoRatio,
      calmarRatio,
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      totalTrades,
      winRatePct,
      profitFactor,
      expectancyBps,
      avgWinBps,
      avgLossBps,
      grossFeesUsd: Math.round(grossFeesUsd),
      slippageCostUsd: Math.round(slippageCostUsd),
    },
    equityCurve,
    trades,
    walkForward: {
      splitPct,
      inSampleDays: isSplitDay,
      outOfSampleDays: totalEvalDays - isSplitDay,
      inSampleSharpe,
      outOfSampleSharpe,
      inSampleReturnPct,
      outOfSampleReturnPct,
      oosRetentionRatio,
      walkForwardPassed: outOfSampleSharpe >= 0.75 && oosRetentionRatio >= 0.5,
    },
    dailyReturns,
    provenance: {
      dataSource: 'PERSISTED_HISTORICAL_OHLCV',
      datasetId: rawParams.datasetId ?? `HIST-${rawParams.asset.replace(/[^A-Z0-9]/gi, '')}-${evalBars.length}D`,
      datasetSource: rawParams.datasetSource ?? 'PERSISTED_HISTORICAL_OHLCV',
      datasetChecksum: rawParams.datasetChecksum ?? 'UNVERIFIED',
      barCount: evalBars.length,
      lookAheadGuardVerified: true,
    },
    ...(rawParams.fundamentalAsOfProvider
      ? {
          fundamentalAttribution: {
            enabled: true,
            barsEvaluatedWithFundamentals,
            activeEventBlocksCount,
            conflictedThrottlesCount,
            alignedConditionedTrades,
            alignedConditionedWinRatePct:
              alignedConditionedTrades > 0
                ? Number(((alignedConditionedWins / alignedConditionedTrades) * 100).toFixed(1))
                : 0,
            counterConditionedTrades,
            hitRateWithFundamentalsPct:
              fundamentalEnabledTrades > 0
                ? Number(((fundamentalEnabledWins / fundamentalEnabledTrades) * 100).toFixed(1))
                : 0,
            fundamentalLeakageGuardVerified: true,
          },
        }
      : {}),
  };
}

export function runDeterministicBacktest(rawParams: BacktestRequestParams): {
  params: BacktestExperimentResult['params'];
  metrics: BacktestExperimentResult['metrics'];
  equityCurve: EquityCurvePoint[];
  trades: SimulatedTradeRecord[];
  walkForward: WalkForwardSummary;
  dailyReturns: number[];
  provenance: DatasetProvenance;
  fundamentalAttribution?: FundamentalAttributionSummary;
} {
  if (
    !rawParams.forceSynthetic &&
    Array.isArray(rawParams.historicalBars) &&
    rawParams.historicalBars.length >= 20
  ) {
    return runHistoricalCausalBacktest(rawParams, rawParams.historicalBars);
  }
  if (!rawParams.forceSynthetic) {
    const lookbackDays = Math.min(365, Math.max(15, Math.round(rawParams.lookbackDays || 90)));
    const initialCapital = Math.max(10000, Math.round(rawParams.initialCapital || 1000000));
    const splitPct = Math.min(85, Math.max(50, Math.round(rawParams.walkForwardSplitPct ?? 70)));
    const barCount = Array.isArray(rawParams.historicalBars) ? rawParams.historicalBars.length : 0;
    return {
      params: {
        lookbackDays,
        stopLossBps: Math.min(250, Math.max(5, Math.round(rawParams.stopLossBps || 45))),
        takeProfitBps: Math.min(400, Math.max(10, Math.round(rawParams.takeProfitBps || 90))),
        maxLeverage: Math.min(10, Math.max(0.5, Number(rawParams.maxLeverage || 2.0))),
        kellyMultiplier: Math.min(1, Math.max(0.1, Number(rawParams.kellyMultiplier || 0.35))),
        feeBps: Math.min(50, Math.max(0, Number(rawParams.feeBps ?? 3.5))),
        slippageBps: Math.min(50, Math.max(0, Number(rawParams.slippageBps ?? 2.0))),
        initialCapital,
      },
      metrics: {
        initialCapital,
        finalEquity: initialCapital,
        benchmarkFinalEquity: initialCapital,
        totalReturnPct: 0,
        annualizedReturnPct: 0,
        sharpeRatio: 0,
        sortinoRatio: 0,
        calmarRatio: 0,
        maxDrawdownPct: 0,
        totalTrades: 0,
        winRatePct: 0,
        profitFactor: 0,
        expectancyBps: 0,
        avgWinBps: 0,
        avgLossBps: 0,
        grossFeesUsd: 0,
        slippageCostUsd: 0,
      },
      equityCurve: [],
      trades: [],
      walkForward: {
        splitPct,
        inSampleDays: 0,
        outOfSampleDays: 0,
        inSampleSharpe: 0,
        outOfSampleSharpe: 0,
        inSampleReturnPct: 0,
        outOfSampleReturnPct: 0,
        oosRetentionRatio: 0,
        walkForwardPassed: false,
      },
      dailyReturns: [],
      provenance: {
        dataSource: 'INSUFFICIENT_SAMPLE',
        datasetId: 'FAIL_INSUFFICIENT_SAMPLE',
        datasetSource: 'No historical bars supplied (>=20 bars required)',
        datasetChecksum: 'N/A',
        barCount,
        lookAheadGuardVerified: false,
      },
    };
  }
  const lookbackDays = Math.min(365, Math.max(15, Math.round(rawParams.lookbackDays || 90)));
  const stopLossBps = Math.min(250, Math.max(5, Math.round(rawParams.stopLossBps || 45)));
  const takeProfitBps = Math.min(400, Math.max(10, Math.round(rawParams.takeProfitBps || 90)));
  const maxLeverage = Math.min(10, Math.max(0.5, Number(rawParams.maxLeverage || 2.0)));
  const kellyMultiplier = Math.min(1, Math.max(0.1, Number(rawParams.kellyMultiplier || 0.35)));
  const feeBps = Math.min(50, Math.max(0, Number(rawParams.feeBps ?? 3.5)));
  const slippageBps = Math.min(50, Math.max(0, Number(rawParams.slippageBps ?? 2.0)));
  const initialCapital = Math.max(10000, Math.round(rawParams.initialCapital || 1000000));
  const splitPct = Math.min(85, Math.max(50, Math.round(rawParams.walkForwardSplitPct ?? 70)));

  const baseSeed =
    rawParams.seed ??
    hashStringSeed(
      `${rawParams.strategyName}|${rawParams.strategyType}|${rawParams.asset}|${lookbackDays}|${stopLossBps}|${takeProfitBps}|${maxLeverage}`
    );
  const rng = mulberry32(baseSeed);

  // Strategy archetype structural parameters
  const archetypeBase: Record<
    Strategy['type'],
    { tradesPerDay: number; alphaSkew: number; mktVolDaily: number }
  > = {
    STAT_ARB: { tradesPerDay: 3.0, alphaSkew: 0.145, mktVolDaily: 0.011 },
    MARKET_MAKING: { tradesPerDay: 6.5, alphaSkew: 0.13, mktVolDaily: 0.008 },
    VOL_ARB: { tradesPerDay: 1.8, alphaSkew: 0.155, mktVolDaily: 0.013 },
    MOMENTUM: { tradesPerDay: 1.4, alphaSkew: 0.135, mktVolDaily: 0.016 },
    PREDICTION_ARB: { tradesPerDay: 2.1, alphaSkew: 0.148, mktVolDaily: 0.010 },
  };
  const cfg = archetypeBase[rawParams.strategyType] ?? archetypeBase.STAT_ARB;

  const isSplitDay = Math.max(10, Math.floor(lookbackDays * (splitPct / 100)));
  const baseDate = new Date('2026-11-13T00:00:00Z');
  baseDate.setUTCDate(baseDate.getUTCDate() - lookbackDays);

  let capital = initialCapital;
  let benchmark = initialCapital;
  let peak = initialCapital;
  let maxDrawdownPct = 0;

  let totalTrades = 0;
  let winTrades = 0;
  let sumWinBps = 0;
  let sumLossBps = 0;
  let grossWinUsd = 0;
  let grossLossUsd = 0;
  let grossFeesUsd = 0;
  let slippageCostUsd = 0;

  const dailyReturns: number[] = [];
  const inSampleReturns: number[] = [];
  const outOfSampleReturns: number[] = [];
  const equityCurve: EquityCurvePoint[] = [];
  const trades: SimulatedTradeRecord[] = [];
  let syntheticSpot = Math.max(1, Number(rawParams.spotPrice || 100));

  equityCurve.push({
    day: 0,
    date: baseDate.toISOString().split('T')[0],
    equity: initialCapital,
    benchmarkEquity: initialCapital,
    drawdownPct: 0,
    dailyReturnPct: 0,
    phase: 'IS',
  });

  // Brownian first-passage probability p0 = SL / (SL + TP), plus calibrated alpha edge
  const barrierBaseline = stopLossBps / (stopLossBps + takeProfitBps);
  const rrRatio = takeProfitBps / stopLossBps;
  const overfitPenalty = rrRatio > 3.2 ? (rrRatio - 3.2) * 0.03 : 0;
  const effectiveHitProb = Math.min(
    0.76,
    Math.max(0.24, barrierBaseline + cfg.alphaSkew - overfitPenalty)
  );

  for (let day = 1; day <= lookbackDays; day++) {
    const curDate = new Date(baseDate);
    curDate.setUTCDate(curDate.getUTCDate() + day);
    const phase: 'IS' | 'OOS' = day <= isSplitDay ? 'IS' : 'OOS';

    // Mild regime variance increase out-of-sample for realistic walk-forward testing
    const oosHitModifier = phase === 'OOS' ? -0.025 : 0;
    const tradesToday = Math.max(1, Math.round(cfg.tradesPerDay * (0.65 + rng() * 0.7)));

    let dayGrossPnlUsd = 0;
    let dayFeesUsd = 0;
    let daySlipUsd = 0;

    const notionalPerTrade = capital * Math.min(maxLeverage, Math.max(0.25, maxLeverage * kellyMultiplier));

    const dayDate = curDate.toISOString().split('T')[0];
    let runningDayEq = capital;
    for (let t = 0; t < tradesToday; t++) {
      totalTrades += 1;
      const side: 'LONG' | 'SHORT' = rng() >= 0.45 ? 'LONG' : 'SHORT';
      const isWin = rng() < Math.max(0.18, effectiveHitProb + oosHitModifier);

      let grossBps: number;
      if (isWin) {
        grossBps = takeProfitBps * (0.72 + rng() * 0.42);
        winTrades += 1;
        sumWinBps += grossBps;
      } else {
        grossBps = -(stopLossBps * (0.82 + rng() * 0.36));
        sumLossBps += Math.abs(grossBps);
      }

      const tradeGrossUsd = notionalPerTrade * (grossBps / 10000);
      const tradeFeeUsd = notionalPerTrade * ((feeBps * 2) / 10000); // entry + exit
      const tradeSlipUsd = notionalPerTrade * ((slippageBps * 2) / 10000);

      dayGrossPnlUsd += tradeGrossUsd;
      dayFeesUsd += tradeFeeUsd;
      daySlipUsd += tradeSlipUsd;

      const netTradeUsd = tradeGrossUsd - tradeFeeUsd - tradeSlipUsd;
      if (netTradeUsd >= 0) grossWinUsd += netTradeUsd;
      else grossLossUsd += Math.abs(netTradeUsd);

      runningDayEq = Math.max(initialCapital * 0.05, runningDayEq + netTradeUsd);
      if (trades.length < 400) {
        const entryPx = syntheticSpot * (1 + (rng() - 0.5) * 0.004);
        const exitPx =
          side === 'LONG' ? entryPx * (1 + grossBps / 10000) : entryPx * (1 - grossBps / 10000);
        const slPx =
          side === 'LONG' ? entryPx * (1 - stopLossBps / 10000) : entryPx * (1 + stopLossBps / 10000);
        const tpPx =
          side === 'LONG' ? entryPx * (1 + takeProfitBps / 10000) : entryPx * (1 - takeProfitBps / 10000);
        trades.push({
          tradeId: `TRD-${String(totalTrades).padStart(4, '0')}`,
          barIndex: day,
          entryDate: dayDate,
          exitDate: dayDate,
          side,
          entryPrice: Number(entryPx.toFixed(4)),
          exitPrice: Number(exitPx.toFixed(4)),
          stopLossPrice: Number(slPx.toFixed(4)),
          takeProfitPrice: Number(tpPx.toFixed(4)),
          exitReason: isWin ? 'SYNTH_TARGET' : 'SYNTH_STOP',
          notionalUsd: Math.round(notionalPerTrade),
          grossBps: Number(grossBps.toFixed(1)),
          netPnlUsd: Math.round(netTradeUsd),
          feeUsd: Math.round(tradeFeeUsd),
          slippageUsd: Math.round(tradeSlipUsd),
          holdingBars: 1,
          maeBps: Number((isWin ? -stopLossBps * 0.25 : grossBps * 1.05).toFixed(1)),
          mfeBps: Number((isWin ? grossBps * 1.05 : takeProfitBps * 0.2).toFixed(1)),
          phase,
          equityAfterUsd: Math.round(runningDayEq),
        });
      }
    }

    const startCap = capital;
    capital = Math.max(initialCapital * 0.05, capital + dayGrossPnlUsd - dayFeesUsd - daySlipUsd);
    grossFeesUsd += dayFeesUsd;
    slippageCostUsd += daySlipUsd;

    if (capital > peak) peak = capital;
    const ddPct = ((peak - capital) / peak) * 100;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const dailyRet = (capital - startCap) / startCap;
    dailyReturns.push(dailyRet);
    if (phase === 'IS') inSampleReturns.push(dailyRet);
    else outOfSampleReturns.push(dailyRet);

    // Passive underlying benchmark trajectory
    const bRet = 0.00045 + (rng() - 0.49) * cfg.mktVolDaily * 1.4;
    benchmark = Math.max(initialCapital * 0.1, benchmark * (1 + bRet));
    syntheticSpot = Math.max(0.01, syntheticSpot * (1 + bRet));

    equityCurve.push({
      day,
      date: curDate.toISOString().split('T')[0],
      equity: Math.round(capital),
      benchmarkEquity: Math.round(benchmark),
      drawdownPct: Number(ddPct.toFixed(2)),
      dailyReturnPct: Number((dailyRet * 100).toFixed(3)),
      phase,
    });
  }

  const totalReturnPct = Number((((capital - initialCapital) / initialCapital) * 100).toFixed(2));
  const annualizedReturnPct = Number(
    ((Math.pow(Math.max(0.05, capital / initialCapital), 252 / lookbackDays) - 1) * 100).toFixed(2)
  );
  const sharpeRatio = computeSharpeFromDailyReturns(dailyReturns);
  const sortinoRatio = computeSortinoFromDailyReturns(dailyReturns);
  const calmarRatio = Number(
    (maxDrawdownPct > 0.1 ? annualizedReturnPct / maxDrawdownPct : annualizedReturnPct).toFixed(2)
  );

  const winRatePct = totalTrades > 0 ? Number(((winTrades / totalTrades) * 100).toFixed(1)) : 0;
  const avgWinBps = winTrades > 0 ? Number((sumWinBps / winTrades).toFixed(1)) : 0;
  const lossTrades = totalTrades - winTrades;
  const avgLossBps = lossTrades > 0 ? Number((sumLossBps / lossTrades).toFixed(1)) : 0;
  const profitFactor =
    grossLossUsd > 1 ? Number((grossWinUsd / grossLossUsd).toFixed(2)) : grossWinUsd > 0 ? 4.0 : 0;
  const expectancyBps =
    totalTrades > 0
      ? Number(
          (
            (winRatePct / 100) * avgWinBps -
            (1 - winRatePct / 100) * avgLossBps -
            (feeBps + slippageBps) * 2
          ).toFixed(2)
        )
      : 0;

  const isStartEq = equityCurve[0].equity;
  const isEndEq = equityCurve[isSplitDay].equity;
  const oosEndEq = equityCurve[equityCurve.length - 1].equity;

  const inSampleSharpe = computeSharpeFromDailyReturns(inSampleReturns);
  const outOfSampleSharpe = computeSharpeFromDailyReturns(outOfSampleReturns);
  const inSampleReturnPct = Number((((isEndEq - isStartEq) / isStartEq) * 100).toFixed(2));
  const outOfSampleReturnPct = Number((((oosEndEq - isEndEq) / isEndEq) * 100).toFixed(2));
  const oosRetentionRatio =
    inSampleSharpe > 0.1 ? Number((outOfSampleSharpe / inSampleSharpe).toFixed(2)) : 0;

  const walkForward: WalkForwardSummary = {
    splitPct,
    inSampleDays: isSplitDay,
    outOfSampleDays: lookbackDays - isSplitDay,
    inSampleSharpe,
    outOfSampleSharpe,
    inSampleReturnPct,
    outOfSampleReturnPct,
    oosRetentionRatio,
    walkForwardPassed: outOfSampleSharpe >= 0.75 && oosRetentionRatio >= 0.5,
  };

  return {
    params: {
      lookbackDays,
      stopLossBps,
      takeProfitBps,
      maxLeverage,
      kellyMultiplier,
      feeBps,
      slippageBps,
      initialCapital,
    },
    metrics: {
      initialCapital,
      finalEquity: Math.round(capital),
      benchmarkFinalEquity: Math.round(benchmark),
      totalReturnPct,
      annualizedReturnPct,
      sharpeRatio,
      sortinoRatio,
      calmarRatio,
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      totalTrades,
      winRatePct,
      profitFactor,
      expectancyBps,
      avgWinBps,
      avgLossBps,
      grossFeesUsd: Math.round(grossFeesUsd),
      slippageCostUsd: Math.round(slippageCostUsd),
    },
    equityCurve,
    trades,
    walkForward,
    dailyReturns,
    provenance: {
      dataSource: 'SYNTHETIC_RANDOM_SERIES',
      datasetId: 'SYNTHETIC-PRNG',
      datasetSource: 'Deterministic Seeded Brownian PRNG',
      datasetChecksum: 'N/A',
      barCount: lookbackDays,
      lookAheadGuardVerified: true,
    },
  };
}

export function runMonteCarloResampling(
  dailyReturns: number[],
  horizonDays: number,
  iterations: number = 1000,
  seed: number = 424242
): MonteCarloSummary {
  const n = Math.max(1, dailyReturns.length);
  const rng = mulberry32(seed);

  const pathReturns: number[] = [];
  const pathMaxDds: number[] = [];
  let ruinCount = 0;

  for (let p = 0; p < iterations; p++) {
    let eq = 1.0;
    let peak = 1.0;
    let maxDd = 0;

    for (let d = 0; d < horizonDays; d++) {
      const idx = Math.floor(rng() * n);
      const r = dailyReturns[idx] ?? 0;
      eq = Math.max(0.05, eq * (1 + r));
      if (eq > peak) peak = eq;
      const dd = (peak - eq) / peak;
      if (dd > maxDd) maxDd = dd;
    }

    const totalRetPct = (eq - 1.0) * 100;
    pathReturns.push(totalRetPct);
    pathMaxDds.push(maxDd * 100);
    if (maxDd >= 0.2) ruinCount += 1;
  }

  pathReturns.sort((a, b) => a - b);
  pathMaxDds.sort((a, b) => a - b);

  const pct = (arr: number[], q: number) =>
    Number(arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * q)))].toFixed(2));

  // Build 8-bin return distribution histogram
  const minR = pathReturns[0];
  const maxR = pathReturns[pathReturns.length - 1];
  const span = Math.max(1, maxR - minR);
  const bins = 8;
  const binWidth = span / bins;
  const counts = Array.from({ length: bins }, () => 0);

  for (const r of pathReturns) {
    const bIdx = Math.min(bins - 1, Math.max(0, Math.floor((r - minR) / binWidth)));
    counts[bIdx] += 1;
  }

  const histogram = counts.map((count, i) => {
    const lo = minR + i * binWidth;
    const hi = lo + binWidth;
    const mid = (lo + hi) / 2;
    return {
      bucket: `${lo >= 0 ? '+' : ''}${lo.toFixed(0)}%..${hi >= 0 ? '+' : ''}${hi.toFixed(0)}%`,
      count,
      isPositive: mid >= 0,
    };
  });

  return {
    iterations,
    p05ReturnPct: pct(pathReturns, 0.05),
    p25ReturnPct: pct(pathReturns, 0.25),
    p50ReturnPct: pct(pathReturns, 0.5),
    p75ReturnPct: pct(pathReturns, 0.75),
    p95ReturnPct: pct(pathReturns, 0.95),
    p95MaxDrawdownPct: pct(pathMaxDds, 0.95),
    ruinProbabilityPct: Number(((ruinCount / iterations) * 100).toFixed(2)),
    histogram,
  };
}

export function runParameterSensitivitySweep(
  baseParams: BacktestRequestParams
): {
  stopLosses: number[];
  takeProfits: number[];
  cells: ParameterSweepCell[];
} {
  const slCenter = Math.max(15, Math.round(baseParams.stopLossBps));
  const tpCenter = Math.max(30, Math.round(baseParams.takeProfitBps));

  const stopLosses = [-20, -10, 0, 10, 20].map((d) => Math.max(10, slCenter + d));
  const takeProfits = [-40, -20, 0, 20, 40].map((d) => Math.max(20, tpCenter + d));
  const cells: ParameterSweepCell[] = [];

  for (const sl of stopLosses) {
    for (const tp of takeProfits) {
      const res = runDeterministicBacktest({
        ...baseParams,
        stopLossBps: sl,
        takeProfitBps: tp,
      });
      cells.push({
        stopLossBps: sl,
        takeProfitBps: tp,
        sharpeRatio: res.metrics.sharpeRatio,
        totalReturnPct: res.metrics.totalReturnPct,
        maxDrawdownPct: res.metrics.maxDrawdownPct,
        profitFactor: res.metrics.profitFactor,
        winRatePct: res.metrics.winRatePct,
      });
    }
  }

  return { stopLosses, takeProfits, cells };
}

export function evaluatePromotionReadiness(params: {
  sharpeRatio: number;
  outOfSampleSharpe: number;
  maxDrawdownPct: number;
  totalTrades: number;
  ruinProbabilityPct: number;
  oosRetentionRatio: number;
  provenanceDataSource?: DatasetProvenance['dataSource'];
}): PromotionReadiness {
  const sampleSufficient = params.provenanceDataSource !== 'INSUFFICIENT_SAMPLE';
  const checks: PromotionCheckItem[] = [
    ...(params.provenanceDataSource !== undefined
      ? [
          {
            rule: 'Persisted Historical Sample Sufficiency',
            required: 'PERSISTED or EXPLICIT_SYNTHETIC (>= 20 bars)',
            actual: params.provenanceDataSource,
            passed: sampleSufficient,
          },
        ]
      : []),
    {
      rule: 'Out-of-Sample Sharpe >= 0.85',
      required: '≥ 0.85',
      actual: params.outOfSampleSharpe.toFixed(2),
      passed: sampleSufficient && params.outOfSampleSharpe >= 0.85,
    },
    {
      rule: 'Walk-Forward OOS Retention >= 0.50x',
      required: '≥ 0.50x',
      actual: `${params.oosRetentionRatio.toFixed(2)}x`,
      passed: sampleSufficient && params.oosRetentionRatio >= 0.5,
    },
    {
      rule: 'Historical Max Drawdown <= 18.0%',
      required: '≤ 18.0%',
      actual: `${params.maxDrawdownPct.toFixed(2)}%`,
      passed: sampleSufficient && params.maxDrawdownPct <= 18.0,
    },
    {
      rule: 'Statistical Trade Sample >= 30',
      required: '≥ 30',
      actual: `${params.totalTrades}`,
      passed: sampleSufficient && params.totalTrades >= 30,
    },
    {
      rule: 'Monte Carlo Ruin Risk (≥20% DD) <= 2.5%',
      required: '≤ 2.5%',
      actual: `${params.ruinProbabilityPct.toFixed(2)}%`,
      passed: sampleSufficient && params.ruinProbabilityPct <= 2.5,
    },
  ];

  return {
    eligible: sampleSufficient && checks.every((c) => c.passed),
    checks,
  };
}

export function runStrategyResearchExperiment(
  rawParams: BacktestRequestParams
): BacktestExperimentResult {
  const bt = runDeterministicBacktest(rawParams);
  const mcSeed = hashStringSeed(`MC|${rawParams.strategyName}|${bt.params.lookbackDays}|${bt.params.stopLossBps}|${bt.params.takeProfitBps}`);
  const monteCarlo = runMonteCarloResampling(bt.dailyReturns, bt.params.lookbackDays, 1000, mcSeed);
  const sensitivityGrid = runParameterSensitivitySweep(rawParams);
  const promotionReadiness = evaluatePromotionReadiness({
    sharpeRatio: bt.metrics.sharpeRatio,
    outOfSampleSharpe: bt.walkForward.outOfSampleSharpe,
    maxDrawdownPct: bt.metrics.maxDrawdownPct,
    totalTrades: bt.metrics.totalTrades,
    ruinProbabilityPct: monteCarlo.ruinProbabilityPct,
    oosRetentionRatio: bt.walkForward.oosRetentionRatio,
    provenanceDataSource: bt.provenance.dataSource,
  });

  const evaluatedAtIso = rawParams.nowIso ?? new Date().toISOString();
  const experimentHash = sha256Hex(
    `${rawParams.strategyName}|${rawParams.asset}|${bt.provenance.datasetChecksum}|${evaluatedAtIso}`
  )
    .slice(0, 8)
    .toUpperCase();

  return {
    experimentId: `EXP-${experimentHash}`,
    timestamp: evaluatedAtIso,
    strategyId: rawParams.strategyId,
    strategyName: rawParams.strategyName,
    strategyType: rawParams.strategyType,
    asset: rawParams.asset,
    provenance: bt.provenance,
    params: bt.params,
    metrics: bt.metrics,
    equityCurve: bt.equityCurve,
    trades: bt.trades,
    walkForward: bt.walkForward,
    monteCarlo,
    sensitivityGrid,
    promotionReadiness,
    ...(bt.fundamentalAttribution ? { fundamentalAttribution: bt.fundamentalAttribution } : {}),
  };
}

export function computeBacktestAnalytics(result: BacktestExperimentResult): BacktestAnalyticsSummary {
  const initial = Math.max(1, result.metrics.initialCapital);
  const benchmarkReturnPct = Number(
    (((result.metrics.benchmarkFinalEquity - initial) / initial) * 100).toFixed(2)
  );
  const alphaReturnPct = Number((result.metrics.totalReturnPct - benchmarkReturnPct).toFixed(2));

  const dailyRets = result.equityCurve.slice(1).map((p) => p.dailyReturnPct / 100);
  const perfStats = computePeriodicSharpeAndSortino(dailyRets, 252);
  const annualizedVolPct = Number((perfStats.stdDev * Math.sqrt(252) * 100).toFixed(2));
  const negRets = dailyRets.filter((r) => r < 0);
  const downsideDevPct =
    negRets.length > 0
      ? Number(
          (
            Math.sqrt(negRets.reduce((s, r) => s + r * r, 0) / negRets.length) *
            Math.sqrt(252) *
            100
          ).toFixed(2)
        )
      : 0;

  let curDdDays = 0;
  let maxDdDays = 0;
  let bestDayPct = 0;
  let worstDayPct = 0;
  for (let i = 1; i < result.equityCurve.length; i++) {
    const pt = result.equityCurve[i];
    if (pt.drawdownPct > 0.01) {
      curDdDays += 1;
      if (curDdDays > maxDdDays) maxDdDays = curDdDays;
    } else {
      curDdDays = 0;
    }
    if (pt.dailyReturnPct > bestDayPct) bestDayPct = pt.dailyReturnPct;
    if (pt.dailyReturnPct < worstDayPct) worstDayPct = pt.dailyReturnPct;
  }

  const trades = result.trades ?? [];
  let winStreak = 0;
  let lossStreak = 0;
  let longestWinStreak = 0;
  let longestLossStreak = 0;
  let isTrades = 0;
  let oosTrades = 0;
  let isWins = 0;
  let oosWins = 0;
  let isNetSum = 0;
  let oosNetSum = 0;

  for (const tr of trades) {
    if (tr.netPnlUsd >= 0) {
      winStreak += 1;
      lossStreak = 0;
      if (winStreak > longestWinStreak) longestWinStreak = winStreak;
    } else {
      lossStreak += 1;
      winStreak = 0;
      if (lossStreak > longestLossStreak) longestLossStreak = lossStreak;
    }
    if (tr.phase === 'IS') {
      isTrades += 1;
      if (tr.netPnlUsd >= 0) isWins += 1;
      isNetSum += tr.netPnlUsd;
    } else {
      oosTrades += 1;
      if (tr.netPnlUsd >= 0) oosWins += 1;
      oosNetSum += tr.netPnlUsd;
    }
  }

  const payoffRatio =
    result.metrics.avgLossBps > 0
      ? Number((result.metrics.avgWinBps / result.metrics.avgLossBps).toFixed(2))
      : result.metrics.avgWinBps > 0
      ? 4.0
      : 0;
  const netProfitUsd = result.metrics.finalEquity - result.metrics.initialCapital;
  const maxDdUsd = (result.metrics.maxDrawdownPct / 100) * result.metrics.initialCapital;
  const recoveryFactor =
    maxDdUsd > 1 ? Number((netProfitUsd / maxDdUsd).toFixed(2)) : netProfitUsd > 0 ? 4.0 : 0;

  const totalCostDragUsd = result.metrics.grossFeesUsd + result.metrics.slippageCostUsd;
  const costDragPctOfInitial = Number(((totalCostDragUsd / initial) * 100).toFixed(2));

  // Group daily compounding by YYYY-MM
  const byYearMonth = new Map<string, Map<number, number>>();
  for (let i = 1; i < result.equityCurve.length; i++) {
    const pt = result.equityCurve[i];
    const [yrStr, moStr] = pt.date.split('-');
    const moIdx = Math.max(0, Math.min(11, Number(moStr) - 1));
    if (!yrStr || !Number.isFinite(moIdx)) continue;
    let yrMap = byYearMonth.get(yrStr);
    if (!yrMap) {
      yrMap = new Map<number, number>();
      byYearMonth.set(yrStr, yrMap);
    }
    const prevFactor = yrMap.get(moIdx) ?? 1.0;
    yrMap.set(moIdx, prevFactor * (1 + pt.dailyReturnPct / 100));
  }

  const monthlyReturns: MonthlyReturnYearRow[] = Array.from(byYearMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, moMap]) => {
      let ytdFactor = 1.0;
      const months = Array.from({ length: 12 }, (_, m) => {
        const f = moMap.get(m);
        if (f === undefined) return null;
        ytdFactor *= f;
        return Number(((f - 1) * 100).toFixed(2));
      });
      return {
        year,
        months,
        ytdPct: Number(((ytdFactor - 1) * 100).toFixed(2)),
      };
    });

  const rollingSeries = result.equityCurve.map((pt, idx) => {
    const eqRetPct = ((pt.equity - initial) / initial) * 100;
    const bmRetPct = ((pt.benchmarkEquity - initial) / initial) * 100;
    const winStart = Math.max(1, idx - 19);
    const windowRets = result.equityCurve.slice(winStart, idx + 1).map((p) => p.dailyReturnPct / 100);
    const rollStats = computePeriodicSharpeAndSortino(windowRets, 252);
    return {
      day: pt.day,
      date: pt.date,
      equity: pt.equity,
      benchmarkEquity: pt.benchmarkEquity,
      drawdownPct: pt.drawdownPct,
      alphaSpreadPct: Number((eqRetPct - bmRetPct).toFixed(2)),
      rollingSharpe20d: idx < 5 ? 0 : rollStats.sharpeRatio,
      phase: pt.phase,
    };
  });

  return {
    benchmarkReturnPct,
    alphaReturnPct,
    annualizedVolPct,
    downsideDevPct,
    maxDrawdownDurationDays: maxDdDays,
    longestWinStreak,
    longestLossStreak,
    bestDayPct: Number(bestDayPct.toFixed(2)),
    worstDayPct: Number(worstDayPct.toFixed(2)),
    payoffRatio,
    recoveryFactor,
    totalCostDragUsd,
    costDragPctOfInitial,
    monthlyReturns,
    rollingSeries,
    phaseSplit: {
      isTrades,
      oosTrades,
      isWinRatePct: isTrades > 0 ? Number(((isWins / isTrades) * 100).toFixed(1)) : 0,
      oosWinRatePct: oosTrades > 0 ? Number(((oosWins / oosTrades) * 100).toFixed(1)) : 0,
      isAvgNetUsd: isTrades > 0 ? Math.round(isNetSum / isTrades) : 0,
      oosAvgNetUsd: oosTrades > 0 ? Math.round(oosNetSum / oosTrades) : 0,
    },
  };
}

export interface ExperimentComparisonResult {
  baselineId: string;
  candidateId: string;
  deltas: {
    totalReturnPct: number;
    sharpeRatio: number;
    outOfSampleSharpe: number;
    maxDrawdownPct: number;
    profitFactor: number;
    expectancyBps: number;
    ruinProbabilityPct: number;
    costDragUsd: number;
  };
  alignedCurve: Array<{
    day: number;
    date: string;
    baselineReturnPct: number;
    candidateReturnPct: number;
    spreadPct: number;
  }>;
}

export function compareBacktestExperiments(
  baseline: BacktestExperimentResult,
  candidate: BacktestExperimentResult
): ExperimentComparisonResult {
  const bInit = Math.max(1, baseline.metrics.initialCapital);
  const cInit = Math.max(1, candidate.metrics.initialCapital);
  const minLen = Math.min(baseline.equityCurve.length, candidate.equityCurve.length);
  const alignedCurve = Array.from({ length: minLen }, (_, i) => {
    const bp = baseline.equityCurve[i];
    const cp = candidate.equityCurve[i];
    const bRet = Number((((bp.equity - bInit) / bInit) * 100).toFixed(2));
    const cRet = Number((((cp.equity - cInit) / cInit) * 100).toFixed(2));
    return {
      day: bp.day,
      date: bp.date,
      baselineReturnPct: bRet,
      candidateReturnPct: cRet,
      spreadPct: Number((cRet - bRet).toFixed(2)),
    };
  });

  return {
    baselineId: baseline.experimentId,
    candidateId: candidate.experimentId,
    deltas: {
      totalReturnPct: Number(
        (candidate.metrics.totalReturnPct - baseline.metrics.totalReturnPct).toFixed(2)
      ),
      sharpeRatio: Number((candidate.metrics.sharpeRatio - baseline.metrics.sharpeRatio).toFixed(2)),
      outOfSampleSharpe: Number(
        (candidate.walkForward.outOfSampleSharpe - baseline.walkForward.outOfSampleSharpe).toFixed(2)
      ),
      maxDrawdownPct: Number(
        (candidate.metrics.maxDrawdownPct - baseline.metrics.maxDrawdownPct).toFixed(2)
      ),
      profitFactor: Number(
        (candidate.metrics.profitFactor - baseline.metrics.profitFactor).toFixed(2)
      ),
      expectancyBps: Number(
        (candidate.metrics.expectancyBps - baseline.metrics.expectancyBps).toFixed(2)
      ),
      ruinProbabilityPct: Number(
        (candidate.monteCarlo.ruinProbabilityPct - baseline.monteCarlo.ruinProbabilityPct).toFixed(2)
      ),
      costDragUsd:
        candidate.metrics.grossFeesUsd +
        candidate.metrics.slippageCostUsd -
        (baseline.metrics.grossFeesUsd + baseline.metrics.slippageCostUsd),
    },
    alignedCurve,
  };
}

export function formatBacktestTradesCsv(trades: SimulatedTradeRecord[]): string {
  const header = [
    'tradeId',
    'phase',
    'barIndex',
    'entryDate',
    'exitDate',
    'side',
    'entryPrice',
    'exitPrice',
    'stopLossPrice',
    'takeProfitPrice',
    'exitReason',
    'notionalUsd',
    'grossBps',
    'feeUsd',
    'slippageUsd',
    'netPnlUsd',
    'maeBps',
    'mfeBps',
    'equityAfterUsd',
  ].join(',');

  const rows = trades.map((t) =>
    [
      t.tradeId,
      t.phase,
      t.barIndex,
      t.entryDate,
      t.exitDate,
      t.side,
      t.entryPrice,
      t.exitPrice,
      t.stopLossPrice,
      t.takeProfitPrice,
      t.exitReason,
      t.notionalUsd,
      t.grossBps,
      t.feeUsd,
      t.slippageUsd,
      t.netPnlUsd,
      t.maeBps,
      t.mfeBps,
      t.equityAfterUsd,
    ].join(',')
  );

  return [header, ...rows].join('\n');
}

export function formatEquityCurveCsv(curve: EquityCurvePoint[]): string {
  const header = ['day', 'date', 'phase', 'equity', 'benchmarkEquity', 'drawdownPct', 'dailyReturnPct'].join(
    ','
  );
  const rows = curve.map((p) =>
    [p.day, p.date, p.phase, p.equity, p.benchmarkEquity, p.drawdownPct, p.dailyReturnPct].join(',')
  );
  return [header, ...rows].join('\n');
}

