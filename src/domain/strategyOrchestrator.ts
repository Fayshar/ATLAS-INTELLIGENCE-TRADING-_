// Pure Domain Layer — Strategy Orchestrator & Performance Attribution
// Implements exact StrategyContext, TradeCandidate, Strategy interface & concrete regime-aware strategies.

import type { Candle, MarketAsset, Strategy as ManagedStrategy } from '../types/atlas.ts';
import type { MarketRegime, MarketStateSnapshot } from './arateEngine.ts';
import type { FundamentalDossierSectionV1 } from './contracts.ts';
import type { PaperFillRecord, PaperPosition, PortfolioRiskSnapshot } from './paperTradingEngine.ts';
import {
  candlesToOhlcvBars,
  evaluateLiquiditySweepRollingPocSeries,
  evaluateSweepAtrPocMagnetSeries,
} from './liquiditySweepPocStrategies.ts';

export type FundamentalConditioningSection = FundamentalDossierSectionV1 & {
  independentOriginCount?: number;
  originIds?: string[];
  activeEventRiskPhase?: string;
  contradictionDetected?: boolean;
  interpretations?: Array<{
    directionalStance: 'TAILWIND' | 'HEADWIND' | 'NEUTRAL' | 'CONFLICTED';
    conditioningScore: number;
  }>;
};

export interface AccountSnapshot {
  accountId: string;
  cashBalanceUsd: number;
  freeMarginUsd: number;
  buyingPowerUsd: number;
  marginUsedUsd: number;
  currency: 'USD';
}

export interface PortfolioSnapshot {
  equityUsd: number;
  grossNotionalUsd: number;
  netNotionalUsd: number;
  grossLeverage: number;
  var99Usd: number;
  dailyPnlUsd: number;
  openPositionsCount: number;
}

export interface ExecutionConditions {
  venue: string;
  estimatedFeeBps: number;
  estimatedSlippageBps: number;
  spreadBps: number;
  liquidityDepthUsd: number;
  exchangeHealthy: boolean;
}

export interface StrategyConfig {
  strategyId: string;
  version: string;
  enabled: boolean;
  cooldownSec: number;
  maxPositionNotionalUsd: number;
  defaultStopAtrMult: number;
  defaultTargetAtrMult: number;
  decimals: number;
}

export interface StrategyContext {
  instrumentId: string;
  marketState: MarketStateSnapshot;
  regime: MarketRegime;
  accountState: AccountSnapshot;
  portfolioState: PortfolioSnapshot;
  executionConditions: ExecutionConditions;
  strategyConfig: StrategyConfig;
  candles?: Candle[];
  mintick?: number;
  fundamentalSection?: FundamentalConditioningSection;
}

export interface TradeCandidate {
  candidateId: string;
  strategyId: string;
  strategyVersion: string;
  instrumentId: string;

  side: 'BUY' | 'SELL';
  entryType: 'MARKET' | 'LIMIT';
  entryPrice?: string;

  stopPrice: string;
  targetPrices: string[];

  expectedGrossEdge: string;
  estimatedFees: string;
  estimatedSlippage: string;
  expectedNetEdge: string;

  invalidationConditions: string[];
  evidenceReferences: string[];

  createdAt: string;
  expiresAt: string;
}

export interface Strategy {
  readonly id: string;
  readonly version: string;

  evaluate(context: StrategyContext): TradeCandidate | null;
}

export interface StrategyEvaluationTrace {
  strategyId: string;
  version: string;
  eligible: boolean;
  reason: string;
  candidate: TradeCandidate | null;
}

export interface PerformanceAttributionRow {
  key: string;
  dimension: 'STRATEGY' | 'REGIME' | 'SYMBOL';
  tradesCount: number;
  winRatePct: number;
  grossPnlUsd: number;
  feesUsd: number;
  slippageCostUsd: number;
  netPnlUsd: number;
  avgHoldingEdgeBps: number;
  modelHealthFlag: 'CALIBRATED' | 'WATCH_SLIPPAGE' | 'RECALIBRATE';
}

export interface PerformanceAttributionSummary {
  totalRealizedPnlUsd: number;
  totalUnrealizedPnlUsd: number;
  totalFeesUsd: number;
  estimatedSlippageCostUsd: number;
  netAttributedPnlUsd: number;
  byStrategy: PerformanceAttributionRow[];
  byRegime: PerformanceAttributionRow[];
  bySymbol: PerformanceAttributionRow[];
  feedbackToModelValidation: string;
  generatedAtIso: string;
}

function makeCandidateId(strategyId: string, instrumentId: string, nowIso: string): string {
  const stamp = nowIso.replace(/[^0-9]/g, '').slice(-8);
  return `CAND-${strategyId}-${instrumentId}-${stamp}`;
}

function addOffsetIso(iso: string, offsetMs: number): string {
  const baseMs = Date.parse(iso);
  return new Date((Number.isFinite(baseMs) ? baseMs : Date.now()) + offsetMs).toISOString();
}

function buildEdgeFields(
  grossBps: number,
  cond: ExecutionConditions
): {
  expectedGrossEdge: string;
  estimatedFees: string;
  estimatedSlippage: string;
  expectedNetEdge: string;
} {
  const roundTripFees = Number((cond.estimatedFeeBps * 2).toFixed(2));
  const roundTripSlip = Number((cond.estimatedSlippageBps + cond.spreadBps * 0.5).toFixed(2));
  const netBps = Number((grossBps - roundTripFees - roundTripSlip).toFixed(2));
  return {
    expectedGrossEdge: `${grossBps.toFixed(1)} bps`,
    estimatedFees: `${roundTripFees.toFixed(2)} bps`,
    estimatedSlippage: `${roundTripSlip.toFixed(2)} bps`,
    expectedNetEdge: `${netBps.toFixed(2)} bps`,
  };
}

export class TrendFollowingStrategy implements Strategy {
  readonly id = 'STRAT_TREND_FOLLOWING';
  readonly version = '2.1.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, regime, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    if (regime !== 'TRENDING_UP' && regime !== 'TRENDING_DOWN') return null;
    if (ms.trend.strength < 35 || ms.trend.exhaustionDetected) return null;

