import { describe, expect, it } from 'vitest';
import {
  OPERATIONAL_RUNBOOK_CATALOG,
  createInitialPhase3DurableState,
  createInitialUgandaComplianceState,
  evaluateEarnedAutonomyPromotion,
  evaluateL1ReadinessChecklistDomain,
  evaluateReleaseGatesAtoF,
  evaluateUgandaComplianceStatus,
  evaluateVenueExecutionPolicy,
} from './phase3Readiness.ts';
import type { ProductionReadinessReport } from './productionValidation.ts';

function createPassingProductionReport(): ProductionReadinessReport {
  return {
    evaluatedAtIso: '2026-11-22T12:00:00.000Z',
    overallStatus: 'CERTIFIED_READY',
    readinessScorePct: 100,
    passedCount: 10,
    warnCount: 0,
    failCount: 0,
    checks: [
      {
        id: 'SECURITY_HEADERS_AND_RULES',
        name: 'Auth / RBAC / Audit Chain',
        category: 'SECURITY_PERSISTENCE',
        status: 'PASS',
        observed: '12 audit records verified',
        threshold: 'Valid chain',
        remediation: 'None',
      },
      {
        id: 'WS_MARKET_STREAM',
        name: 'Market Stream Quorum',
        category: 'DATA_PLANE',
        status: 'PASS',
        observed: '5/5 feeds UP · 99.8% quality',
        threshold: '>= 80% & >= 99%',
        remediation: 'None',
      },
      {
        id: 'RISK_KILL_SWITCH_ARMED',
        name: 'Kill Switch',
        category: 'RISK_GUARDRAILS',
        status: 'PASS',
        observed: 'ARMED',
        threshold: 'ARMED',
        remediation: 'None',
      },
      {
        id: 'BROKER_ADAPTER_QUORUM',
        name: 'Broker Custody',
        category: 'BROKER_CONTROL',
        status: 'PASS',
        observed: '0 drift · 0 uncertain',
        threshold: '0 drift',
        remediation: 'None',
      },
      {
        id: 'CHAOS_DRILLS_VERIFIED',
        name: 'Chaos Suite',
        category: 'INFRASTRUCTURE',
        status: 'PASS',
        observed: '4/4 Drills Passed',
        threshold: '4/4 Passed',
        remediation: 'None',
      },
    ],
    chaosDrills: [],
    slo: {
      uptimeSec: 3600,
      gatewayP99Ms: 1.8,
      kafkaLagMs: 4,
      riskGateMs: 0.25,
      orderFillRatePct: 99.9,
      wsClientsCount: 2,
      http5xxCount: 0,
      rateLimitTokens: 100,
      rateLimitCapacity: 100,
      throttledRequests: 0,
    },
  };
}

