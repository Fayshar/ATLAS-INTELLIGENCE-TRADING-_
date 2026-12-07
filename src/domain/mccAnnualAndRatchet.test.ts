import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
  evaluateAnnualTargetAndAtrRatchet,
} from './mccTelemetry.ts';

describe('evaluateAnnualTargetAndAtrRatchet (Master Screen Objective & ATR Ratchet)', () => {
  it('defaults to >= $0.01/min ($14.40/day, $5,256/yr) net profit target with Paper/Shadow lock and zero Martingale', () => {
    const res = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: 2628,
      recentDayNetUsd: 7.2,
      recentDayFillsCount: 2,
      unrealizedPnlUsd: 5,
      equityUsd: 100000,
      initialCapitalUsd: 100000,
      fxUsdUgxRate: 3720,
      calibrationGatePassed: true,
      atr14: 120,
      liveTradingEnabled: false,
    });

    expect(DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.minTargetUsdPerMinute).toBe(0.01);
    expect(DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.stretchTargetUsdPerMinute).toBe(0.02);
    expect(DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.minAnnualTargetUsd).toBe(5256);
    expect(DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.stretchAnnualTargetUsd).toBe(10512);

    expect(res.annualProfitObjective.minTargetUsdPerMinute).toBe(0.01);
    expect(res.annualProfitObjective.minDailyTargetUsd).toBe(14.4);
    expect(res.annualProfitObjective.minAnnualTargetUsd).toBe(5256);
    expect(res.annualProfitObjective.stretchAnnualTargetUsd).toBe(10512);
    expect(res.annualProfitObjective.observedUsdPerMinute).toBeCloseTo(0.005, 4);
    expect(res.annualProfitObjective.observedWindowLabel).toBe('24H_PACE');
    expect(res.annualProfitObjective.perMinuteProgressPct).toBeCloseTo(50, 1);
    expect(res.annualProfitObjective.progressToMinPct).toBeCloseTo(50, 1);
    expect(res.annualProfitObjective.status).toBe('ON_TRACK_PAPER');
    expect(res.annualProfitObjective.liveTradingEnabled).toBe(false);
    expect(res.annualProfitObjective.martingaleBlocked).toBe(true);
    expect(res.annualProfitObjective.subHourlyChurnBlocked).toBe(true);
  });

  it('transitions status truthfully across TARGET_MET_PAPER, CALIBRATION_WITHHELD, and DRAWDOWN_GUARD', () => {
    const met = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: 100,
      recentHourNetUsd: 0.72, // $0.012/min >= $0.01/min target
      recentHourFillsCount: 1,
      unrealizedPnlUsd: 0,
      equityUsd: 100000,
      initialCapitalUsd: 100000,
      fxUsdUgxRate: 3700,
      calibrationGatePassed: true,
      atr14: 50,
      liveTradingEnabled: false,
    });
    expect(met.annualProfitObjective.status).toBe('TARGET_MET_PAPER');
    expect(met.annualProfitObjective.observedWindowLabel).toBe('1H_PACE');
    expect(met.annualProfitObjective.perMinuteProgressPct).toBeCloseTo(120, 1);

    const withheld = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: 0,
      unrealizedPnlUsd: 0,
      equityUsd: 100000,
      initialCapitalUsd: 100000,
      fxUsdUgxRate: 3700,
      calibrationGatePassed: false,
      atr14: 50,
      liveTradingEnabled: false,
    });
    expect(withheld.annualProfitObjective.status).toBe('CALIBRATION_WITHHELD');

    const drawdown = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: -25,
      unrealizedPnlUsd: -10, // total -35 < -28.80 stretchDailyTargetUsd
      equityUsd: 99965,
      initialCapitalUsd: 100000,
      fxUsdUgxRate: 3700,
      calibrationGatePassed: true,
      atr14: 50,
      liveTradingEnabled: false,
    });
    expect(drawdown.annualProfitObjective.status).toBe('DRAWDOWN_GUARD');
  });

  it('normalizes ATR Ratchet Lock states in R-multiples rather than fixed dollar amounts', () => {
    // 1.5x ATR * quantity = 1R risk unit: ATR=100, qty=1 => 1R = $150
    const confirming = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: 0,
      unrealizedPnlUsd: 120, // 0.8R
      equityUsd: 10000,
      initialCapitalUsd: 10000,
      fxUsdUgxRate: 3720,
      calibrationGatePassed: true,
      atr14: 100,
      openPosition: {
        symbol: 'BTC/USD',
        quantity: 1,
        entryPrice: 80000,
        markPrice: 80120,
        unrealizedPnlUsd: 120,
      },
      liveTradingEnabled: false,
    });
    expect(confirming.atrRatchetLock.atrRiskUnitUsd).toBe(150);
    expect(confirming.atrRatchetLock.openGainR).toBeCloseTo(0.8, 3);
    expect(confirming.atrRatchetLock.state).toBe('RATCHET_CONFIRMING');
    expect(confirming.atrRatchetLock.lockedFloorR).toBe(0);

    const armed = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: 0,
      unrealizedPnlUsd: 165, // 1.1R
      equityUsd: 10000,
      initialCapitalUsd: 10000,
      fxUsdUgxRate: 3720,
      calibrationGatePassed: true,
      atr14: 100,
      openPosition: {
        symbol: 'BTC/USD',
        quantity: 1,
        entryPrice: 80000,
        markPrice: 80165,
        unrealizedPnlUsd: 165,
      },
      liveTradingEnabled: false,
    });
    expect(armed.atrRatchetLock.state).toBe('RATCHET_ARMED_BREAKEVEN');
    expect(armed.atrRatchetLock.lockedFloorR).toBe(0.1);

    const trailing = evaluateAnnualTargetAndAtrRatchet({
      realizedNetYtdUsd: 0,
      unrealizedPnlUsd: 300, // 2.0R -> locked floor 1.5R
      equityUsd: 10000,
      initialCapitalUsd: 10000,
      fxUsdUgxRate: 3720,
      calibrationGatePassed: true,
      atr14: 100,
      openPosition: {
        symbol: 'BTC/USD',
        quantity: 1,
        entryPrice: 80000,
        markPrice: 80300,
        unrealizedPnlUsd: 300,
      },
      liveTradingEnabled: false,
    });
    expect(trailing.atrRatchetLock.state).toBe('RATCHET_TRAILING_LOCKED');
    expect(trailing.atrRatchetLock.lockedFloorR).toBe(1.5);

    const fixedStop = evaluateAnnualTargetAndAtrRatchet({
      config: { trailMode: 'FIXED_STOP' },
      realizedNetYtdUsd: 0,
      unrealizedPnlUsd: 300,
      equityUsd: 10000,
      initialCapitalUsd: 10000,
      fxUsdUgxRate: 3720,
      calibrationGatePassed: true,
      atr14: 100,
      openPosition: {
        symbol: 'BTC/USD',
        quantity: 1,
        entryPrice: 80000,
        markPrice: 80300,
        unrealizedPnlUsd: 300,
      },
      liveTradingEnabled: false,
    });
    expect(fixedStop.atrRatchetLock.mode).toBe('FIXED_STOP');
    expect(fixedStop.atrRatchetLock.state).toBe('RATCHET_INACTIVE');
  });
});