    const side: 'BUY' | 'SELL' = regime === 'TRENDING_UP' ? 'BUY' : 'SELL';
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.0025);
    const stopPrice =
      side === 'BUY'
        ? (px - atr * cfg.defaultStopAtrMult).toFixed(cfg.decimals)
        : (px + atr * cfg.defaultStopAtrMult).toFixed(cfg.decimals);
    const tp1 =
      side === 'BUY'
        ? (px + atr * cfg.defaultTargetAtrMult).toFixed(cfg.decimals)
        : (px - atr * cfg.defaultTargetAtrMult).toFixed(cfg.decimals);
    const tp2 =
      side === 'BUY'
        ? (px + atr * (cfg.defaultTargetAtrMult * 1.65)).toFixed(cfg.decimals)
        : (px - atr * (cfg.defaultTargetAtrMult * 1.65)).toFixed(cfg.decimals);

    const grossBps = Math.max(18, Math.abs(ms.trend.momentumBps) + ms.indicators.adx14 * 0.9);
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;
    const expiresAt = addOffsetIso(createdAt, 120_000);

    return {
      candidateId: makeCandidateId('TREND', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'MARKET',
      entryPrice: px.toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1, tp2],
      ...edge,
      invalidationConditions: [
        `Close crosses EMA-21 (${ms.indicators.emaSlow}) against trend`,
        `ADX drops below 18 or CHoCH break reverses ${ms.structure.lastBreak}`,
      ],
      evidenceReferences: [
        `ARATE_SEQ:${ms.sequence}`,
        `REGIME:${regime}(${ms.regime.confidencePct}%)`,
        `ADX:${ms.indicators.adx14}`,
        `OFI:${ms.liquidityOrderFlow.orderFlowImbalancePct}%`,
      ],
      createdAt,
      expiresAt,
    };
  }
}

export class MeanReversionStrategy implements Strategy {
  readonly id = 'STRAT_MEAN_REVERSION';
  readonly version = '1.8.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, regime, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    if (regime !== 'MEAN_REVERTING') return null;

    const vwapDistBps = ms.indicators.vwap > 0 ? ((ms.lastPrice - ms.indicators.vwap) / ms.indicators.vwap) * 10000 : 0;
    if (Math.abs(vwapDistBps) < 8 && ms.indicators.rsi14 > 38 && ms.indicators.rsi14 < 62) {
      return null;
    }

    const side: 'BUY' | 'SELL' =
      ms.indicators.rsi14 <= 44 || ms.lastPrice < ms.indicators.vwap ? 'BUY' : 'SELL';
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.002);
    const entryLimit = side === 'BUY' ? ms.bid : ms.ask;
    const stopPrice =
      side === 'BUY' ? (entryLimit - atr * 1.4).toFixed(cfg.decimals) : (entryLimit + atr * 1.4).toFixed(cfg.decimals);
    const target = ms.liquidityOrderFlow.volumeProfile.pocPrice.toFixed(cfg.decimals);

    const grossBps = Math.max(16, Math.abs(vwapDistBps) * 0.85 + 14);
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;
    const expiresAt = addOffsetIso(createdAt, 180_000);

    return {
      candidateId: makeCandidateId('MEANREV', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'LIMIT',
      entryPrice: entryLimit.toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [target, ms.indicators.vwap.toFixed(cfg.decimals)],
      ...edge,
      invalidationConditions: [
        `Regime shifts out of MEAN_REVERTING into breakout trend`,
        `Price leaves Value Area [${ms.liquidityOrderFlow.volumeProfile.valueAreaLow} - ${ms.liquidityOrderFlow.volumeProfile.valueAreaHigh}] with high CVD`,
      ],
      evidenceReferences: [
        `ARATE_SEQ:${ms.sequence}`,
        `POC:${ms.liquidityOrderFlow.volumeProfile.pocPrice}`,
        `RSI14:${ms.indicators.rsi14}`,
        `VWAP:${ms.indicators.vwap}`,
      ],
      createdAt,
      expiresAt,
    };
  }
}

export class BreakoutStrategy implements Strategy {
  readonly id = 'STRAT_BREAKOUT';
  readonly version = '1.5.2';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    if (
      ms.structure.lastBreak !== 'BOS_BULLISH' &&
      ms.structure.lastBreak !== 'BOS_BEARISH' &&
      !ms.structure.displacementDetected
    ) {
      return null;
    }

    const side: 'BUY' | 'SELL' =
      ms.structure.lastBreak === 'BOS_BEARISH' || ms.trend.direction === 'BEARISH' ? 'SELL' : 'BUY';
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.0025);
    const stopPrice =
      side === 'BUY'
        ? Math.min(ms.structure.swingLow, px - atr * 1.5).toFixed(cfg.decimals)
        : Math.max(ms.structure.swingHigh, px + atr * 1.5).toFixed(cfg.decimals);
    const tp1 =
      side === 'BUY' ? (px + atr * 2.2).toFixed(cfg.decimals) : (px - atr * 2.2).toFixed(cfg.decimals);

    const grossBps = Math.max(22, ms.indicators.atrPct * 100 * 0.45 + 15);
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;

    return {
      candidateId: makeCandidateId('BREAK', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'MARKET',
      entryPrice: px.toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1],
      ...edge,
      invalidationConditions: [
        `False break re-enters prior swing range (${ms.structure.swingLow} - ${ms.structure.swingHigh})`,
      ],
      evidenceReferences: [
        `STRUCTURE:${ms.structure.lastBreak}`,
        `DISPLACEMENT:${ms.structure.displacementDetected}`,
        `FVG_COUNT:${ms.structure.fvgCount}`,
      ],
      createdAt,
      expiresAt: addOffsetIso(createdAt, 90_000),
    };
  }
}