function createAllGatesReadyInput(overrides: {
  envLiveTradingEnabled?: boolean;
  bestDsr?: number;
  bestEce?: number;
  maxPsi?: number;
} = {}) {
  const phase3State = createInitialPhase3DurableState('2026-11-22T12:00:00.000Z');
  phase3State.latestKmsDrill = {
    drillId: 'KMS-1',
    executedAtIso: '2026-11-22T12:00:00.000Z',
    executedAtEatIso: '2026-11-22T15:00:00+03:00',
    allPassed: true,
    paperKeyId: 'rsk-paper-1',
    liveKeyId: 'rsk-live-1',
    revokedKeysCount: 1,
    checks: [{ id: 'KMS_1', name: 'Isolation', passed: true, detail: 'OK' }],
  };
  phase3State.latestBackupDrill = {
    drillId: 'BKP-1',
    executedAtIso: '2026-11-22T12:00:00.000Z',
    executedAtEatIso: '2026-11-22T15:00:00+03:00',
    passed: true,
    payloadBytes: 4200,
    checksumSha256: 'abc123',
    tamperRejectedCleanly: true,
    wrongScopeRejectedCleanly: true,
    restoreVerifiedMs: 1.2,
    detail: 'OK',
  };
  phase3State.latestLoadBenchmark = {
    benchmarkId: 'BENCH-1',
    executedAtIso: '2026-11-22T12:00:00.000Z',
    executedAtEatIso: '2026-11-22T15:30:00+03:00',
    inPeakOverlapWindowEat: true,
    requestsSimulated: 250,
    ecdsaVerifiesSimulated: 250,
    outboxFlushed: 4,
    gatewayP99Ms: 1.8,
    riskGateP99Ms: 0.22,
    throughputReqPerSec: 12000,
    passed: true,
  };
  for (const rb of OPERATIONAL_RUNBOOK_CATALOG) {
    phase3State.verifiedRunbooks[rb.runbookId] = {
      runbookId: rb.runbookId,
      verifiedBy: 'owner@atlas.local',
      verifiedAtIso: '2026-11-22T12:00:00.000Z',
      verifiedAtEatIso: '2026-11-22T15:00:00+03:00',
      durationMs: 25,
      passed: true,
      notes: 'Verified',
    };
  }
  phase3State.compliance.bouFxCap167Checked = true;
  phase3State.compliance.fxAmendment2023Aligned = true;
  phase3State.compliance.cma2025BoundaryVerified = true;
  phase3State.compliance.fiaVaspZeroP2pAttested = true;
  phase3State.compliance.proprietaryCapitalOnly = true;
  phase3State.compliance.sanctionedPlatformsExcluded = true;
  phase3State.compliance.uraAccountantSignoff = {
    signedOff: true,
    accountantName: 'Kampala Certified CPA',
    licenseRef: 'ICPAU-9921',
    taxYearEat: 2026,
    ledgerSha256: '0x0123456789abcdef0123456789abcdef',
    signedAtEatIso: '2026-11-22T15:05:00+03:00',
    signedByOperator: 'owner@atlas.local',
  };

  const quantEvidence = {
    bestDsr: overrides.bestDsr ?? 0.972,
    bestEce: overrides.bestEce ?? 0.028,
    costRatio: 0.042,
    cscvPbo: 0.14,
    maxPsi: overrides.maxPsi ?? 0.08,
    shadowBarsCount: 320,
    canaryTradesCount: 28,
    smsOperationalHealth: 'HEALTHY' as const,
  };

  const evalInput = {
    domainPurityVerified: true,
    dualTimestampsActive: true,
    closedBarFilterActive: true,
    productionReport: createPassingProductionReport(),
    quantEvidence,
    phase3State,
    outboxDeadLetterCount: 0,
    currentAutonomyLevel: 'L2_GUARDED_PAPER_AUTO' as const,
    envLiveTradingEnabled: overrides.envLiveTradingEnabled ?? false,
  };

  return { evalInput, quantEvidence };
}

