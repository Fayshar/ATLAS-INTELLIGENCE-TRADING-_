import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext';
import { SmsMonitoringDashboard } from '../components/SmsMonitoringDashboard';
import { SagaSequenceSimulator } from '../components/SagaSequenceSimulator';
import { SAGA_SEQUENCE_STEPS } from '../data/mockInstrumentData';
import {
  createRiskReservation,
  transitionRiskReservation,
} from './orderLifecycleFsm';
import { evaluateStrategyMonitoringReport } from './smsMonitor';
import {
  createInitialPhase3DurableState,
  evaluateEarnedAutonomyPromotion,
  evaluateReleaseGatesAtoF,
} from './phase3Readiness';
import type { StatisticalValidationReport } from './tradingIntelligence';

const SAMPLE_VALIDATION_REPORT: StatisticalValidationReport = {
  reportId: 'VAL-TEST-01',
  strategyId: 'STRAT-SMS-VERIFIED',
  instrumentSymbol: 'BTC/USD',
  status: 'PASSED',
  verdict: 'PASSED',
  sampleSize: 120,
  tStatistic: 3.12,
  pValue: 0.002,
  rawSharpe: 1.52,
  unannualizedSharpe: 0.095,
  deflatedSharpe: 0.96,
  cscvPbo: 0.14,
  oosDegradationRatio: 0.88,
  brierScore: 0.17,
  logLoss: 0.51,
  ece: 0.022,
  psi: 0.04,
  psiStatus: 'NOMINAL',
  calibrationBins: [],
  passedStatisticalGate: true,
  failureReasons: [],
  createdAtIso: '2026-11-30T12:00:00.000Z',
};

