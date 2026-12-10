// Pure Domain Layer — Zero I/O, Zero Framework Dependencies
// ATLAS Readiness Programme: Three Coordinated Workstreams
//   Workstream 1 — Empirical Gates (250 shadow bars, 20 paper fills, DSR/ECE/cR/PBO/PSI & SMS)
//   Workstream 2 — Technical Infrastructure (IBKR Gateway testing, broker monitoring, reconciliation, execution simulation)
//   Workstream 3 — Risk and Security (Risk Guardian, Kill Switch, execution authorization, MFA architecture, disaster recovery)

import { toEatTimeParts } from './gmosCalendar.ts';
import type { AutonomyLevel } from './masGovernance.ts';
import type { StrategyHealthStatus } from './smsMonitor.ts';

export type ReadinessGateStatus = 'PASSED' | 'IN_PROGRESS' | 'ATTENTION' | 'FAIL';

export interface ReadinessCheckItem {
  id: string;
  label: string;
  passed: boolean;
  status: ReadinessGateStatus;
  observed: string;
  target: string;
  detail: string;
  measuredMs?: number;
  blocker?: string | null;
}

export interface Workstream1EmpiricalReport {
  workstreamId: 'WORKSTREAM_1';
  title: string;
  subtitle: string;
  status: ReadinessGateStatus;
  completionPct: number;
  shadowBarsCount: number;
  shadowBarsTarget: number;
  paperFillsCount: number;
  canaryTradesCount: number;
  paperFillsTarget: number;
  bestDsr: number;
  bestEce: number;
  costRatio: number;
  cscvPbo: number;
  maxPsi: number;
  smsHealth: StrategyHealthStatus;
  checks: ReadinessCheckItem[];
  lastAdvancedAtIso: string | null;
}

export interface Workstream2TechnicalReport {
  workstreamId: 'WORKSTREAM_2';
  title: string;
  subtitle: string;
  status: ReadinessGateStatus;
  completionPct: number;
  ibkrGateway: ReadinessCheckItem & {
    configured: boolean;
    authenticated: boolean;
    endpointMasked: string | null;
    contractsVerifiedCount: number;
    failClosedVerified: boolean;
  };
  brokerMonitoring: ReadinessCheckItem & {
    providersChecked: number;
    reachableProviders: number;
    configuredProviders: number;
    uncertainSymbolsCount: number;
    rateLimitTokensAvailable: number;
  };
  reconciliation: ReadinessCheckItem & {
    completenessPct: number;
    openDriftCount: number;
    ledgerBalanced: boolean;
  };
  executionSimulation: ReadinessCheckItem & {
    fsmVerified: boolean;
    makerOnlyVerified: boolean;
    simulatedSlippageBps: number | null;
    gatewayP99Ms: number | null;
    riskGateP99Ms: number | null;
  };
  checks: ReadinessCheckItem[];
  lastRunAtIso: string | null;
}

export interface Workstream3RiskSecurityReport {
  workstreamId: 'WORKSTREAM_3';
  title: string;
  subtitle: string;
  status: ReadinessGateStatus;
  completionPct: number;
  riskGuardian: ReadinessCheckItem & {
    chaosDrillsPassedCount: number;
    chaosDrillsTotalCount: number;
    preTradeVetoVerified: boolean;
  };
  killSwitch: ReadinessCheckItem & {
    liveState: string;
    fsmRecoveryVerified: boolean;
  };
  executionAuthorization: ReadinessCheckItem & {
    activeKeysCount: number;
    liveTradingEnabled: boolean;
    kmsChecksPassedCount: number;
    kmsChecksTotalCount: number;
  };
  mfaArchitecture: ReadinessCheckItem & {
    operatorMfaActive: boolean;
    dualControlEnforced: boolean;
    csrfProtected: boolean;
    sodEnforced: boolean;
  };
  disasterRecovery: ReadinessCheckItem & {
    encryptedBackupPassed: boolean;
    tamperRejected: boolean;
    wrongScopeRejected: boolean;
    mOfNPassed: boolean;
  };
  checks: ReadinessCheckItem[];
  lastRunAtIso: string | null;
}

export interface AtlasReadinessProgrammeOverview {
  programmeVersion: '1.0';
  evaluatedAtUtcIso: string;
  evaluatedAtEatIso: string;
  overallCompletionPct: number;
  completedChecksCount: number;
  totalChecksCount: number;
  liveTradingUnlocked: boolean;
  autonomyLevel: AutonomyLevel;
  workstream1: Workstream1EmpiricalReport;
  workstream2: Workstream2TechnicalReport;
  workstream3: Workstream3RiskSecurityReport;
  blockingItems: string[];
  nextRecommendedActions: string[];
}