export class LiquidityReversalStrategy implements Strategy {
  readonly id = 'STRAT_LIQUIDITY_REVERSAL';
  readonly version = '1.4.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    if (ms.liquidityOrderFlow.liquiditySweep === 'NONE' && !ms.liquidityOrderFlow.absorptionDetected) {
      return null;
    }

    const side: 'BUY' | 'SELL' =
      ms.liquidityOrderFlow.liquiditySweep === 'SELL_SIDE_SWEEP' || ms.liquidityOrderFlow.volumeDelta > 0
        ? 'BUY'
        : 'SELL';
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.002);
    const stopPrice =
      side === 'BUY'
        ? (ms.structure.swingLow - atr * 0.5).toFixed(cfg.decimals)
        : (ms.structure.swingHigh + atr * 0.5).toFixed(cfg.decimals);
    const tp1 = ms.liquidityOrderFlow.volumeProfile.pocPrice.toFixed(cfg.decimals);

    const grossBps = Math.max(20, 24 + (ms.liquidityOrderFlow.reclaimDetected ? 8 : 0));
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;

    return {
      candidateId: makeCandidateId('LIQREV', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'LIMIT',
      entryPrice: (side === 'BUY' ? ms.bid : ms.ask).toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1],
      ...edge,
      invalidationConditions: [
        `Second liquidity sweep breaks reclaim wick with expanding delta`,
      ],
      evidenceReferences: [
        `SWEEP:${ms.liquidityOrderFlow.liquiditySweep}`,
        `ABSORPTION:${ms.liquidityOrderFlow.absorptionDetected}`,
        `CVD:${ms.liquidityOrderFlow.cumulativeVolumeDelta}`,
      ],
      createdAt,
      expiresAt: addOffsetIso(createdAt, 120_000),
    };
  }
}

export class VolatilityAdaptiveStrategy implements Strategy {
  readonly id = 'STRAT_VOLATILITY_ADAPTIVE';
  readonly version = '1.2.1';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, regime, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    if (regime !== 'HIGH_VOL_CHOP') return null;

    const side: 'BUY' | 'SELL' = ms.indicators.rsi14 < 50 ? 'BUY' : 'SELL';
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.003);
    const stopPrice =
      side === 'BUY' ? (px - atr * 1.8).toFixed(cfg.decimals) : (px + atr * 1.8).toFixed(cfg.decimals);
    const tp1 =
      side === 'BUY' ? (px + atr * 2.4).toFixed(cfg.decimals) : (px - atr * 2.4).toFixed(cfg.decimals);

    const grossBps = Math.max(20, ms.indicators.atrPct * 80);
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;

    return {
      candidateId: makeCandidateId('VOLADAPT', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'LIMIT',
      entryPrice: (side === 'BUY' ? ms.bid : ms.ask).toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1],
      ...edge,
      invalidationConditions: [`Realized ATR spikes > 2x baseline or spread > 25 bps`],
      evidenceReferences: [
        `REGIME:${regime}`,
        `ATR_PCT:${ms.indicators.atrPct}%`,
        `OFI:${ms.liquidityOrderFlow.orderFlowImbalancePct}%`,
      ],
      createdAt,
      expiresAt: addOffsetIso(createdAt, 120_000),
    };
  }
}

export class BearTrapStrategy implements Strategy {
  readonly id = 'STRAT_BEAR_TRAP';
  readonly version = '1.3.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    const trap = ms.liquidityOrderFlow.trapSignal;
    if (
      trap !== 'BEAR_TRAP_CONFIRMED' &&
      trap !== 'FAILED_BREAKDOWN' &&
      !(ms.liquidityOrderFlow.liquiditySweep === 'SELL_SIDE_SWEEP' && ms.liquidityOrderFlow.reclaimDetected)
    ) {
      return null;
    }

    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.0022);
    const stopPrice = (ms.structure.swingLow - atr * 0.6).toFixed(cfg.decimals);
    const tp1 = ms.liquidityOrderFlow.volumeProfile.pocPrice.toFixed(cfg.decimals);
    const tp2 = ms.structure.swingHigh.toFixed(cfg.decimals);

    const grossBps = Math.max(24, 28 + (trap === 'BEAR_TRAP_CONFIRMED' ? 10 : 4));
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;

    return {
      candidateId: makeCandidateId('BEARTRAP', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side: 'BUY',
      entryType: 'LIMIT',
      entryPrice: ms.bid.toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1, tp2],
      ...edge,
      invalidationConditions: [
        `Price breaks back below swept swing low (${ms.structure.swingLow}) on expanding negative delta`,
      ],
      evidenceReferences: [
        `TRAP:${trap}`,
        `SWEEP:${ms.liquidityOrderFlow.liquiditySweep}`,
        `POC:${ms.liquidityOrderFlow.volumeProfile.pocPrice}`,
      ],
      createdAt,
      expiresAt: addOffsetIso(createdAt, 120_000),
    };
  }
}

export class BullTrapStrategy implements Strategy {
  readonly id = 'STRAT_BULL_TRAP';
  readonly version = '1.3.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    const trap = ms.liquidityOrderFlow.trapSignal;
    if (
      trap !== 'BULL_TRAP_CONFIRMED' &&
      trap !== 'FAILED_BREAKOUT' &&
      !(ms.liquidityOrderFlow.liquiditySweep === 'BUY_SIDE_SWEEP' && ms.liquidityOrderFlow.reclaimDetected)
    ) {
      return null;
    }

    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.0022);
    const stopPrice = (ms.structure.swingHigh + atr * 0.6).toFixed(cfg.decimals);
    const tp1 = ms.liquidityOrderFlow.volumeProfile.pocPrice.toFixed(cfg.decimals);
    const tp2 = ms.structure.swingLow.toFixed(cfg.decimals);

    const grossBps = Math.max(24, 28 + (trap === 'BULL_TRAP_CONFIRMED' ? 10 : 4));
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;

    return {
      candidateId: makeCandidateId('BULLTRAP', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side: 'SELL',
      entryType: 'LIMIT',
      entryPrice: ms.ask.toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1, tp2],
      ...edge,
      invalidationConditions: [
        `Price accepts back above swept swing high (${ms.structure.swingHigh})`,
      ],
      evidenceReferences: [
        `TRAP:${trap}`,
        `SWEEP:${ms.liquidityOrderFlow.liquiditySweep}`,
        `POC:${ms.liquidityOrderFlow.volumeProfile.pocPrice}`,
      ],
      createdAt,
      expiresAt: addOffsetIso(createdAt, 120_000),
    };
  }
}

