import { describe, expect, it } from 'vitest';
import {
  assertCausalBarAccess,
  auditForensicBarSeries,
  runForensic15ScenarioSuite,
  runForensicSimulation,
  verifyMultiTimeframeCausality,
  type ForensicQuoteBar,
} from './forensicBacktester.ts';

function makeHourlyBar(
  hourOffset: number,
  open: number,
  high: number,
  low: number,
  close: number,
  spreadPrice = 0.2,
  volume = 1000
): ForensicQuoteBar {
  const startMs = Date.UTC(2026, 10, 16, hourOffset, 0, 0);
  return {
    barStartEpochMs: startMs,
    timeframeDurationMs: 3_600_000,
    dateUtc: new Date(startMs).toISOString(),
    open,
    high,
    low,
    close,
    spreadPrice,
    volume,
  };
}

describe('ATLAS V2.0 Forensic Backtesting Integrity & 15-Scenario Verification Suite', () => {
  it('passes all 15 forensic scenarios and closes DEF-001 through DEF-006', () => {
    const report = runForensic15ScenarioSuite('2026-11-27T08:00:00.000Z');
    expect(report.totalScenarios).toBe(15);
    expect(report.failedCount).toBe(0);
    expect(report.passedCount).toBe(15);
    expect(report.allPassed).toBe(true);

    for (const def of report.defectRegister) {
      expect(def.status).toBe('CLOSED');
    }
  });

  it('produces identical SHA-256 scenario manifests across repeated deterministic executions', () => {
    const run1 = runForensic15ScenarioSuite('2026-11-27T08:00:00.000Z');
    const run2 = runForensic15ScenarioSuite('2026-11-27T08:00:00.000Z');
    expect(run1.scenarios.map((s) => s.manifestSha256)).toEqual(
      run2.scenarios.map((s) => s.manifestSha256)
    );
  });

  it('blocks unclosed look-ahead bar access under causal event clock', () => {
    const bar0Start = Date.UTC(2026, 10, 20, 0, 0, 0);
    const tfMs = 3_600_000;
    const bars = [
      { barStartEpochMs: bar0Start, timeframeDurationMs: tfMs, dateUtc: new Date(bar0Start).toISOString(), open: 100, high: 101, low: 99, close: 100, spreadPrice: 0.1 },
      { barStartEpochMs: bar0Start + tfMs, timeframeDurationMs: tfMs, dateUtc: new Date(bar0Start + tfMs).toISOString(), open: 100, high: 102, low: 99, close: 101, spreadPrice: 0.1 },
    ];
    const clockAtBar0Close = bar0Start + tfMs;
    expect(assertCausalBarAccess(bars, 0, clockAtBar0Close).allowed).toBe(true);
    expect(assertCausalBarAccess(bars, 1, clockAtBar0Close).allowed).toBe(false);
  });

  it('matches independently calculated closed-form net PnL benchmark with spread, slippage, commissions, and Wednesday 3x swap', () => {
    // Independent hand calculation:
    // Entry bar 0 (Tue 2026-11-17 00:00Z, close=100, spread=0.4 -> Ask=100.2). Slippage=10bps of 100 = 0.10 -> Entry=100.30.
    // Qty = 10, Commission=5bps of notional (entry: 10*100.3*0.0005=0.5015).
    // Day 1 bar 1 (Wed 2026-11-18 00:00Z, 3x rollover): dailySwapLong=-1.0 * 10 * 3 = -30.00 swap.
    // Exit at bar 1 close=110, spread=0.4 -> Bid=109.80. End-of-series exit commission = 10*109.8*0.0005 = 0.5490.
    // Gross PnL = (109.80 - 100.30) * 10 = 95.00. Total commissions = 0.5015 + 0.5490 = 1.0505.
    // Expected Net PnL = 95.00 - 1.0505 - 30.00 = 63.9495.
    const tueMs = Date.UTC(2026, 10, 17, 12, 0, 0);
    const wedMs = Date.UTC(2026, 10, 18, 12, 0, 0);
    const bars: ForensicQuoteBar[] = [
      { barStartEpochMs: tueMs, timeframeDurationMs: 86_400_000, dateUtc: new Date(tueMs).toISOString(), open: 100, high: 101, low: 99, close: 100, spreadPrice: 0.4, volume: 5000 },
      { barStartEpochMs: wedMs, timeframeDurationMs: 86_400_000, dateUtc: new Date(wedMs).toISOString(), open: 100, high: 111, low: 99.5, close: 110, spreadPrice: 0.4, volume: 5000 },
    ];
    const sim = runForensicSimulation({
      datasetManifestId: 'BENCHMARK-CLOSED-FORM',
      initialCapitalQuote: 10_000,
      leverage: 5,
      feeSchedule: {
        commissionPerUnitOrBps: 5,
        commissionMode: 'BPS_OF_NOTIONAL',
        slippageBps: 10,
        dailySwapLongQuotePerUnit: -1.0,
        dailySwapShortQuotePerUnit: 0,
      },
      bars,
      signals: [{ signalId: 'BM-1', barIndex: 0, strategyId: 'long_term_hold', side: 'LONG', qty: 10, stopLossPrice: 90, takeProfitPrice: 120 }],
    });
    expect(sim.trades).toHaveLength(1);
    expect(sim.trades[0].entryPrice).toBeCloseTo(100.3, 4);
    expect(sim.trades[0].exitPrice).toBeCloseTo(109.8, 4);
    expect(sim.trades[0].swapCarryQuote).toBeCloseTo(-30.0, 4);
    expect(sim.trades[0].commissionQuote).toBeCloseTo(1.0505, 4);
    expect(sim.trades[0].netPnlQuote).toBeCloseTo(63.9495, 3);
    expect(sim.metrics.finalEquityQuote).toBeCloseTo(10_063.9495, 3);
  });

  it('models execution latency delays, partial fills from volume caps, and order rejections (spread/zero-volume)', () => {
    const bars: ForensicQuoteBar[] = [
      makeHourlyBar(0, 100, 101, 99, 100, 0.2, 1000), // signal emitted bar 0
      makeHourlyBar(1, 102, 106, 101, 105, 0.2, 400), // delayed fill executes here (bar 1 open=102, max 10% vol=40 units)
      makeHourlyBar(2, 105, 106, 104, 105, 5.0, 1000), // spread shock = 476 bps -> rejected if maxAllowedSpreadBps=50
      makeHourlyBar(3, 105, 106, 104, 105, 0.2, 0), // zero volume -> rejected on liquidity exhaustion
    ];
    const sim = runForensicSimulation({
      datasetManifestId: 'EXECUTION-REALISM',
      initialCapitalQuote: 100_000,
      leverage: 5,
      feeSchedule: {
        commissionPerUnitOrBps: 0,
        commissionMode: 'FLAT_PER_UNIT',
        slippageBps: 0,
        dailySwapLongQuotePerUnit: 0,
        dailySwapShortQuotePerUnit: 0,
      },
      executionConstraints: {
        executionLatencyBars: 1,
        maxBarVolumeParticipation: 0.1,
        maxAllowedSpreadBps: 50,
        stopSlippageBps: 20,
      },
      bars,
      signals: [
        // Bar 0 -> delayed 1 bar to Bar 1 open (102 + 0.1 = 102.1), capped from 100 to 40 units (partial fill)
        { signalId: 'SIG-PARTIAL', barIndex: 0, strategyId: 'momentum', side: 'LONG', qty: 100, stopLossPrice: 95, takeProfitPrice: 120 },
        // Bar 1 -> delayed 1 bar to Bar 2 (spread shock 476 bps > 50 bps) -> REJECTED
        { signalId: 'SIG-SPREAD-REJ', barIndex: 1, strategyId: 'momentum', side: 'LONG', qty: 10, stopLossPrice: 95, takeProfitPrice: 120 },
        // Bar 2 -> delayed 1 bar to Bar 3 (volume 0) -> REJECTED
        { signalId: 'SIG-ZERO-VOL', barIndex: 2, strategyId: 'momentum', side: 'LONG', qty: 10, stopLossPrice: 95, takeProfitPrice: 120 },
      ],
    });
    expect(sim.partialFillsCount).toBe(1);
    expect(sim.trades).toHaveLength(1);
    expect(sim.trades[0].entryBarIndex).toBe(1);
    expect(sim.trades[0].latencyBarsApplied).toBe(1);
    expect(sim.trades[0].entryPrice).toBeCloseTo(102.1, 4);
    expect(sim.trades[0].partialFill).toBe(true);
    expect(sim.trades[0].requestedQty).toBe(100);
    expect(sim.trades[0].qty).toBe(40);
    expect(sim.trades[0].fillRatio).toBe(0.4);
    expect(sim.rejectedSignals.some((r) => r.signalId === 'SIG-SPREAD-REJ' && r.reason.includes('SPREAD_LIMIT_EXCEEDED'))).toBe(true);
    expect(sim.rejectedSignals.some((r) => r.signalId === 'SIG-ZERO-VOL' && r.reason.includes('LIQUIDITY_EXHAUSTED'))).toBe(true);
  });

  it('enforces multi-timeframe causality and detects inverted OHLC, duplicates, and survivorship risk', () => {
    const h0Start = Date.UTC(2026, 10, 16, 0, 0, 0);
    const fourHoursMs = 4 * 3_600_000;
    const htfBars = [
      { barStartEpochMs: h0Start, timeframeDurationMs: fourHoursMs, close: 100 },
      { barStartEpochMs: h0Start + fourHoursMs, timeframeDurationMs: fourHoursMs, close: 105 },
    ];
    // At 05:00Z, 4H bar 0 (00:00-04:00) is closed & valid; 4H bar 1 (04:00-08:00) is still open -> blocked
    const ltfClock = h0Start + 5 * 3_600_000;
    expect(verifyMultiTimeframeCausality({ ltfDecisionEpochMs: ltfClock, htfBars, requestedHtfIndex: 0 }).allowed).toBe(true);
    const blocked = verifyMultiTimeframeCausality({ ltfDecisionEpochMs: ltfClock, htfBars, requestedHtfIndex: 1 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.latestClosedHtfIndex).toBe(0);

    const corrupted: ForensicQuoteBar[] = [
      { barStartEpochMs: h0Start, timeframeDurationMs: 3_600_000, dateUtc: '2026-11-16T00:00:00Z', open: 100, high: 98, low: 99, close: 100, spreadPrice: 0.1 },
      { barStartEpochMs: h0Start, timeframeDurationMs: 3_600_000, dateUtc: '2026-11-16T00:00:00Z', open: 100, high: 101, low: 99, close: 100, spreadPrice: 0.1 },
    ];
    const audit = auditForensicBarSeries(corrupted, { datasetIncludesDelisted: false });
    expect(audit.dataIntegrityPassed).toBe(false);
    expect(audit.invertedOhlcBars).toBe(1);
    expect(audit.duplicateTimestamps).toBe(1);
    expect(audit.survivorshipBiasFlag).toBe('UNVERIFIED_UNIVERSE_SURVIVAL_BIAS_RISK');
  });
});