describe('Spec 11 (SMS Evidence Honesty) & Spec 14 (Saga / RiskReservation) Audit Suite', () => {
  it('never substitutes PSI=0.000 or emits HEALTHY_VERIFIED/CONTINUE without ValidationReport & valid sample', () => {
    const unverifiedPaper = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-SMS-BTCUSD',
      strategyName: 'BTC/USD Sleeve',
      symbol: 'BTC/USD',
      assetClass: 'CRYPTOCURRENCY',
      lifecycleStatus: 'PAPER_TRADING',
      tradeSampleCount: 0,
      validationReport: null,
      utcMs: Date.UTC(2026, 10, 30, 12, 0, 0),
    });

    expect(unverifiedPaper.psi).toBeNull();
    expect(unverifiedPaper.psiState).toBe('REFERENCE_MISSING');
    expect(unverifiedPaper.healthStatus).toBe('UNVERIFIED');
    expect(unverifiedPaper.evidenceStatus).toBe('UNVERIFIED_EVIDENCE');
    expect(unverifiedPaper.recommendation).toBe('REVALIDATE');
    expect(unverifiedPaper.executionAuthority).toBe('REVALIDATION_REQUIRED');

    const statDet = unverifiedPaper.driftDetectors.find((d) => d.detector === 'STATISTICAL')!;
    expect(statDet.metricValue).toBeNull();
    expect(statDet.severity).toBe('NOT_COMPUTED');
    expect(statDet.computationState).toBe('DRIFT_NOT_COMPUTED');

    const conceptDet = unverifiedPaper.driftDetectors.find((d) => d.detector === 'CONCEPT')!;
    expect(conceptDet.metricValue).toBeNull();
    expect(conceptDet.severity).toBe('NOT_COMPUTED');
    expect(conceptDet.computationState).toBe('INSUFFICIENT_SAMPLE');

    const execDet = unverifiedPaper.driftDetectors.find((d) => d.detector === 'EXECUTION')!;
    expect(execDet.metricValue).toBeNull();
    expect(execDet.severity).toBe('NOT_COMPUTED');
  });

  it('distinguishes INSUFFICIENT_SAMPLE PSI (<10 returns) and allows HEALTHY_VERIFIED only when fully validated', () => {
    const shortSample = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-SMS-SHORT',
      strategyName: 'Short Sample',
      symbol: 'BTC/USD',
      assetClass: 'CRYPTOCURRENCY',
      lifecycleStatus: 'PAPER_TRADING',
      realizedSharpe: 1.4,
      expectedSharpe: 1.45,
      winRatePct: 55,
      maxDrawdownPct: 2.1,
      recentSlippageBps: 1.9,
      tradeSampleCount: 35,
      dataStaleMs: 250,
      validationReport: SAMPLE_VALIDATION_REPORT,
      baselineReturns: [0.01, -0.005, 0.004],
      liveReturns: [0.01, 0.002],
      utcMs: Date.UTC(2026, 10, 30, 12, 0, 0),
    });

    expect(shortSample.psi).toBeNull();
    expect(shortSample.psiState).toBe('INSUFFICIENT_SAMPLE');
    expect(shortSample.healthStatus).toBe('HEALTHY_PROVISIONAL');
    expect(shortSample.recommendation).toBe('INCREASE_MONITORING');

    const baseline = [
      0.01, -0.004, 0.006, 0.008, -0.003, 0.005, 0.009, -0.002, 0.004, 0.007, 0.003, -0.001,
      0.011, -0.005, 0.005, 0.007, -0.002, 0.006, 0.008, -0.001, 0.004, 0.006, 0.002, -0.002,
    ];
    const live = [...baseline];
    const verified = evaluateStrategyMonitoringReport({
      strategyId: 'STRAT-SMS-VERIFIED',
      strategyName: 'Verified Sleeve',
      symbol: 'BTC/USD',
      assetClass: 'CRYPTOCURRENCY',
      lifecycleStatus: 'PAPER_TRADING',
      realizedSharpe: 1.4,
      expectedSharpe: 1.45,
      winRatePct: 56,
      maxDrawdownPct: 2.1,
      recentSlippageBps: 1.9,
      tradeSampleCount: 36,
      dataStaleMs: 250,
      validationReport: SAMPLE_VALIDATION_REPORT,
      baselineReturns: baseline,
      liveReturns: live,
      utcMs: Date.UTC(2026, 10, 30, 12, 0, 0),
    });

    expect(verified.psiState).toBe('COMPUTED_VALID');
    expect(typeof verified.psi).toBe('number');
    expect(verified.healthStatus).toBe('HEALTHY_VERIFIED');
    expect(verified.evidenceStatus).toBe('VERIFIED_EVIDENCE');
    expect(verified.executionAuthority).toBe('SHADOW_PAPER_ONLY');
    expect(verified.recommendation).toBe('CONTINUE');
  });

  it('tracks independent RiskReservationLifecycle transitions and reconciles Saga steps per Spec 14', () => {
    const r0 = createRiskReservation({
      reservationId: 'RSV-1',
      authorizationId: 'RG-AUTH-1',
      orderId: 'ORD-1',
      symbol: 'BTC/USD',
      reservedNotionalUsd: 100000,
      nowIso: '2026-11-30T12:00:00.000Z',
    });
    expect(r0.state).toBe('RESERVATION_REQUESTED');

    const r1 = transitionRiskReservation(r0, 'RESERVED', {
      reason: 'ECDSA Grant issued',
      nowIso: '2026-11-30T12:00:01.000Z',
    });
    expect(r1.ok).toBe(true);
    expect(r1.record.state).toBe('RESERVED');

    const r2 = transitionRiskReservation(r1.record, 'PARTIALLY_CONSUMED', {
      reason: 'Fill #1 (40%)',
      consumeDeltaUsd: 40000,
      nowIso: '2026-11-30T12:00:02.000Z',
    });
    expect(r2.ok).toBe(true);
    expect(r2.record.consumedNotionalUsd).toBe(40000);

    const r3 = transitionRiskReservation(r2.record, 'FULLY_CONSUMED', {
      reason: 'Fill #2 (60%)',
      consumeDeltaUsd: 60000,
      nowIso: '2026-11-30T12:00:03.000Z',
    });
    expect(r3.ok).toBe(true);
    expect(r3.record.consumedNotionalUsd).toBe(100000);

    // Terminal state rejects subsequent release
    const illegalAfterFull = transitionRiskReservation(r3.record, 'RELEASED', {
      reason: 'Should fail closed',
      nowIso: '2026-11-30T12:00:04.000Z',
    });
    expect(illegalAfterFull.ok).toBe(false);

    // Saga step integrity checks
    const serialized = JSON.stringify(SAGA_SEQUENCE_STEPS);
    expect(serialized).not.toContain('FastAPI Gateway');
    expect(serialized).not.toContain('scope: live');
    expect(serialized).toContain('Express Control Gateway');
    expect(serialized).toContain('ECDSA-P256-SHA256');
    expect(serialized).toContain('paper_shadow');

    const postFill2Idx = SAGA_SEQUENCE_STEPS.findIndex((s) =>
      s.action.includes('Post-Fill #2 Risk Recomputation')
    );
    const sealIdx = SAGA_SEQUENCE_STEPS.findIndex((s) =>
      s.action.includes('Seal Saga')
    );
    expect(postFill2Idx).toBeGreaterThan(-1);
    expect(sealIdx).toBeGreaterThan(postFill2Idx);
  });

  it('renders SagaSequenceSimulator and SmsMonitoringDashboard cleanly in SSR', () => {
    const sagaHtml = renderToStaticMarkup(React.createElement(SagaSequenceSimulator));
    expect(sagaHtml).toContain('Express Control Gateway');
    expect(sagaHtml).toContain('L0 Shadow/Paper');
    expect(sagaHtml).not.toContain('animate-ping');

    const smsHtml = renderToStaticMarkup(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(SmsMonitoringDashboard)
      )
    );
    expect(smsHtml).toContain('Strategy Monitoring System (SMS)');
    expect(smsHtml).toContain('5-Axis Status Separation');
  });

  it('rejects UNVERIFIED and HALTED SMS operational health in Gate F and autonomy promotion', () => {
    const baseInput = {
      domainPurityVerified: true,
      dualTimestampsActive: true,
      closedBarFilterActive: true,
      productionReport: {
        evaluatedAtIso: '2026-11-30T12:00:00.000Z',
        overallStatus: 'CERTIFIED_READY' as const,
        readinessScorePct: 100,
        passedCount: 5,
        warnCount: 0,
        failCount: 0,
        checks: [],
        chaosDrills: [],
        slo: {
          uptimeSec: 1200,
          gatewayP99Ms: 1.5,
          kafkaLagMs: 2,
          riskGateMs: 0.2,
          orderFillRatePct: 99.9,
          wsClientsCount: 1,
          http5xxCount: 0,
          rateLimitTokens: 100,
          rateLimitCapacity: 100,
          throttledRequests: 0,
        },
      },
      quantEvidence: {
        bestDsr: 0.97,
        bestEce: 0.02,
        costRatio: 0.04,
        cscvPbo: 0.12,
        maxPsi: 0.05,
        shadowBarsCount: 300,
        canaryTradesCount: 25,
        smsOperationalHealth: 'UNVERIFIED' as const,
      },
      phase3State: createInitialPhase3DurableState('2026-11-30T12:00:00.000Z'),
      outboxDeadLetterCount: 0,
      currentAutonomyLevel: 'L0_SHADOW_PAPER' as const,
      envLiveTradingEnabled: false,
    };

    const gatesUnverified = evaluateReleaseGatesAtoF(baseInput);
    const gateF = gatesUnverified.gates.find((g) => g.gateId === 'GATE_F_TRADING_AUTONOMY')!;
    const smsCrit = gateF.criteria.find((c) => c.label.includes('SMS Strategy Monitoring'))!;
    expect(smsCrit.passed).toBe(false);
    expect(smsCrit.observed).toBe('UNVERIFIED');

    const promoBlocked = evaluateEarnedAutonomyPromotion({
      fromLevel: 'L0_SHADOW_PAPER',
      toLevel: 'L1_ASSISTED_COPILOT',
      requesterId: 'usr-quant',
      requesterEmail: 'quant@atlas.ug',
      approverId: 'usr-owner',
      approverEmail: 'owner@atlas.ug',
      approverRole: 'OWNER',
      mfaStepUpVerified: true,
      dualControlEnforced: true,
      envLiveTradingEnabled: false,
      gatesEvaluation: gatesUnverified,
      quantEvidence: {
        ...baseInput.quantEvidence,
        smsOperationalHealth: 'HALTED',
      },
    });
    expect(promoBlocked.approved).toBe(false);
    expect(promoBlocked.blockers.some((b) => b.includes('SMS operational health is HALTED'))).toBe(true);
  });
});
