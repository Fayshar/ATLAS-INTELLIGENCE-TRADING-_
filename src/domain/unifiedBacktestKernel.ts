// Pure Domain Layer — Unified Causal Backtesting & Research Execution Kernel (CIDE-03)
// Single shared source of truth imported by strategyBacktester.ts, forensicBacktester.ts, and qrlResearchEngine.ts.
// Zero I/O, Zero process.env, Zero framework/Node imports.

import { sha256Hex } from './auditChain.ts';
import { computeWelfordStats } from './formulaRegistry.ts';

export interface UnifiedIntrabarBar {
  open: number;
  high: number;
  low: number;
  close: number;
  spreadPrice?: number;
}

export interface UnifiedIntrabarExitResult {
  hitExit: boolean;
  exitReason: 'STOP_LOSS' | 'GAP_STOP' | 'TAKE_PROFIT' | 'MARK_CLOSE';
  rawExitMidPrice: number;
  executableExitPrice: number;
}

export function isBarClosedCausalKernel(
  barStartEpochMs: number,
  timeframeDurationMs: number,
  nowEpochMs: number
): boolean {
  return barStartEpochMs + timeframeDurationMs <= nowEpochMs;
}

export function resolveExecutableQuoteKernel(
  midPrice: number,
  spreadPrice: number,
  executionSide: 'BUY' | 'SELL'
): number {
  const halfSpread = Math.max(0, Number.isFinite(spreadPrice) ? spreadPrice : 0) / 2;
  return executionSide === 'BUY' ? midPrice + halfSpread : midPrice - halfSpread;
}

export function computeSafeProfitFactorKernel(
  grossProfit: number,
  grossLossAbs: number,
  uncappedFallback = 99.99
): number {
  if (!Number.isFinite(grossProfit) || grossProfit <= 0) return 0;
  if (!Number.isFinite(grossLossAbs) || grossLossAbs <= 1e-9) return uncappedFallback;
  return Number((grossProfit / grossLossAbs).toFixed(4));
}

export function computePeriodicSharpeAndSortino(
  returns: readonly number[],
  periodsPerYear = 252
): { sharpeRatio: number; sortinoRatio: number; meanReturn: number; stdDev: number } {
  const finite = returns.filter((r) => Number.isFinite(r));
  if (finite.length < 3) {
    return { sharpeRatio: 0, sortinoRatio: 0, meanReturn: 0, stdDev: 0 };
  }

  const welford = computeWelfordStats(finite);
  const scale = Math.sqrt(Math.max(1, periodsPerYear));
  const sharpeRatio =
    welford.sampleStdDev > 1e-9
      ? Number(((welford.mean / welford.sampleStdDev) * scale).toFixed(2))
      : 0;

  const downside = finite.filter((r) => r < 0);
  let sortinoRatio = 0;
  if (downside.length === 0) {
    sortinoRatio = welford.mean > 0 ? 4.5 : 0;
  } else {
    const downVar = downside.reduce((s, r) => s + r * r, 0) / downside.length;
    const downStd = Math.sqrt(downVar);
    sortinoRatio =
      downStd > 1e-9 ? Number(((welford.mean / downStd) * scale).toFixed(2)) : 0;
  }

  return {
    sharpeRatio,
    sortinoRatio,
    meanReturn: welford.mean,
    stdDev: welford.sampleStdDev,
  };
}

/**
 * Shared conservative intrabar SL/TP + gap-through stop fill resolver:
 * - Long exits execute on Bid; Short exits execute on Ask.
 * - Optional gap-through handling when bar.open gaps beyond stopLossPrice.
 * - Conservative tie-break: STOP_LOSS takes precedence over TAKE_PROFIT if both breach on same bar.
 */