export class ReversalStrategy implements Strategy {
  readonly id = 'STRAT_REVERSAL';
  readonly version = '1.2.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;
    const isChoch = ms.structure.lastBreak === 'CHOCH_BULLISH' || ms.structure.lastBreak === 'CHOCH_BEARISH';
    const isExhaustedWithOb = ms.trend.exhaustionDetected && ms.structure.orderBlockZone !== null;
    if (!isChoch && !isExhaustedWithOb) return null;

    const side: 'BUY' | 'SELL' =
      ms.structure.lastBreak === 'CHOCH_BULLISH' || ms.indicators.rsi14 < 35 ? 'BUY' : 'SELL';
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.0025);
    const ob = ms.structure.orderBlockZone;
    const stopPrice =
      side === 'BUY'
        ? (ob && ob.side === 'BULLISH_OB_IFC' ? ob.lower - atr * 0.4 : px - atr * 1.6).toFixed(cfg.decimals)
        : (ob && ob.side === 'BEARISH_OB_IFC' ? ob.upper + atr * 0.4 : px + atr * 1.6).toFixed(cfg.decimals);
    const tp1 =
      side === 'BUY' ? (px + atr * 2.4).toFixed(cfg.decimals) : (px - atr * 2.4).toFixed(cfg.decimals);

    const grossBps = Math.max(20, 22 + (isChoch ? 9 : 4));
    const edge = buildEdgeFields(grossBps, cond);
    const createdAt = ms.timestampIso;

    return {
      candidateId: makeCandidateId('REV', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'LIMIT',
      entryPrice: (side === 'BUY' ? ms.bid : ms.ask).toFixed(cfg.decimals),
      stopPrice,
      targetPrices: [tp1],
      ...edge,
      invalidationConditions: [
        `Order block / IFC zone invalidated against ${side} reversal`,
      ],
      evidenceReferences: [
        `STRUCTURE:${ms.structure.lastBreak}`,
        `OB:${ob ? ob.side : 'NONE'}`,
        `EXHAUSTION:${ms.trend.exhaustionDetected}`,
      ],
      createdAt,
      expiresAt: addOffsetIso(createdAt, 150_000),
    };
  }
}

export class LiquiditySweepRollingPocStrategy implements Strategy {
  readonly id = 'STRAT_LIQUIDITY_SWEEP_ROLLING_POC';
  readonly version = '1.0.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg, candles } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;

    const mintick = context.mintick ?? Math.pow(10, -Math.max(1, cfg.decimals));
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.002, mintick);
    const createdAt = ms.timestampIso;
    const expiresAt = addOffsetIso(createdAt, 180_000);

    if (Array.isArray(candles) && candles.length >= 25) {
      const sim = evaluateLiquiditySweepRollingPocSeries(candlesToOhlcvBars(candles), {}, mintick);
      const sig = sim.latestSignal;
      if (sig.signal === 'NONE' || sig.stopPrice === null || sig.targetPrice === null) {
        return null;
      }
      const riskBps = Math.max(8, (Math.abs(sig.entryPrice - sig.stopPrice) / Math.max(1e-9, sig.entryPrice)) * 10000);
      const rewardBps = Math.max(
        riskBps * 1.5,
        (Math.abs(sig.targetPrice - sig.entryPrice) / Math.max(1e-9, sig.entryPrice)) * 10000
      );
      const edge = buildEdgeFields(Math.max(22, rewardBps * 0.45), cond);
      return {
        candidateId: makeCandidateId('SWEEP_POC', context.instrumentId, createdAt),
        strategyId: this.id,
        strategyVersion: this.version,
        instrumentId: context.instrumentId,
        side: sig.signal,
        entryType: 'MARKET',
        entryPrice: sig.entryPrice.toFixed(cfg.decimals),
        stopPrice: sig.stopPrice.toFixed(cfg.decimals),
        targetPrices: [sig.targetPrice.toFixed(cfg.decimals)],
        ...edge,
        invalidationConditions: [sig.invalidationReason, 'Max hold time stop 40 bars'],
        evidenceReferences: [
          sig.evidenceSummary,
          `POC:${sig.pocPrice.toFixed(cfg.decimals)}`,
          `VOL_RATIO:${sig.volumeRatio}x`,
          `ARATE_SEQ:${ms.sequence}`,
        ],
        createdAt,
        expiresAt,
      };
    }

    // Snapshot fallback when candle history is unavailable
    const lof = ms.liquidityOrderFlow;
    if (lof.liquiditySweep === 'NONE' || !lof.reclaimDetected || lof.volumeAnomalyRatio < 1.3) {
      return null;
    }
    const side: 'BUY' | 'SELL' = lof.liquiditySweep === 'SELL_SIDE_SWEEP' ? 'BUY' : 'SELL';
    const sl =
      side === 'BUY'
        ? ms.structure.swingLow - atr * 0.25
        : ms.structure.swingHigh + atr * 0.25;
    const risk = Math.abs(px - sl);
    if (risk <= mintick * 2) return null;
    const fallbackTp = side === 'BUY' ? px + risk * 1.5 : px - risk * 1.5;
    const poc = lof.volumeProfile.pocPrice;
    const tp =
      side === 'BUY'
        ? poc > px + risk * 0.5
          ? Math.max(poc, fallbackTp)
          : fallbackTp
        : poc < px - risk * 0.5
        ? Math.min(poc, fallbackTp)
        : fallbackTp;
    const grossBps = Math.max(24, (Math.abs(tp - px) / Math.max(1e-9, px)) * 10000 * 0.45);
    return {
      candidateId: makeCandidateId('SWEEP_POC', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'MARKET',
      entryPrice: px.toFixed(cfg.decimals),
      stopPrice: sl.toFixed(cfg.decimals),
      targetPrices: [tp.toFixed(cfg.decimals)],
      ...buildEdgeFields(grossBps, cond),
      invalidationConditions: [`Close breaches swept swing + 0.25x ATR(14) buffer`],
      evidenceReferences: [
        `SWEEP:${lof.liquiditySweep}`,
        `POC:${poc.toFixed(cfg.decimals)}`,
        `VOL_ANOM:${lof.volumeAnomalyRatio}`,
      ],
      createdAt,
      expiresAt,
    };
  }
}