export function computeWorkstreamStatus(checks: ReadonlyArray<ReadinessCheckItem>): {
  status: ReadinessGateStatus;
  completionPct: number;
  passedCount: number;
} {
  const total = Math.max(1, checks.length);
  const passedCount = checks.filter((c) => c.passed).length;
  const completionPct = Math.round((passedCount / total) * 100);
  if (passedCount === checks.length && checks.length > 0) {
    return { status: 'PASSED', completionPct: 100, passedCount };
  }
  if (checks.some((c) => c.status === 'FAIL')) {
    return { status: 'FAIL', completionPct, passedCount };
  }
  if (checks.some((c) => c.status === 'ATTENTION')) {
    return { status: 'ATTENTION', completionPct, passedCount };
  }
  return { status: 'IN_PROGRESS', completionPct, passedCount };
}

export function evaluateReadinessProgrammeSummary(params: {
  autonomyLevel: AutonomyLevel;
  liveTradingUnlocked: boolean;
  workstream1: Workstream1EmpiricalReport;
  workstream2: Workstream2TechnicalReport;
  workstream3: Workstream3RiskSecurityReport;
  nowUtcIso?: string;
}): AtlasReadinessProgrammeOverview {
  const nowUtcIso = params.nowUtcIso ?? new Date().toISOString();
  const eatIso = toEatTimeParts(Date.parse(nowUtcIso)).eatTimestampIso;

  const allChecks: ReadinessCheckItem[] = [
    ...params.workstream1.checks,
    ...params.workstream2.checks,
    ...params.workstream3.checks,
  ];
  const completedChecksCount = allChecks.filter((c) => c.passed).length;
  const totalChecksCount = allChecks.length;
  const overallCompletionPct =
    totalChecksCount > 0 ? Math.round((completedChecksCount / totalChecksCount) * 100) : 0;

  const blockingItems = allChecks
    .filter((c) => !c.passed)
    .map((c) => c.blocker || `${c.label}: ${c.observed} (Target: ${c.target})`);

  const nextRecommendedActions: string[] = [];
  if (params.workstream1.status !== 'PASSED') {
    if (params.workstream1.shadowBarsCount < params.workstream1.shadowBarsTarget) {
      nextRecommendedActions.push(
        `Run Workstream 1 Empirical Gate advance to accumulate ${
          params.workstream1.shadowBarsTarget - params.workstream1.shadowBarsCount
        } more shadow bars.`
      );
    }
    if (params.workstream1.paperFillsCount < params.workstream1.paperFillsTarget) {
      nextRecommendedActions.push(
        `Execute ${
          params.workstream1.paperFillsTarget - params.workstream1.paperFillsCount
        } more paper trading fills through Risk Guardian.`
      );
    }
  }
  if (params.workstream2.status !== 'PASSED') {
    if (!params.workstream2.ibkrGateway.configured) {
      nextRecommendedActions.push(
        'Configure IBKR Client Portal Gateway endpoint/Account ID or execute Workstream 2 IBKR adapter verification.'
      );
    }
    if (!params.workstream2.reconciliation.passed || !params.workstream2.executionSimulation.passed) {
      nextRecommendedActions.push(
        'Run Workstream 2 Technical Infrastructure suite (broker sweep, 3-way reconciliation & execution simulation).'
      );
    }
  }
  if (params.workstream3.status !== 'PASSED') {
    if (!params.workstream3.mfaArchitecture.operatorMfaActive) {
      nextRecommendedActions.push(
        'Enroll & verify TOTP Step-Up MFA (RFC 6238) or Google Auth session for active operator.'
      );
    }
    if (!params.workstream3.riskGuardian.passed || !params.workstream3.disasterRecovery.passed) {
      nextRecommendedActions.push(
        'Run Workstream 3 Risk & Security suite (Risk Guardian chaos drills, KMS ECDSA & AES-256-GCM DR).'
      );
    }
  }

  return {
    programmeVersion: '1.0',
    evaluatedAtUtcIso: nowUtcIso,
    evaluatedAtEatIso: eatIso,
    overallCompletionPct,
    completedChecksCount,
    totalChecksCount,
    liveTradingUnlocked: params.liveTradingUnlocked,
    autonomyLevel: params.autonomyLevel,
    workstream1: params.workstream1,
    workstream2: params.workstream2,
    workstream3: params.workstream3,
    blockingItems,
    nextRecommendedActions,
  };
}