describe('Phase 3 Pure Domain Readiness, Venue Progression, Compliance & Earned Autonomy', () => {
  it('enforces Paper -> IBKR Primary -> BINANCE Maker-Only (postOnly LIMIT) progression', () => {
    expect(
      evaluateVenueExecutionPolicy({
        providerId: 'PAPER_SIM',
        symbol: 'BTC/USD',
        orderType: 'MARKET',
      })
    ).toMatchObject({ allowed: true, stage: 'STAGE_1_PAPER_SIM' });

    expect(
      evaluateVenueExecutionPolicy({
        providerId: 'IBKR',
        symbol: 'ES',
        orderType: 'LIMIT',
      })
    ).toMatchObject({ allowed: true, stage: 'STAGE_2_IBKR_CME_PRIMARY' });

    const takerBlocked = evaluateVenueExecutionPolicy({
      providerId: 'BINANCE',
      symbol: 'BTC/USD',
      orderType: 'MARKET',
      postOnly: false,
      binanceMakerOnlyEnforced: true,
    });
    expect(takerBlocked.allowed).toBe(false);
    expect(takerBlocked.code).toBe('BINANCE_MAKER_ONLY_REQUIRED');

    const nonPostOnlyLimitBlocked = evaluateVenueExecutionPolicy({
      providerId: 'BINANCE',
      symbol: 'BTC/USD',
      orderType: 'LIMIT',
      postOnly: false,
      binanceMakerOnlyEnforced: true,
    });
    expect(nonPostOnlyLimitBlocked.allowed).toBe(false);
    expect(nonPostOnlyLimitBlocked.code).toBe('BINANCE_MAKER_ONLY_REQUIRED');

    const makerAllowed = evaluateVenueExecutionPolicy({
      providerId: 'BINANCE',
      symbol: 'BTC/USD',
      orderType: 'LIMIT',
      postOnly: true,
      binanceMakerOnlyEnforced: true,
    });
    expect(makerAllowed.allowed).toBe(true);
    expect(makerAllowed.stage).toBe('STAGE_3_BINANCE_MAKER_ONLY');
  });

  it('provides all 7 canonical operational runbooks and evaluates Uganda compliance completeness', () => {
    expect(OPERATIONAL_RUNBOOK_CATALOG).toHaveLength(7);

    const comp = createInitialUgandaComplianceState('2026-11-22T12:00:00.000Z');
    const initEval = evaluateUgandaComplianceStatus(comp);
    expect(initEval.legalChecklistComplete).toBe(false);
    expect(initEval.uraSignoffComplete).toBe(false);
    expect(initEval.fullyCompliant).toBe(false);

    comp.bouFxCap167Checked = true;
    comp.fxAmendment2023Aligned = true;
    comp.cma2025BoundaryVerified = true;
    comp.fiaVaspZeroP2pAttested = true;
    comp.proprietaryCapitalOnly = true;
    comp.sanctionedPlatformsExcluded = true;
    comp.uraAccountantSignoff = {
      signedOff: true,
      accountantName: 'Uganda CPA Partner',
      licenseRef: 'ICPAU-4410',
      taxYearEat: 2026,
      ledgerSha256: '0xdeadbeefcafebabe1234567890abcdef',
      signedAtEatIso: '2026-11-22T15:00:00+03:00',
      signedByOperator: 'owner@atlas.local',
    };
    const signedEval = evaluateUgandaComplianceStatus(comp);
    expect(signedEval.fullyCompliant).toBe(true);
    expect(signedEval.missingItems).toHaveLength(0);
  });

  it('evaluates Release Gates A-F and enforces empirical, SoD, MFA, and env live-lock promotion guards', () => {
    // 1. DSR < 0.95 fails Gate C
    const lowDsr = createAllGatesReadyInput({ bestDsr: 0.89 });
    const lowDsrEval = evaluateReleaseGatesAtoF(lowDsr.evalInput);
    expect(lowDsrEval.gatesAThroughEPassed).toBe(false);

    // 2. Gates A-E pass cleanly when evidence, drills, runbooks & compliance are present
    const readyLocked = createAllGatesReadyInput({ envLiveTradingEnabled: false });
    const lockedEval = evaluateReleaseGatesAtoF(readyLocked.evalInput);
    expect(lockedEval.gatesAThroughEPassed).toBe(true);
    expect(lockedEval.allSixGatesPassed).toBe(false); // envLiveTradingEnabled=false blocks Gate F

    // 3. Self-approval blocked for L3_SUPERVISED_LIVE
    const selfPromo = evaluateEarnedAutonomyPromotion({
      fromLevel: 'L2_GUARDED_PAPER_AUTO',
      toLevel: 'L3_SUPERVISED_LIVE',
      requesterId: 'usr-owner',
      requesterEmail: 'owner@atlas.local',
      approverId: 'usr-owner',
      approverEmail: 'owner@atlas.local',
      approverRole: 'OWNER',
      mfaStepUpVerified: true,
      dualControlEnforced: true,
      envLiveTradingEnabled: true,
      gatesEvaluation: evaluateReleaseGatesAtoF({
        ...readyLocked.evalInput,
        envLiveTradingEnabled: true,
      }),
      quantEvidence: readyLocked.quantEvidence,
    });
    expect(selfPromo.approved).toBe(false);
    expect(selfPromo.code).toBe('SEPARATION_OF_DUTIES_BLOCKED');
    expect(selfPromo.adr.decision).toBe('BLOCKED');

    // 4. Env lock keeps L3_SUPERVISED_LIVE blocked even when dual-control & MFA pass
    const envBlockedPromo = evaluateEarnedAutonomyPromotion({
      fromLevel: 'L2_GUARDED_PAPER_AUTO',
      toLevel: 'L3_SUPERVISED_LIVE',
      requesterId: 'usr-quant',
      requesterEmail: 'researcher@atlas.ug',
      approverId: 'usr-owner',
      approverEmail: 'owner@atlas.local',
      approverRole: 'OWNER',
      mfaStepUpVerified: true,
      dualControlEnforced: true,
      envLiveTradingEnabled: false,
      gatesEvaluation: lockedEval,
      quantEvidence: readyLocked.quantEvidence,
    });
    expect(envBlockedPromo.approved).toBe(false);
    expect(envBlockedPromo.code).toBe('LIVE_TRADING_LOCKED_BY_ENV');
    expect(envBlockedPromo.adr.checksumSha256.startsWith('0x')).toBe(true);

    // 5. Full unlock + dual-control + MFA + all Gates A-E pass approves L3 and emits signed ADR
    const unlockedInput = createAllGatesReadyInput({ envLiveTradingEnabled: true });
    const unlockedEval = evaluateReleaseGatesAtoF(unlockedInput.evalInput);
    expect(unlockedEval.allSixGatesPassed).toBe(true);

    const approvedPromo = evaluateEarnedAutonomyPromotion({
      fromLevel: 'L2_GUARDED_PAPER_AUTO',
      toLevel: 'L3_SUPERVISED_LIVE',
      requesterId: 'usr-quant',
      requesterEmail: 'researcher@atlas.ug',
      approverId: 'usr-owner',
      approverEmail: 'owner@atlas.local',
      approverRole: 'OWNER',
      mfaStepUpVerified: true,
      dualControlEnforced: true,
      envLiveTradingEnabled: true,
      gatesEvaluation: unlockedEval,
      quantEvidence: unlockedInput.quantEvidence,
    });
    expect(approvedPromo.approved).toBe(true);
    expect(approvedPromo.code).toBe('APPROVED');
    expect(approvedPromo.adr.decision).toBe('APPROVED');
  });

  it('evaluates 7-item L1 readiness checklist and gates L1 -> L2 on operator sign-offs and ATR/friction guardrails', () => {
    const quantEvidence = {
      bestDsr: 0.972,
      bestEce: 0.028,
      costRatio: 0.042,
      cscvPbo: 0.14,
      maxPsi: 0.08,
      shadowBarsCount: 320,
      canaryTradesCount: 28,
      smsOperationalHealth: 'HEALTHY' as const,
    };

    const blocked = evaluateL1ReadinessChecklistDomain({
      currentAutonomyLevel: 'L1_ASSISTED_COPILOT',
      envLiveTradingEnabled: false,
      approvedCopilotExecutionsCount: 0,
      rejectedCopilotProposalsCount: 1,
      pendingCopilotProposalsCount: 1,
      atrAndFrictionGuardrailVerified: true,
      maxObservedFrictionCr: 0.07,
      validationReportsCount: 2,
      quantEvidence,
      financialCommandCalibrated: true,
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      killSwitchArmed: true,
      outboxDeadLetterCount: 0,
    });
    expect(blocked.allL1PrerequisitesPassed).toBe(false);
    expect(blocked.l2Progressed).toBe(false);
    expect(blocked.items.find((i) => i.id === 'L1_OPERATOR_COPILOT_SIGNOFFS')?.passed).toBe(false);

    const ready = evaluateL1ReadinessChecklistDomain({
      currentAutonomyLevel: 'L1_ASSISTED_COPILOT',
      envLiveTradingEnabled: false,
      approvedCopilotExecutionsCount: 1,
      rejectedCopilotProposalsCount: 1,
      pendingCopilotProposalsCount: 0,
      atrAndFrictionGuardrailVerified: true,
      maxObservedFrictionCr: 0.07,
      validationReportsCount: 2,
      quantEvidence,
      financialCommandCalibrated: true,
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      killSwitchArmed: true,
      outboxDeadLetterCount: 0,
    });
    expect(ready.allL1PrerequisitesPassed).toBe(true);
    expect(ready.l2Progressed).toBe(false);
    expect(ready.liveTradingLocked).toBe(true);

    const graduated = evaluateL1ReadinessChecklistDomain({
      currentAutonomyLevel: 'L2_GUARDED_PAPER_AUTO',
      envLiveTradingEnabled: false,
      approvedCopilotExecutionsCount: 1,
      rejectedCopilotProposalsCount: 1,
      pendingCopilotProposalsCount: 0,
      atrAndFrictionGuardrailVerified: true,
      maxObservedFrictionCr: 0.07,
      validationReportsCount: 2,
      quantEvidence,
      financialCommandCalibrated: true,
      openDriftCount: 0,
      uncertainSymbolsCount: 0,
      killSwitchArmed: true,
      outboxDeadLetterCount: 0,
    });
    expect(graduated.l2Progressed).toBe(true);
    expect(graduated.items.every((i) => i.passed)).toBe(true);
  });
});