export class SweepAtrPocMagnetStrategy implements Strategy {
  readonly id = 'STRAT_SWEEP_ATR_POC_MAGNET';
  readonly version = '1.0.0';

  evaluate(context: StrategyContext): TradeCandidate | null {
    const { marketState: ms, executionConditions: cond, strategyConfig: cfg, candles } = context;
    if (!cfg.enabled || ms.noNewEntry || !ms.validAndFresh) return null;

    const mintick = context.mintick ?? Math.pow(10, -Math.max(1, cfg.decimals));
    const px = ms.lastPrice;
    const atr = Math.max(ms.indicators.atr14, px * 0.002, mintick);
    const createdAt = ms.timestampIso;
    const expiresAt = addOffsetIso(createdAt, 180_000);

    if (Array.isArray(candles) && candles.length >= 105) {
      const sim = evaluateSweepAtrPocMagnetSeries(candlesToOhlcvBars(candles), {}, mintick);
      const sig = sim.latestSignal;
      if (
        sig.signal === 'NONE' ||
        sig.stopPrice === null ||
        sig.targetPrice === null ||
        !sig.pocWithinRange
      ) {
        return null;
      }
      const rewardBps = Math.max(
        18,
        (Math.abs(sig.targetPrice - sig.entryPrice) / Math.max(1e-9, sig.entryPrice)) * 10000
      );
      return {
        candidateId: makeCandidateId('POC_MAG', context.instrumentId, createdAt),
        strategyId: this.id,
        strategyVersion: this.version,
        instrumentId: context.instrumentId,
        side: sig.signal,
        entryType: 'MARKET',
        entryPrice: sig.entryPrice.toFixed(cfg.decimals),
        stopPrice: sig.stopPrice.toFixed(cfg.decimals),
        targetPrices: [sig.targetPrice.toFixed(cfg.decimals)],
        ...buildEdgeFields(Math.max(20, rewardBps * 0.42), cond),
        invalidationConditions: [sig.invalidationReason, 'Max hold time stop 50 bars'],
        evidenceReferences: [
          sig.evidenceSummary,
          `POC:${sig.pocPrice.toFixed(cfg.decimals)}`,
          `VOL_RATIO:${sig.volumeRatio}x`,
          `ARATE_SEQ:${ms.sequence}`,
        ],
        createdAt,
        expiresAt,
      };
    }

    // Snapshot fallback when < 105 bars supplied
    const lof = ms.liquidityOrderFlow;
    if (lof.liquiditySweep === 'NONE' || !lof.reclaimDetected || lof.volumeAnomalyRatio < 1.2) {
      return null;
    }
    const side: 'BUY' | 'SELL' = lof.liquiditySweep === 'SELL_SIDE_SWEEP' ? 'BUY' : 'SELL';
    const poc = lof.volumeProfile.pocPrice;
    const dist = side === 'BUY' ? poc - px : px - poc;
    if (dist <= 0 || dist > atr * 5.0) return null;

    const sl =
      side === 'BUY'
        ? ms.structure.swingLow - atr * 0.2
        : ms.structure.swingHigh + atr * 0.2;
    const risk = Math.abs(px - sl);
    if (risk <= mintick * 2) return null;
    const minTp = side === 'BUY' ? px + risk * 1.2 : px - risk * 1.2;
    const tp = side === 'BUY' ? Math.max(poc, minTp) : Math.min(poc, minTp);
    const grossBps = Math.max(20, (Math.abs(tp - px) / Math.max(1e-9, px)) * 10000 * 0.42);
    return {
      candidateId: makeCandidateId('POC_MAG', context.instrumentId, createdAt),
      strategyId: this.id,
      strategyVersion: this.version,
      instrumentId: context.instrumentId,
      side,
      entryType: 'MARKET',
      entryPrice: px.toFixed(cfg.decimals),
      stopPrice: sl.toFixed(cfg.decimals),
      targetPrices: [tp.toFixed(cfg.decimals)],
      ...buildEdgeFields(grossBps, cond),
      invalidationConditions: [`POC magnet > 5x ATR(100) or swept pool re-broken`],
      evidenceReferences: [
        `SWEEP:${lof.liquiditySweep}`,
        `POC_MAGNET:${poc.toFixed(cfg.decimals)}`,
        `VOL_ANOM:${lof.volumeAnomalyRatio}`,
      ],
      createdAt,
      expiresAt,
    };
  }
}

export class NoTradePolicy implements Strategy {
  readonly id = 'POLICY_NO_TRADE';
  readonly version = '1.0.0';

  evaluate(_context: StrategyContext): TradeCandidate | null {
    return null;
  }
}

export const REGISTERED_ORCHESTRATOR_STRATEGIES: Strategy[] = [
  new LiquiditySweepRollingPocStrategy(),
  new SweepAtrPocMagnetStrategy(),
  new TrendFollowingStrategy(),
  new MeanReversionStrategy(),
  new BreakoutStrategy(),
  new LiquidityReversalStrategy(),
  new BearTrapStrategy(),
  new BullTrapStrategy(),
  new ReversalStrategy(),
  new VolatilityAdaptiveStrategy(),
  new NoTradePolicy(),
];

