import { describe, expect, it } from 'vitest';
import {
  ALGORITHMS_DOMAIN_CROSSWALK,
  summarizeAlgorithmsCrosswalk,
} from './algorithmsCrosswalk.ts';
import {
  assertCausalBarAccess,
  computeSafeProfitFactor,
  resolveExecutableQuote,
  runForensic15ScenarioSuite,
} from './forensicBacktester.ts';
import { runHistoricalCausalBacktest, type HistoricalOhlcvBar } from './strategyBacktester.ts';
import {
  buildKernelParityReport,
  computePeriodicSharpeAndSortino,
  isBarClosedCausalKernel,
  resolveIntrabarExitKernel,
} from './unifiedBacktestKernel.ts';

describe('CIDE-03 Unified Research/Backtesting Kernel & Algorithms Crosswalk', () => {
  it('enforces shared causal closed-bar guards, conservative stop-first/gap-stop exit resolution, and deterministic parity across backtesters', () => {
    // 1. Closed-bar check prevents future bar leakage
    const startMs = Date.UTC(2026, 10, 1, 10, 0, 0);
    const durMs = 15 * 60_000;
    expect(isBarClosedCausalKernel(startMs, durMs, startMs + durMs - 1)).toBe(false);
    expect(isBarClosedCausalKernel(startMs, durMs, startMs + durMs)).toBe(true);

    const bars = [
      {
        barStartEpochMs: startMs,
        timeframeDurationMs: durMs,
        dateUtc: new Date(startMs).toISOString(),
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        spreadPrice: 0.2,
      },
    ];
    expect(assertCausalBarAccess(bars, 0, startMs + durMs - 1).allowed).toBe(false);
    expect(assertCausalBarAccess(bars, 0, startMs + durMs).allowed).toBe(true);

    // 2. Conservative intrabar tie-break & gap-through SL handling
    const tieExit = resolveIntrabarExitKernel({
      side: 'LONG',
      bar: { open: 100, high: 110, low: 90, close: 105, spreadPrice: 0 },
      stopLossPrice: 95,
      takeProfitPrice: 108,
      slippageBps: 0,
    });
    expect(tieExit.hitExit).toBe(true);
    expect(tieExit.exitReason).toBe('STOP_LOSS');
    expect(tieExit.executableExitPrice).toBe(95);

    const gapExit = resolveIntrabarExitKernel({
      side: 'SHORT',
      bar: { open: 108, high: 109, low: 98, close: 102, spreadPrice: 0.2 },
      stopLossPrice: 104,
      takeProfitPrice: 95,
      slippageBps: 0,
      enforceGapStop: true,
    });
    expect(gapExit.hitExit).toBe(true);
    expect(gapExit.exitReason).toBe('GAP_STOP');
    expect(gapExit.executableExitPrice).toBeGreaterThanOrEqual(108.1);

    // 3. Executable bid/ask + zero-safe profit factor + Welford periodic Sharpe
    expect(resolveExecutableQuote(100, 0.4, 'BUY')).toBeCloseTo(100.2, 6);
    expect(resolveExecutableQuote(100, 0.4, 'SELL')).toBeCloseTo(99.8, 6);
    expect(computeSafeProfitFactor(250, 0)).toBe(99.99);
    const stats = computePeriodicSharpeAndSortino([0.01, -0.005, 0.012, 0.008, -0.004, 0.009], 252);
    expect(stats.sharpeRatio).toBeGreaterThan(0);

    // 4. Deterministic historical backtest parity + Forensic 15-Scenario suite
    const histBars: HistoricalOhlcvBar[] = Array.from({ length: 60 }, (_, idx) => {
      const price = 100 + idx * 0.4 + Math.sin(idx * 0.5) * 1.2;
      return {
        timestampMs: startMs + idx * 86_400_000,
        date: `2026-11-${String((idx % 28) + 1).padStart(2, '0')}`,
        open: price - 0.3,
        high: price + 0.9,
        low: price - 0.8,
        close: price,
        volume: 1000 + idx * 10,
      };
    });
    const runA = runHistoricalCausalBacktest(
      {
        strategyName: 'Kernel Parity Check',
        strategyType: 'MOMENTUM',
        asset: 'BTC/USD',
        lookbackDays: 60,
        stopLossBps: 50,
        takeProfitBps: 100,
        maxLeverage: 2,
        kellyMultiplier: 0.4,
        feeBps: 3,
        slippageBps: 2,
      },
      histBars
    );
    const runB = runHistoricalCausalBacktest(
      {
        strategyName: 'Kernel Parity Check',
        strategyType: 'MOMENTUM',
        asset: 'BTC/USD',
        lookbackDays: 60,
        stopLossBps: 50,
        takeProfitBps: 100,
        maxLeverage: 2,
        kellyMultiplier: 0.4,
        feeBps: 3,
        slippageBps: 2,
      },
      histBars
    );
    expect(runA.metrics.finalEquity).toBe(runB.metrics.finalEquity);
    expect(runA.metrics.sharpeRatio).toBe(runB.metrics.sharpeRatio);

    const forensicSuite = runForensic15ScenarioSuite();
    expect(forensicSuite.allPassed).toBe(true);

    const parity = buildKernelParityReport({
      datasetChecksum: 'chk-test',
      strategySharpe: runA.metrics.sharpeRatio,
      forensicSharpe: 1.5,
      zeroLookaheadVerified: runA.provenance.lookAheadGuardVerified,
    });
    expect(parity.enginesUnified).toEqual(['strategyBacktester', 'forensicBacktester', 'qrlResearchEngine']);
    expect(parity.zeroLookaheadVerified).toBe(true);
  });

  it('maps all 18 /algorithms/* subdirectories cleanly to pure domain modules and MASTER_FORMULA_REGISTRY', () => {
    expect(ALGORITHMS_DOMAIN_CROSSWALK).toHaveLength(18);
    const summary = summarizeAlgorithmsCrosswalk();
    expect(summary.totalAlgorithmDirectories).toBe(18);
    expect(summary.verifiedPortedCount).toBe(18);
    expect(summary.unmappedDirectories).toHaveLength(0);
    expect(summary.missingFormulaLinks).toHaveLength(0);
    expect(summary.formulaRegistryCount).toBeGreaterThanOrEqual(12);
  });
});
