import { describe, it, expect } from 'vitest';
import {
  ChaosDrillResult,
  ProductionReadinessInput,
  evaluateProductionReadiness,
} from './productionValidation';

function makePassingDrills(): ChaosDrillResult[] {
  const now = '2026-11-14T09:00:00.000Z';
  return [
    {
      drillId: 'STALE_FEED_FAILOVER',
      title: 'Stale Feed & Price Collar Quarantine',
      passed: true,
      durationMs: 1.2,
      assertion: 'Price spike > collar quarantined without contaminating canonical quotes.',
      executedAt: now,
    },
    {
      drillId: 'KILL_SWITCH_INTERLOCK',
      title: 'Kill Switch Pre-Trade Veto',
      passed: true,
      durationMs: 0.6,
      assertion: 'Tripped kill switch rejects order submission with KILL_SWITCH_ACTIVE.',
      executedAt: now,
    },
    {
      drillId: 'BROKER_TIMEOUT_HALT',
      title: 'Broker Timeout Guard & Reconciliation Sweep',
      passed: true,
      durationMs: 1.8,
      assertion: 'Uncertain symbol halts routing (423) and reconciliation sweep restores CONNECTED.',
      executedAt: now,
    },
    {
      drillId: 'RATE_LIMIT_BACKPRESSURE',
      title: 'Broker Token-Bucket 429 Backpressure',
      passed: true,
      durationMs: 0.4,
      assertion: 'Zero-token bucket returns 429 RATE_LIMIT_EXHAUSTED cleanly.',
      executedAt: now,
    },
  ];
}

function makeNominalInput(overrides?: Partial<ProductionReadinessInput>): ProductionReadinessInput {
  return {
    firebaseConfigured: true,
    geminiConfigured: true,
    killSwitchActive: false,
    dailyLossBreached: false,
    var99Usd: 57185,
    var99LimitUsd: 75000,
    grossLeverage: 0.15,
    maxGrossLeverage: 4.0,
    connectedFeedsCount: 6,
    totalFeedsCount: 6,
    dataQualityScore: 99.98,
    maxFeaturePsiDrift: 0.14,
    weightsSum: 1.0,
    connectedBrokersCount: 6,
    totalBrokersCount: 6,
    uncertainSymbolsCount: 0,
    openDriftCount: 0,
    unlockedLiveAdaptersCount: 0,
    slo: {
      uptimeSec: 120,
      gatewayP99Ms: 1.8,
      kafkaLagMs: 1.4,
      riskGateMs: 0.28,
      orderFillRatePct: 99.85,
      wsClientsCount: 1,
      http5xxCount: 0,
      rateLimitTokens: 995,
      rateLimitCapacity: 1000,
      throttledRequests: 0,
    },
    chaosDrills: makePassingDrills(),
    ...overrides,
  };
}

describe('productionValidation domain invariants', () => {
  it('returns CERTIFIED_READY with 100% score when all 10 checks and 4 chaos drills pass', () => {
    const report = evaluateProductionReadiness(makeNominalInput());
    expect(report.overallStatus).toBe('CERTIFIED_READY');
    expect(report.readinessScorePct).toBe(100);
    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBe(0);
    expect(report.passedCount).toBe(10);
  });

  it('marks DEGRADED_REVIEW before chaos drills have been executed', () => {
    const report = evaluateProductionReadiness(makeNominalInput({ chaosDrills: [] }));
    expect(report.overallStatus).toBe('DEGRADED_REVIEW');
    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBe(1);
    expect(report.readinessScorePct).toBe(95);
  });

  it('blocks production certification when Kill Switch is tripped or open broker drift exists', () => {
    const report = evaluateProductionReadiness(
      makeNominalInput({
        killSwitchActive: true,
        uncertainSymbolsCount: 1,
        openDriftCount: 1,
      })
    );
    expect(report.overallStatus).toBe('BLOCKED');
    expect(report.failCount).toBe(2);
    const killCheck = report.checks.find((c) => c.id === 'RISK_KILL_SWITCH_ARMED');
    const brokerCheck = report.checks.find((c) => c.id === 'BROKER_ADAPTER_QUORUM');
    expect(killCheck?.status).toBe('FAIL');
    expect(brokerCheck?.status).toBe('FAIL');
  });

  it('blocks when VaR exceeds limit or GUARDED_LIVE_GATED lacks MFA', () => {
    const report = evaluateProductionReadiness(
      makeNominalInput({
        var99Usd: 82000,
        var99LimitUsd: 75000,
        unlockedLiveAdaptersCount: 1,
      })
    );
    expect(report.overallStatus).toBe('BLOCKED');
    expect(report.checks.find((c) => c.id === 'VAR_AND_LEVERAGE_HEADROOM')?.status).toBe('FAIL');
    expect(report.checks.find((c) => c.id === 'LIVE_GATING_MFA_HYGIENE')?.status).toBe('FAIL');
  });

  it('warns when feature store PSI drift rises above 0.25 threshold', () => {
    const report = evaluateProductionReadiness(
      makeNominalInput({
        maxFeaturePsiDrift: 0.31,
      })
    );
    expect(report.overallStatus).toBe('DEGRADED_REVIEW');
    expect(report.checks.find((c) => c.id === 'QUANT_DRIFT_GUARD')?.status).toBe('WARN');
  });

  it('fails closed to BLOCKED when VaR, leverage, data quality, or PSI drift metrics are non-finite or zero-capped', () => {
    const report = evaluateProductionReadiness(
      makeNominalInput({
        var99Usd: Number.NaN,
        dataQualityScore: Number.NaN,
        maxFeaturePsiDrift: Number.NaN,
      })
    );
    expect(report.overallStatus).toBe('BLOCKED');
    expect(report.checks.find((c) => c.id === 'VAR_AND_LEVERAGE_HEADROOM')?.status).toBe('FAIL');
    expect(report.checks.find((c) => c.id === 'WS_MARKET_STREAM')?.status).toBe('FAIL');
    expect(report.checks.find((c) => c.id === 'QUANT_DRIFT_GUARD')?.status).toBe('FAIL');

    const zeroCap = evaluateProductionReadiness(makeNominalInput({ var99LimitUsd: 0 }));
    expect(zeroCap.overallStatus).toBe('BLOCKED');
    expect(zeroCap.checks.find((c) => c.id === 'VAR_AND_LEVERAGE_HEADROOM')?.status).toBe('FAIL');
  });
});