export function applyFundamentalConditioning(
  candidate: TradeCandidate,
  fundamentalSection?: FundamentalConditioningSection
): {
  candidate: TradeCandidate | null;
  blocked: boolean;
  reason?: string;
} {
  if (!fundamentalSection) {
    return { candidate, blocked: false };
  }

  const phase = fundamentalSection.activeEventRiskPhase ?? 'CLEAR';
  if (phase === 'ACTIVE_WINDOW') {
    return {
      candidate: null,
      blocked: true,
      reason: `RG04_ACTIVE_EVENT_WINDOW: Entry blocked during active fundamental risk window (${fundamentalSection.completenessStatus})`,
    };
  }

  const hasContradiction =
    Boolean(fundamentalSection.contradictionDetected) ||
    fundamentalSection.completenessStatus === 'CONFLICTING_EVIDENCE' ||
    Boolean(
      fundamentalSection.interpretations?.some((item) => item.directionalStance === 'CONFLICTED')
    );

  const hasHeadwind = Boolean(
    fundamentalSection.interpretations?.some((item) => item.directionalStance === 'HEADWIND')
  );

  let throttleMultiplier = 1;
  const conditioningTags: string[] = [
    `FA:${fundamentalSection.completenessStatus}`,
    `ORIGINS:${fundamentalSection.independentOriginCount ?? 0}`,
    `EVENT_PHASE:${phase}`,
  ];
  const extraInvalidations: string[] = [];

  if (phase === 'PRE_EVENT' || phase === 'POST_EVENT') {
    throttleMultiplier *= phase === 'PRE_EVENT' ? 0.55 : 0.7;
    extraInvalidations.push(`Event window throttle (${phase})`);
  }
  if (hasContradiction) {
    throttleMultiplier *= 0.6;
    extraInvalidations.push('Conflicting fundamental evidence throttle (0.6x)');
  } else if (hasHeadwind) {
    throttleMultiplier *= 0.75;
    extraInvalidations.push('Fundamental headwind throttle (0.75x)');
  } else if (
    fundamentalSection.completenessStatus === 'PARTIALLY_COMPLETE' ||
    fundamentalSection.completenessStatus === 'STALE_EVIDENCE' ||
    fundamentalSection.completenessStatus === 'INSUFFICIENT_EVIDENCE'
  ) {
    throttleMultiplier *= 0.85;
    extraInvalidations.push(
      `Incomplete/stale fundamental coverage (${fundamentalSection.completenessStatus})`
    );
  }

  const parsedNetEdge = Number.parseFloat(candidate.expectedNetEdge);
  const adjustedNetEdge =
    Number.isFinite(parsedNetEdge) && throttleMultiplier < 1
      ? (parsedNetEdge * throttleMultiplier).toFixed(4)
      : candidate.expectedNetEdge;

  return {
    blocked: false,
    reason: extraInvalidations.length > 0 ? extraInvalidations.join('; ') : undefined,
    candidate: {
      ...candidate,
      expectedNetEdge: adjustedNetEdge,
      invalidationConditions: [...candidate.invalidationConditions, ...extraInvalidations],
      evidenceReferences: [
        ...candidate.evidenceReferences,
        ...conditioningTags,
        ...(fundamentalSection.observationIds ?? []).slice(0, 3),
      ],
    },
  };
}

export function evaluateStrategyOrchestrator(params: {
  asset: MarketAsset;
  marketState: MarketStateSnapshot;
  portfolioSnapshot: PortfolioRiskSnapshot;
  venue: string;
  candles?: Candle[];
  cooldownUntilMsByStrategy?: Record<string, number>;
  nowMs?: number;
  fundamentalSection?: FundamentalConditioningSection;
}): {
  candidates: TradeCandidate[];
  traces: StrategyEvaluationTrace[];
} {
  const { asset, marketState, portfolioSnapshot, venue } = params;
  const nowMs = params.nowMs ?? Date.now();
  const cooldowns = params.cooldownUntilMsByStrategy ?? {};

  const context: StrategyContext = {
    instrumentId: marketState.instrumentId,
    marketState,
    regime: marketState.regime.current,
    accountState: {
      accountId: 'ATLAS-PAPER-MASTER',
      cashBalanceUsd: portfolioSnapshot.cashBalanceUsd,
      freeMarginUsd: portfolioSnapshot.freeMarginUsd,
      buyingPowerUsd: Math.max(0, portfolioSnapshot.freeMarginUsd * 2),
      marginUsedUsd: portfolioSnapshot.marginUsedUsd,
      currency: 'USD',
    },
    portfolioState: {
      equityUsd: portfolioSnapshot.equityUsd,
      grossNotionalUsd: portfolioSnapshot.grossNotionalUsd,
      netNotionalUsd: portfolioSnapshot.netNotionalUsd,
      grossLeverage: portfolioSnapshot.grossLeverage,
      var99Usd: portfolioSnapshot.var99Usd,
      dailyPnlUsd: portfolioSnapshot.dailyPnlUsd,
      openPositionsCount: portfolioSnapshot.exposuresByClass.length,
    },
    executionConditions: {
      venue,
      estimatedFeeBps: 5.0,
      estimatedSlippageBps: 2.0,
      spreadBps: asset.spreadBps,
      liquidityDepthUsd: Number((asset.price * 12).toFixed(2)),
      exchangeHealthy: marketState.validAndFresh,
    },
    strategyConfig: {
      strategyId: 'ORCHESTRATOR_DEFAULT',
      version: '1.0.0',
      enabled: !marketState.noNewEntry,
      cooldownSec: 15,
      maxPositionNotionalUsd: 500_000,
      defaultStopAtrMult: 1.5,
      defaultTargetAtrMult: 2.5,
      decimals: asset.decimals,
    },
    candles: params.candles,
    mintick: Math.pow(10, -Math.max(1, asset.decimals)),
    fundamentalSection: params.fundamentalSection,
  };

  const candidates: TradeCandidate[] = [];
  const traces: StrategyEvaluationTrace[] = [];

  for (const strat of REGISTERED_ORCHESTRATOR_STRATEGIES) {
    if (marketState.noNewEntry) {
      traces.push({
        strategyId: strat.id,
        version: strat.version,
        eligible: false,
        reason: `NO_NEW_ENTRY (${marketState.quarantineReason ?? 'FEED_QUARANTINED'})`,
        candidate: null,
      });
      continue;
    }

    const cooldownUntil = cooldowns[strat.id] ?? 0;
    if (cooldownUntil > nowMs) {
      traces.push({
        strategyId: strat.id,
        version: strat.version,
        eligible: false,
        reason: `COOLDOWN_ACTIVE (${Math.ceil((cooldownUntil - nowMs) / 1000)}s remaining)`,
        candidate: null,
      });
      continue;
    }

    const cand = strat.evaluate(context);
    if (cand) {
      const conditioned = applyFundamentalConditioning(cand, params.fundamentalSection);
      if (conditioned.blocked || !conditioned.candidate) {
        traces.push({
          strategyId: strat.id,
          version: strat.version,
          eligible: false,
          reason: conditioned.reason ?? 'RG04_ACTIVE_EVENT_WINDOW: Blocked by fundamental risk gate',
          candidate: null,
        });
        continue;
      }

      candidates.push(conditioned.candidate);
      traces.push({
        strategyId: strat.id,
        version: strat.version,
        eligible: true,
        reason: conditioned.reason
          ? `EMITTED ${conditioned.candidate.side} ${conditioned.candidate.entryType} (Net Edge ${conditioned.candidate.expectedNetEdge} · ${conditioned.reason})`
          : `EMITTED ${conditioned.candidate.side} ${conditioned.candidate.entryType} (Net Edge ${conditioned.candidate.expectedNetEdge})`,
        candidate: conditioned.candidate,
      });
    } else {
      traces.push({
        strategyId: strat.id,
        version: strat.version,
        eligible: strat.id !== 'POLICY_NO_TRADE',
        reason:
          strat.id === 'POLICY_NO_TRADE'
            ? 'Abstention / Safety Floor Active'
            : `No setup triggered in ${marketState.regime.current} regime`,
        candidate: null,
      });
    }
  }

  return { candidates, traces };
}

