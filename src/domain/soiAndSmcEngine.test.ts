import { describe, expect, it } from 'vitest';
import type { Candle } from '../types/atlas.ts';
import {
  analyzeSessionOpeningIntelligence,
  computeExactTwoSidedBinomialPValue,
  evaluateSoiSessionRelations,
  resolveSessionCalendar,
  runSoiWalkForwardReplay,
} from './soiEngine.ts';
import {
  evaluateSmcMarketStructure,
  evaluateTwoCloseBreakout,
} from './smcStructureEngine.ts';
import { buildSoiCommandCentreViewModel } from './soiPresenter.ts';

function makeUtcCandles(params: {
  startUtcMs: number;
  count: number;
  stepMs: number;
  startPrice?: number;
  drift?: number;
  spreadWiggle?: number;
  skipIndices?: number[];
}): Candle[] {
  const {
    startUtcMs,
    count,
    stepMs,
    startPrice = 100,
    drift = 0.25,
    spreadWiggle = 0.6,
    skipIndices = [],
  } = params;
  const skipSet = new Set(skipIndices);
  const out: Candle[] = [];
  let price = startPrice;

  for (let i = 0; i < count; i++) {
    const open = Number(price.toFixed(4));
    const delta = i % 4 === 1 ? -drift * 0.4 : drift;
    const close = Number((open + delta).toFixed(4));
    const high = Number((Math.max(open, close) + spreadWiggle).toFixed(4));
    const low = Number((Math.min(open, close) - spreadWiggle * 0.8).toFixed(4));
    price = close;
    if (skipSet.has(i)) continue;
    out.push({
      time: new Date(startUtcMs + i * stepMs).toISOString(),
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 5) * 200,
    });
  }
  return out;
}