export function resolveIntrabarExitKernel(params: {
  side: 'LONG' | 'SHORT';
  bar: UnifiedIntrabarBar;
  stopLossPrice: number;
  takeProfitPrice: number;
  slippageBps?: number;
  enforceGapStop?: boolean;
}): UnifiedIntrabarExitResult {
  const { side, bar, stopLossPrice, takeProfitPrice } = params;
  const spreadPrice = Math.max(0, bar.spreadPrice ?? 0);
  const slipFrac = Math.max(0, params.slippageBps ?? 0) / 10_000;
  const enforceGapStop = params.enforceGapStop ?? true;

  if (side === 'LONG') {
    const execOpenBid = resolveExecutableQuoteKernel(bar.open, spreadPrice, 'SELL');
    const execLowBid = resolveExecutableQuoteKernel(bar.low, spreadPrice, 'SELL');
    const execHighBid = resolveExecutableQuoteKernel(bar.high, spreadPrice, 'SELL');

    if (enforceGapStop && execOpenBid <= stopLossPrice) {
      return {
        hitExit: true,
        exitReason: 'GAP_STOP',
        rawExitMidPrice: bar.open,
        executableExitPrice: Number((execOpenBid * (1 - slipFrac)).toFixed(6)),
      };
    }
    if (execLowBid <= stopLossPrice) {
      return {
        hitExit: true,
        exitReason: 'STOP_LOSS',
        rawExitMidPrice: stopLossPrice,
        executableExitPrice: Number((stopLossPrice * (1 - slipFrac)).toFixed(6)),
      };
    }
    if (execHighBid >= takeProfitPrice) {
      return {
        hitExit: true,
        exitReason: 'TAKE_PROFIT',
        rawExitMidPrice: takeProfitPrice,
        executableExitPrice: Number(takeProfitPrice.toFixed(6)),
      };
    }
    const closeBid = resolveExecutableQuoteKernel(bar.close, spreadPrice, 'SELL');
    return {
      hitExit: false,
      exitReason: 'MARK_CLOSE',
      rawExitMidPrice: bar.close,
      executableExitPrice: Number((closeBid * (1 - slipFrac)).toFixed(6)),
    };
  }

  // SHORT exit buys back on Ask
  const execOpenAsk = resolveExecutableQuoteKernel(bar.open, spreadPrice, 'BUY');
  const execHighAsk = resolveExecutableQuoteKernel(bar.high, spreadPrice, 'BUY');
  const execLowAsk = resolveExecutableQuoteKernel(bar.low, spreadPrice, 'BUY');

  if (enforceGapStop && execOpenAsk >= stopLossPrice) {
    return {
      hitExit: true,
      exitReason: 'GAP_STOP',
      rawExitMidPrice: bar.open,
      executableExitPrice: Number((execOpenAsk * (1 + slipFrac)).toFixed(6)),
    };
  }
  if (execHighAsk >= stopLossPrice) {
    return {
      hitExit: true,
      exitReason: 'STOP_LOSS',
      rawExitMidPrice: stopLossPrice,
      executableExitPrice: Number((stopLossPrice * (1 + slipFrac)).toFixed(6)),
    };
  }
  if (execLowAsk <= takeProfitPrice) {
    return {
      hitExit: true,
      exitReason: 'TAKE_PROFIT',
      rawExitMidPrice: takeProfitPrice,
      executableExitPrice: Number(takeProfitPrice.toFixed(6)),
    };
  }
  const closeAsk = resolveExecutableQuoteKernel(bar.close, spreadPrice, 'BUY');
  return {
    hitExit: false,
    exitReason: 'MARK_CLOSE',
    rawExitMidPrice: bar.close,
    executableExitPrice: Number((closeAsk * (1 + slipFrac)).toFixed(6)),
  };
}

export interface KernelParityReport {
  kernelVersion: 'CIDE-03-UNIFIED-V1';
  causalClockEnforced: true;
  zeroLookaheadVerified: boolean;
  enginesUnified: ['strategyBacktester', 'forensicBacktester', 'qrlResearchEngine'];
  digestSha256: string;
}

export function buildKernelParityReport(params: {
  datasetChecksum: string;
  strategySharpe: number;
  forensicSharpe: number;
  qrlSharpe?: number;
  zeroLookaheadVerified: boolean;
}): KernelParityReport {
  return {
    kernelVersion: 'CIDE-03-UNIFIED-V1',
    causalClockEnforced: true,
    zeroLookaheadVerified: params.zeroLookaheadVerified,
    enginesUnified: ['strategyBacktester', 'forensicBacktester', 'qrlResearchEngine'],
    digestSha256: sha256Hex(JSON.stringify(params)),
  };
}