/**
 * ATTR Node: Aggregates realized & unrealized PnL attribution by strategy, regime, and symbol.
 */
export function computePerformanceAttribution(params: {
  fills: PaperFillRecord[];
  positions: PaperPosition[];
  snapshotsBySymbol: Record<string, MarketStateSnapshot>;
  nowIso?: string;
}): PerformanceAttributionSummary {
  const { fills, positions, snapshotsBySymbol } = params;

  const bySymbolMap = new Map<string, PerformanceAttributionRow>();
  const byRegimeMap = new Map<string, PerformanceAttributionRow>();
  const byStrategyMap = new Map<string, PerformanceAttributionRow>();

  const bump = (
    map: Map<string, PerformanceAttributionRow>,
    key: string,
    dimension: PerformanceAttributionRow['dimension'],
    grossDelta: number,
    fee: number,
    slipCost: number,
    isWin: boolean
  ) => {
    const cur = map.get(key) ?? {
      key,
      dimension,
      tradesCount: 0,
      winRatePct: 0,
      grossPnlUsd: 0,
      feesUsd: 0,
      slippageCostUsd: 0,
      netPnlUsd: 0,
      avgHoldingEdgeBps: 0,
      modelHealthFlag: 'CALIBRATED',
    };
    const prevWins = Math.round((cur.winRatePct / 100) * cur.tradesCount);
    const nextCount = cur.tradesCount + 1;
    const nextWins = prevWins + (isWin ? 1 : 0);
    cur.tradesCount = nextCount;
    cur.winRatePct = Number(((nextWins / nextCount) * 100).toFixed(1));
    cur.grossPnlUsd = Number((cur.grossPnlUsd + grossDelta).toFixed(2));
    cur.feesUsd = Number((cur.feesUsd + fee).toFixed(2));
    cur.slippageCostUsd = Number((cur.slippageCostUsd + slipCost).toFixed(2));
    cur.netPnlUsd = Number((cur.grossPnlUsd - cur.feesUsd - cur.slippageCostUsd).toFixed(2));
    cur.modelHealthFlag =
      cur.slippageCostUsd > Math.abs(cur.grossPnlUsd) * 0.35 + 25
        ? 'WATCH_SLIPPAGE'
        : cur.netPnlUsd < -1500
        ? 'RECALIBRATE'
        : 'CALIBRATED';
    map.set(key, cur);
  };

  let totalRealized = 0;
  let totalFees = 0;
  let totalSlippageCost = 0;

  const fin = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  for (const f of fills) {
    const notional = fin(f.notionalUsd);
    const slipBps = fin(f.slippageBps);
    const realizedDelta = fin(f.realizedPnlDeltaUsd);
    const fee = fin(f.feeUsd);
    const slipCost = Number(((notional * slipBps) / 10000).toFixed(2));
    const snap = snapshotsBySymbol[f.symbol];
    const regimeKey = f.regime ?? snap?.regime.current ?? 'UNCLASSIFIED';
    const stratKey =
      f.strategyId ??
      (f.type === 'TWAP'
        ? 'EXEC_ALGO_TWAP'
        : f.type === 'ICEBERG'
        ? 'EXEC_ALGO_ICEBERG'
        : regimeKey === 'TRENDING_UP' || regimeKey === 'TRENDING_DOWN'
        ? 'STRAT_TREND_FOLLOWING'
        : 'STRAT_MEAN_REVERSION');

    totalRealized += realizedDelta;
    totalFees += fee;
    totalSlippageCost += slipCost;

    const isWin = realizedDelta >= 0;
    bump(bySymbolMap, f.symbol, 'SYMBOL', realizedDelta, fee, slipCost, isWin);
    bump(byRegimeMap, regimeKey, 'REGIME', realizedDelta, fee, slipCost, isWin);
    bump(byStrategyMap, stratKey, 'STRATEGY', realizedDelta, fee, slipCost, isWin);
  }

  let totalUnrealized = 0;
  for (const pos of positions) {
    const unrealized = fin(pos.unrealizedPnlUsd);
    const realized = fin(pos.realizedPnlUsd);
    const fees = fin(pos.totalFeesUsd);
    const unrealizedPct = fin(pos.unrealizedPnlPct);
    totalUnrealized += unrealized;
    if (!bySymbolMap.has(pos.symbol)) {
      bySymbolMap.set(pos.symbol, {
        key: pos.symbol,
        dimension: 'SYMBOL',
        tradesCount: 1,
        winRatePct: unrealized >= 0 ? 100 : 0,
        grossPnlUsd: Number((realized + unrealized).toFixed(2)),
        feesUsd: fees,
        slippageCostUsd: 0,
        netPnlUsd: Number((realized + unrealized - fees).toFixed(2)),
        avgHoldingEdgeBps: Number((unrealizedPct * 100).toFixed(1)),
        modelHealthFlag: unrealized < -5000 ? 'RECALIBRATE' : 'CALIBRATED',
      });
    }
  }

  const netAttributedPnlUsd = Number(
    (totalRealized + totalUnrealized - totalFees - totalSlippageCost).toFixed(2)
  );

  const byStrategy = Array.from(byStrategyMap.values());
  const byRegime = Array.from(byRegimeMap.values());
  const bySymbol = Array.from(bySymbolMap.values());

  const alerts = byStrategy.filter((r) => r.modelHealthFlag !== 'CALIBRATED');
  const feedbackToModelValidation =
    alerts.length > 0
      ? `ATTR->ML ALERT: ${alerts.map((a) => `${a.key}=${a.modelHealthFlag}`).join(', ')} — schedule parameter re-calibration`
      : 'ATTR->ML NOMINAL: Execution slippage and regime attribution within calibrated bands';

  return {
    totalRealizedPnlUsd: Number(totalRealized.toFixed(2)),
    totalUnrealizedPnlUsd: Number(totalUnrealized.toFixed(2)),
    totalFeesUsd: Number(totalFees.toFixed(2)),
    estimatedSlippageCostUsd: Number(totalSlippageCost.toFixed(2)),
    netAttributedPnlUsd,
    byStrategy,
    byRegime,
    bySymbol,
    feedbackToModelValidation,
    generatedAtIso: params.nowIso ?? new Date().toISOString(),
  };
}