describe('ATLAS Session Opening Intelligence (SOI) Engine v1.0 & SMC Structure Suite', () => {
  it('resolves DST transitions across New York, London, Sydney and keeps Kampala fixed at UTC+3', () => {
    // 2026-03-08: US Spring Forward (14:00 UTC -> NY shifts 09:00 EST -> 10:00 EDT)
    const preUsDst = resolveSessionCalendar({
      utcMs: Date.UTC(2026, 2, 6, 14, 0, 0),
      convention: 'FX_OTC_SESSION',
      primarySession: 'NEW_YORK',
    });
    const postUsDst = resolveSessionCalendar({
      utcMs: Date.UTC(2026, 2, 9, 14, 0, 0),
      convention: 'FX_OTC_SESSION',
      primarySession: 'NEW_YORK',
    });

    const nyPre = preUsDst.worldClocks.find((c) => c.sessionId === 'NEW_YORK')!;
    const nyPost = postUsDst.worldClocks.find((c) => c.sessionId === 'NEW_YORK')!;
    const klaPre = preUsDst.worldClocks.find((c) => c.sessionId === 'KAMPALA')!;
    const klaPost = postUsDst.worldClocks.find((c) => c.sessionId === 'KAMPALA')!;

    expect(nyPre.utcOffsetMinutes).toBe(-300);
    expect(nyPre.isDstActive).toBe(false);
    expect(nyPost.utcOffsetMinutes).toBe(-240);
    expect(nyPost.isDstActive).toBe(true);
    expect(klaPre.utcOffsetMinutes).toBe(180);
    expect(klaPost.utcOffsetMinutes).toBe(180);

    // 2026-03-29: UK Spring Forward (London shifts UTC+0 -> UTC+1 BST)
    const preUkDst = resolveSessionCalendar({
      utcMs: Date.UTC(2026, 2, 27, 9, 0, 0),
      convention: 'FX_OTC_SESSION',
      primarySession: 'LONDON',
    });
    const postUkDst = resolveSessionCalendar({
      utcMs: Date.UTC(2026, 2, 30, 9, 0, 0),
      convention: 'FX_OTC_SESSION',
      primarySession: 'LONDON',
    });
    expect(preUkDst.worldClocks.find((c) => c.sessionId === 'LONDON')!.utcOffsetMinutes).toBe(0);
    expect(postUkDst.worldClocks.find((c) => c.sessionId === 'LONDON')!.utcOffsetMinutes).toBe(60);

    // 2026-04-05: Sydney Fall Back (AEDT +11 -> AEST +10)
    const preSyd = resolveSessionCalendar({
      utcMs: Date.UTC(2026, 3, 2, 2, 0, 0),
      convention: 'EXCHANGE_CASH_HOURS',
      primarySession: 'SYDNEY',
    });
    const postSyd = resolveSessionCalendar({
      utcMs: Date.UTC(2026, 3, 6, 2, 0, 0),
      convention: 'EXCHANGE_CASH_HOURS',
      primarySession: 'SYDNEY',
    });
    expect(preSyd.worldClocks.find((c) => c.sessionId === 'SYDNEY')!.utcOffsetMinutes).toBe(660);
    expect(postSyd.worldClocks.find((c) => c.sessionId === 'SYDNEY')!.utcOffsetMinutes).toBe(600);
  });

  it('distinguishes FX_OTC_SESSION (08:00 NY) from EXCHANGE_CASH_HOURS (09:30 NY) and handles Holidays, Weekends & Overlaps', () => {
    // 2026-03-10 12:35 UTC = 08:35 EDT in New York -> Open in FX_OTC_SESSION, PRE_OPEN in EXCHANGE_CASH_HOURS
    const checkMs = Date.UTC(2026, 2, 10, 12, 35, 0);
    const baseCandles = makeUtcCandles({
      startUtcMs: checkMs - 40 * 15 * 60_000,
      count: 41,
      stepMs: 15 * 60_000,
    });

    const fxSoi = analyzeSessionOpeningIntelligence({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: baseCandles,
      utcMs: checkMs,
      lastCandleServerTimeMs: checkMs,
      convention: 'FX_OTC_SESSION',
      primarySession: 'NEW_YORK',
    });
    const cashSoi = analyzeSessionOpeningIntelligence({
      symbol: 'SPY',
      assetClass: 'Equities',
      timeframe: '15M',
      candles: baseCandles,
      utcMs: checkMs,
      lastCandleServerTimeMs: checkMs,
      convention: 'EXCHANGE_CASH_HOURS',
      primarySession: 'NEW_YORK',
    });

    // At 12:35 UTC = 12:35 GMT (London Active) + 08:35 EDT (NY Active FX) => OVERLAP!
    expect(fxSoi.sessionStateMachine.state).toBe('OVERLAP');
    expect(fxSoi.sessionStateMachine.activeOverlaps).toContain('LONDON');
    expect(fxSoi.sessionStateMachine.activeOverlaps).toContain('NEW_YORK');

    // At 12:35 UTC = 08:35 EDT < 09:30 Cash Open -> Equities CASH is CLOSED/PRE_OPEN waiting for 09:30
    expect(cashSoi.sessionStateMachine.state).toBe('CLOSED');

    // Configured Broker Holiday overrides to CLOSED with BROKER_HOLIDAY
    const holidaySoi = analyzeSessionOpeningIntelligence({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: baseCandles,
      utcMs: checkMs,
      lastCandleServerTimeMs: checkMs,
      convention: 'FX_OTC_SESSION',
      primarySession: 'NEW_YORK',
      brokerCalendar: {
        brokerId: 'EXNESS',
        holidaysIsoDates: ['2026-03-10'],
      },
    });
    expect(holidaySoi.sessionStateMachine.state).toBe('CLOSED');
    expect(holidaySoi.sessionStateMachine.reasonCode).toBe('BROKER_HOLIDAY');

    // Saturday Weekend check
    const saturdayMs = Date.UTC(2026, 2, 14, 14, 0, 0);
    const weekendSoi = analyzeSessionOpeningIntelligence({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: baseCandles,
      utcMs: saturdayMs,
      lastCandleServerTimeMs: saturdayMs,
      convention: 'FX_OTC_SESSION',
      primarySession: 'NEW_YORK',
    });
    expect(weekendSoi.sessionStateMachine.state).toBe('CLOSED');
    expect(weekendSoi.sessionStateMachine.reasonCode).toBe('WEEKEND');
  });

  it('audits missing bars without fabrication, enforces clock-drift failure, incomplete OR neutrality, spread spike gating, and L2 unavailability', () => {
    const nowMs = Date.UTC(2026, 2, 10, 15, 0, 0); // Active NY session
    // Skip indices 18, 19, 20 to verify zero bar fabrication & missing-bar warning
    const gappedCandles = makeUtcCandles({
      startUtcMs: nowMs - 39 * 15 * 60_000,
      count: 40,
      stepMs: 15 * 60_000,
      skipIndices: [18, 19, 20],
    });
    // Include an exact duplicate candle to verify SHA-256 deduplication
    const withDuplicate = [...gappedCandles, gappedCandles[gappedCandles.length - 1]];

    const gappedSoi = analyzeSessionOpeningIntelligence({
      symbol: 'GBP/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: withDuplicate,
      utcMs: nowMs,
      lastCandleServerTimeMs: nowMs,
      orderBook: null, // No L2 depth
      centralizedVolumeAvailable: false,
    });

    expect(gappedSoi.dataQuality.duplicateBarsDropped).toBe(1);
    expect(gappedSoi.dataQuality.missingBarsCount).toBe(3);
    expect(gappedSoi.dataQuality.completenessRatio).toBeLessThan(1);
    expect(gappedSoi.dataQuality.warnings.some((w) => w.startsWith('MISSING_BARS_DETECTED'))).toBe(true);
    expect(gappedSoi.liquidity.bookDepthAvailable).toBe(false);
    expect(gappedSoi.dataQuality.unavailableFields).toContain('book_depth');
    expect(gappedSoi.dataQuality.unavailableFields).toContain('centralized_exchange_volume');

    // Clock Drift > +5s ahead of UTC -> isHealthy: false & INSUFFICIENT_DATA
    const cleanCandles = makeUtcCandles({
      startUtcMs: nowMs - 39 * 15 * 60_000,
      count: 40,
      stepMs: 15 * 60_000,
    });
    const driftSoi = analyzeSessionOpeningIntelligence({
      symbol: 'GBP/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: cleanCandles,
      utcMs: nowMs,
      lastCandleServerTimeMs: nowMs + 12_000,
    });
    expect(driftSoi.dataQuality.isHealthy).toBe(false);
    expect(driftSoi.dataQuality.warnings.some((w) => w.startsWith('CLOCK_DRIFT_AHEAD_OF_UTC'))).toBe(true);
    expect(driftSoi.hypothesis).toBe('INSUFFICIENT_DATA');

    // Incomplete Opening Range (NY at 08:15 EDT = 12:15 UTC during 30m OR)
    const orInProgressMs = Date.UTC(2026, 2, 10, 12, 15, 0);
    const orCandles = makeUtcCandles({
      startUtcMs: orInProgressMs - 25 * 15 * 60_000,
      count: 26,
      stepMs: 15 * 60_000,
    });
    const incompleteOrSoi = analyzeSessionOpeningIntelligence({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: orCandles,
      utcMs: orInProgressMs,
      lastCandleServerTimeMs: orInProgressMs,
      convention: 'FX_OTC_SESSION',
      primarySession: 'NEW_YORK',
      openingRangeMinutes: 30,
    });
    expect(incompleteOrSoi.openingRange.isComplete).toBe(false);
    expect(incompleteOrSoi.hypothesis).toBe('NEUTRAL');
    expect(incompleteOrSoi.uncertainty).toBeGreaterThanOrEqual(0.75);

    // Abnormal Spread Spike (4.5x baseline median -> directional suppression + high uncertainty)
    const spreadSpikeSoi = analyzeSessionOpeningIntelligence({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles: cleanCandles,
      utcMs: nowMs,
      lastCandleServerTimeMs: nowMs,
      currentSpreadBps: 9.0,
      spreadHistoryBps: [1.8, 2.0, 2.1, 1.9, 2.0, 2.2, 1.9, 2.0],
    });
    expect(spreadSpikeSoi.liquidity.abnormalSpreadSpike).toBe(true);
    expect(spreadSpikeSoi.liquidity.anomalies.some((a) => a.startsWith('ABNORMAL_SPREAD_SPIKE'))).toBe(true);
    expect(spreadSpikeSoi.hypothesis).toBe('NEUTRAL');
    expect(spreadSpikeSoi.uncertainty).toBeGreaterThanOrEqual(0.85);
    expect(spreadSpikeSoi.executionPermission).toBe('NONE_READ_ONLY_INTELLIGENCE');
    expect(spreadSpikeSoi.liveTradingEnabled).toBe(false);
  });

  it('evaluates SMC Two-Close Breakout vs Liquidity Trap, Protected Swings, RJB, and 5-Box OB Checklist', () => {
    const level = 105;
    const trapBars: Candle[] = [
      { time: '2026-03-10T10:00:00Z', open: 101, high: 103, low: 100.5, close: 102.5, volume: 900 },
      // Wicked above 105, closed back inside
      { time: '2026-03-10T10:15:00Z', open: 102.5, high: 106.2, low: 102, close: 104.2, volume: 1600 },
    ];
    expect(
      evaluateTwoCloseBreakout({
        candles: trapBars,
        boundaryPrice: level,
        direction: 'ABOVE',
        levelLabel: 'EQH',
      }).status
    ).toBe('TRAP_STOP_RUN');

    const singleCloseBars: Candle[] = [
      ...trapBars.slice(0, 1),
      { time: '2026-03-10T10:15:00Z', open: 103, high: 106.0, low: 102.8, close: 105.6, volume: 1500 },
    ];
    expect(
      evaluateTwoCloseBreakout({
        candles: singleCloseBars,
        boundaryPrice: level,
        direction: 'ABOVE',
        levelLabel: 'EQH',
      }).status
    ).toBe('UNRESOLVED_INTRABAR');

    const twoCloseBars: Candle[] = [
      ...singleCloseBars,
      { time: '2026-03-10T10:30:00Z', open: 105.6, high: 107.4, low: 105.2, close: 107.0, volume: 1700 },
    ];
    expect(
      evaluateTwoCloseBreakout({
        candles: twoCloseBars,
        boundaryPrice: level,
        direction: 'ABOVE',
        levelLabel: 'EQH',
      }).status
    ).toBe('CONFIRMED_TWO_CLOSE_BREAKOUT');

    // Construct structural sequence: swing high @105 (idx 3), pullback to 98 (idx 7), rally closing above 105 -> promotes Protected Low 98
    const structCandles: Candle[] = [];
    const baseMs = Date.UTC(2026, 2, 10, 8, 0, 0);
    const closes = [100, 102, 104, 105, 103, 101, 99.5, 98, 100.5, 103, 106.5, 108, 107, 109];
    for (let i = 0; i < closes.length; i++) {
      const c = closes[i];
      const o = i === 0 ? 99 : closes[i - 1];
      structCandles.push({
        time: new Date(baseMs + i * 900_000).toISOString(),
        open: o,
        high: Math.max(o, c) + (i === 3 ? 0.5 : 0.4),
        low: Math.min(o, c) - (i === 7 ? 0.3 : 0.2),
        close: c,
        volume: i === 10 ? 2800 : 1100,
      });
    }

    const smc = evaluateSmcMarketStructure({
      symbol: 'EUR/USD',
      timeframe: '15M',
      candles: structCandles,
      higherTimeframeBias: 'BULLISH',
    });

    expect(smc.structuralBias).toBe('BULLISH');
    expect(smc.protectedLow).not.toBeNull();
    expect(smc.protectedLow!.broken).toBe(false);
    expect(smc.structureEvents.some((e) => e.eventType === 'BOS_BULLISH' || e.eventType === 'CHOCH_BULLISH')).toBe(true);
    expect(smc.preTradeWorkflow).toHaveLength(5);
    expect(smc.criticalFactCheckNotes.length).toBeGreaterThanOrEqual(2);

    const viewModel = buildSoiCommandCentreViewModel(
      analyzeSessionOpeningIntelligence({
        symbol: 'EUR/USD',
        timeframe: '15M',
        candles: structCandles,
        utcMs: baseMs + structCandles.length * 900_000,
      })
    );
    expect(viewModel.executionPermission).toBe('NONE_READ_ONLY_INTELLIGENCE');
    expect(viewModel.liveTradingEnabled).toBe(false);
  });

  it('produces 100% deterministic SHA-256 causal walk-forward replay digest and gates sparse OOS binomial statistics strictly', () => {
    const startMs = Date.UTC(2026, 2, 10, 8, 0, 0);
    const candles = makeUtcCandles({
      startUtcMs: startMs,
      count: 60,
      stepMs: 15 * 60_000,
      startPrice: 1.08,
      drift: 0.0005,
      spreadWiggle: 0.0008,
    });

    const r1 = runSoiWalkForwardReplay({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles,
      convention: 'FX_OTC_SESSION',
      primarySession: 'LONDON',
    });
    const r2 = runSoiWalkForwardReplay({
      symbol: 'EUR/USD',
      assetClass: 'Forex',
      timeframe: '15M',
      candles,
      convention: 'FX_OTC_SESSION',
      primarySession: 'LONDON',
    });

    expect(r1.causalInvariantVerified).toBe(true);
    expect(r1.stepsRecorded).toBeGreaterThan(20);
    expect(r1.replayDigest).toBe(r2.replayDigest);
    expect(r1.finalSnapshot.outputHash).toBe(r2.finalSnapshot.outputHash);

    // Sparse cross-session sample (n=8 < 10) must NOT claim statistical significance
    const sparse = evaluateSoiSessionRelations({
      candles: [],
      sessionPairs: [
        {
          relationType: 'TOKYO_TO_LONDON',
          label: 'Sparse Sample',
          outcomes: [true, true, true, true, true, true, true, true],
        },
        {
          relationType: 'LONDON_TO_NEW_YORK',
          label: 'Strong Chronological 70/30 Consistent Edge',
          outcomes: [
            true, true, true, false, true, true, true, true, true, true, true, true, true, false,
            true, true, true, true, true, true,
          ],
        },
      ],
    });

    expect(sparse[0].statisticallySignificant).toBe(false);
    expect(sparse[0].gatingReason).toContain('SPARSE_TOTAL_SAMPLE');

    // Strong chronological sample (20 trials, 18 wins, train & OOS both >= 50%)
    const pVal = computeExactTwoSidedBinomialPValue(18, 20);
    expect(pVal).toBeLessThan(0.01);
    expect(sparse[1].trainCount).toBe(14);
    expect(sparse[1].oosCount).toBe(6);
    expect(sparse[1].regimeConsistent).toBe(true);
    expect(sparse[1].statisticallySignificant).toBe(true);
  });
});