export interface ProjectedPnLEstimate {
  projected30dUsd: number;
  projected30dPct: number;
  lowBandUsd: number;
  highBandUsd: number;
  effectiveVolPct: number;
  volSource: 'ARATE_ATR' | 'INTRADAY_RANGE';
  historicalWinRatePct: number;
  payoffRatio: number;
  expectancyPerTradePct: number;
  calibrated: boolean;
}

/**
 * Computes a dynamic 30-day Projected PnL estimate for a Strategy Laboratory card
 * from live market volatility (ARATE ATR% or 24h range) and the strategy's historical win rate & R:R parameters.
 */
export function computeStrategyProjectedPnL(params: {
  strategy: ManagedStrategy;
  asset?: MarketAsset;
  liveAtrPct?: number;
}): ProjectedPnLEstimate {
  const { strategy, asset, liveAtrPct } = params;

  const derivedRangeVolPct =
    asset && asset.price > 0
      ? Math.max(0.35, Math.min(12.0, ((asset.high24h - asset.low24h) / asset.price) * 100 * 0.52))
      : 1.35;
  const hasArateAtr = typeof liveAtrPct === 'number' && Number.isFinite(liveAtrPct) && liveAtrPct > 0;
  const effectiveVolPct = Number(
    (hasArateAtr ? Math.max(0.25, Math.min(15.0, liveAtrPct!)) : derivedRangeVolPct).toFixed(2)
  );
  const volSource: ProjectedPnLEstimate['volSource'] = hasArateAtr ? 'ARATE_ATR' : 'INTRADAY_RANGE';

  const calibrated = strategy.winRate > 0;
  const historicalWinRatePct = calibrated ? strategy.winRate : 52.0;
  const p = Math.max(0.05, Math.min(0.95, historicalWinRatePct / 100));

  const slBps = Math.max(10, strategy.parameters.stopLossBps);
  const tpBps = Math.max(15, strategy.parameters.takeProfitBps);
  const rawPayoff = tpBps / slBps;
  const payoffRatio = Number(Math.max(0.5, Math.min(4.5, rawPayoff)).toFixed(2));

  // Archetype sensitivity to realized market volatility
  const archetypeMult =
    strategy.type === 'VOL_ARB'
      ? 1.25
      : strategy.type === 'MOMENTUM'
      ? 1.12
      : strategy.type === 'STAT_ARB'
      ? 1.0
      : strategy.type === 'PREDICTION_ARB'
      ? 0.85
      : 0.92; // MARKET_MAKING tightens under elevated vol

  const rawEdgeUnits = p * payoffRatio - (1 - p);
  const sharpeMod = strategy.sharpe > 0 ? Math.max(0.65, Math.min(1.45, strategy.sharpe / 2.0)) : 0.75;
  const kelly = Math.max(0.05, Math.min(1.0, strategy.parameters.kellyMultiplier));
  const levFactor = Math.max(0.7, Math.min(2.2, Math.sqrt(strategy.parameters.maxLeverage)));

  const perTradeRiskPct = (effectiveVolPct * 0.38) * kelly;
  const expectancyPerTradePct = Number((rawEdgeUnits * perTradeRiskPct * sharpeMod * archetypeMult).toFixed(3));

  // ~14 signal cycles over a 30-day window (paused strategies still show conditional projection)
  const horizonCycles = 14 * levFactor;
  const projected30dPct = Number((expectancyPerTradePct * horizonCycles).toFixed(2));
  const capital = Math.max(1000, strategy.capitalAllocated);
  const projected30dUsd = Math.round(capital * (projected30dPct / 100));

  const sigmaUsd = Math.round(capital * (effectiveVolPct / 100) * Math.sqrt(kelly) * 1.4);
  const lowBandUsd = projected30dUsd - sigmaUsd;
  const highBandUsd = projected30dUsd + sigmaUsd;

  return {
    projected30dUsd,
    projected30dPct,
    lowBandUsd,
    highBandUsd,
    effectiveVolPct,
    volSource,
    historicalWinRatePct,
    payoffRatio,
    expectancyPerTradePct,
    calibrated,
  };
}

