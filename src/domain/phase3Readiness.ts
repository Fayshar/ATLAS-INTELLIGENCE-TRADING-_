// Pure Domain Layer — Zero I/O, Zero Framework Dependencies
// Spec Sec 10.3 (Phase 3 Steps 3A–3E) & Spec Release Gates A–F:
// - Release Gates A–F Evaluator
// - Venue Execution Progression (Paper -> IBKR CME MES Primary -> Binance Maker-Only BTCUSDT)
// - 7 Operational Runbooks Catalog & Readiness Validator
// - Uganda Legal, FIA/CMA/BoU & URA Sign-Off Checklist Evaluator
// - Evidence-Gated Earned Autonomy Promotion (L0->L1->L2->L3+) & Signed ADR Generator

import { sha256Hex } from './auditChain.ts';
import {
  MASTER_ROADMAP_PHASES,
  MASTER_TRIMESTERS,
  type MasterGateStatus,
  type MasterPhaseSpec,
  type MasterRoadmapProgressSummary,
  type TrimesterProgressSummary,
} from './architectureSpecsCatalog.ts';
import { enforceSeparationOfDuties, type OperatorRole } from './authSecurity.ts';
import { isSyntheticSystemActor } from './cloudAutonomyEngine.ts';
import { toEatTimeParts } from './gmosCalendar.ts';
import { AUTONOMY_LEVEL_ORDER, type AutonomyLevel } from './masGovernance.ts';
import type { ProductionCheckItem, ProductionReadinessReport } from './productionValidation.ts';
import type { StrategyHealthStatus } from './smsMonitor.ts';

export type KeyRingScope = 'PAPER_RESEARCH' | 'LIVE_PRODUCTION';

export type VenueProgressionStage =
  | 'STAGE_1_PAPER_SIM'
  | 'STAGE_2_IBKR_CME_PRIMARY'
  | 'STAGE_3_BINANCE_MAKER_ONLY';

export interface VenueExecutionPolicyCheck {
  allowed: boolean;
  code:
    | 'OK'
    | 'BINANCE_MAKER_ONLY_REQUIRED'
    | 'IBKR_PRIMARY_PREREQUISITE_MISSING'
    | 'P2P_MOBILE_MONEY_PROHIBITED';
  reason: string;
  stage: VenueProgressionStage;
}

export function evaluateVenueExecutionPolicy(params: {
  providerId?: string;
  symbol: string;
  orderType: 'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG';
  postOnly?: boolean;
  ibkrVerified?: boolean;
  binanceMakerOnlyEnforced?: boolean;
}): VenueExecutionPolicyCheck {
  const provider = (params.providerId ?? 'PAPER_SIM').toUpperCase();
  if (provider === 'PAPER_SIM' || provider === '') {
    return {
      allowed: true,
      code: 'OK',
      reason: 'Internal PAPER_SIM deterministic matching engine active.',
      stage: 'STAGE_1_PAPER_SIM',
    };
  }

  if (provider === 'IBKR') {
    return {
      allowed: true,
      code: 'OK',
      reason: `Primary institutional IBKR rail cleared for ${params.symbol}.`,
      stage: 'STAGE_2_IBKR_CME_PRIMARY',
    };
  }

  if (provider === 'BINANCE') {
    const makerOnly = params.binanceMakerOnlyEnforced !== false;
    if (makerOnly && (params.orderType !== 'LIMIT' || params.postOnly !== true)) {
      return {
        allowed: false,
        code: 'BINANCE_MAKER_ONLY_REQUIRED',
        reason: `Spec Phase 3 Secondary Rail Policy: BINANCE ${params.symbol} requires LIMIT order with postOnly=true (taker MARKET orders blocked).`,
        stage: 'STAGE_3_BINANCE_MAKER_ONLY',
      };
    }
    return {
      allowed: true,
      code: 'OK',
      reason: `Secondary BINANCE maker-only rail verified for ${params.symbol} (postOnly=${Boolean(params.postOnly)}).`,
      stage: 'STAGE_3_BINANCE_MAKER_ONLY',
    };
  }

  return {
    allowed: true,
    code: 'OK',
    reason: `Sandbox/supplementary venue ${provider} allowed within paper envelope.`,
    stage: params.ibkrVerified ? 'STAGE_2_IBKR_CME_PRIMARY' : 'STAGE_1_PAPER_SIM',
  };
}

export type RunbookId =
  | 'RB-01_KILL_SWITCH_TRIGGER_RECOVERY'
  | 'RB-02_UNKNOWN_ORDER_RECONCILIATION'
  | 'RB-03_RISK_GRANT_REVOCATION'
  | 'RB-04_SMS_SUSPENSION_REVALIDATION'
  | 'RB-05_KMS_OUTAGE_FAIL_CLOSED'
  | 'RB-06_BACKUP_RESTORE_DR'
  | 'RB-07_URA_TAX_EXPORT';

export interface OperationalRunbookDescriptor {
  runbookId: RunbookId;
  title: string;
  triggerCondition: string;
  rtoTargetMinutes: number;
  steps: readonly string[];
  requiredRole: OperatorRole;
}

export interface VerifiedRunbookRecord {
  runbookId: RunbookId;
  verifiedBy: string;
  verifiedAtIso: string;
  verifiedAtEatIso: string;
  durationMs: number;
  passed: boolean;
  notes: string;
}

export const OPERATIONAL_RUNBOOK_CATALOG: readonly OperationalRunbookDescriptor[] = [
  {
    runbookId: 'RB-01_KILL_SWITCH_TRIGGER_RECOVERY',
    title: '01. Global Kill-Switch Trigger & MFA Recovery',
    triggerCondition: 'Drawdown limit breach, anomalous fill spike, or manual emergency stop',
    rtoTargetMinutes: 5,
    steps: [
      'Engage Kill-Switch (ARMED -> TRIGGERED) and preserve working orders without blind cancel',
      'Confirm unused ECDSA risk grants are revoked in Risk Guardian',
      'Run Broker Reconciliation Sweep until openDrift=0 and uncertainSymbols=0',
      'Transition to RECOVERY_REQUIRED and complete owner step-up MFA RESET',
    ],
    requiredRole: 'RISK_OFFICER',
  },
  {
    runbookId: 'RB-02_UNKNOWN_ORDER_RECONCILIATION',
    title: '02. UNKNOWN Order Timeout Freeze & Venue Reconciliation',
    triggerCondition: 'Broker HTTP/WS timeout or ambiguous ack during order dispatch',
    rtoTargetMinutes: 10,
    steps: [
      'Confirm symbol is locked with SYMBOL_RECONCILING_HALT (zero blind retries)',
      'Query venue authoritative order status via external openOrders/fill history',
      'Reconcile 12-state Order FSM cleanly into ACKNOWLEDGED/FILLED/CANCELLED',
    ],
    requiredRole: 'TRADER',
  },
  {
    runbookId: 'RB-03_RISK_GRANT_REVOCATION',
    title: '03. Compromised / Unused Risk Grant Revocation',
    triggerCondition: 'Suspected risk token leak or rapid operator session invalidation',
    rtoTargetMinutes: 2,
    steps: [
      'Revoke unconsumed tokens in Risk Grant 7-state FSM',
      'Rotate active ECDSA P-256 Risk Guardian key pair and retire compromised keyId',
      'Verify old keyId is rejected by Execution Gateway Verifier immediately',
    ],
    requiredRole: 'OWNER',
  },
  {
    runbookId: 'RB-04_SMS_SUSPENSION_REVALIDATION',
    title: '04. SMS Drift Suspension & Empirical Revalidation',
    triggerCondition: 'PSI > 0.25, ECE > 0.05, cR > 0.10, or realized slippage > 2.0x modeled',
    rtoTargetMinutes: 30,
    steps: [
      'Confirm SMS auto-quarantine transitioned sleeve from LIVE/PAPER to DEGRADED/SUSPENDED',
      'Run closed-bar walk-forward + PAVA isotonic recalibration in Strategy Lab',
      'Require fresh DSR >= 0.95 and ECE <= 0.05 before MAS dual-control re-activation',
    ],
    requiredRole: 'RESEARCHER',
  },
  {
    runbookId: 'RB-05_KMS_OUTAGE_FAIL_CLOSED',
    title: '05. KMS Outage Fail-Closed & Offline Custody Recovery',
    triggerCondition: 'KMS unwrap failure, AAD tamper alert, or key-ring corruption',
    rtoTargetMinutes: 15,
    steps: [
      'Verify Execution Gateway fails closed on credential decrypt or ECDSA signature verification',
      'Retrieve M-of-N offline recovery shards from physical cold custody',
      'Reconstruct recovery KEK bundle and re-wrap active DEKs with incremented keyVersion',
    ],
    requiredRole: 'OWNER',
  },
  {
    runbookId: 'RB-06_BACKUP_RESTORE_DR',
    title: '06. AES-256-GCM Encrypted State Backup & Offline Restore Drill',
    triggerCondition: 'Scheduled DR verification or durable store corruption event',
    rtoTargetMinutes: 15,
    steps: [
      'Export AES-256-GCM AAD-bound state snapshot with SHA-256 manifest digest',
      'Inject controlled 1-bit tamper test in dry-run buffer and confirm AEAD auth tag failure',
      'Verify authentic decrypt + schema validation + audit chain continuity',
    ],
    requiredRole: 'OWNER',
  },
  {
    runbookId: 'RB-07_URA_TAX_EXPORT',
    title: '07. URA Tax Ledger & Compliance Reconciliation Export',
    triggerCondition: 'Monthly / Annual EAT (UTC+3) accounting close or audit inquiry',
    rtoTargetMinutes: 20,
    steps: [
      'Export URA Tax Ledger in CSV and PDF-1.4 using closing USD/UGX rate',
      'Reconcile realized PnL, brokerage fees, and Wednesday triple-swap postings',
      'Record dual-signed accountant verification digest in Compliance Registry',
    ],
    requiredRole: 'OWNER',
  },
];

export interface KmsPenetrationDrillReport {
  drillId: string;
  executedAtIso: string;
  executedAtEatIso: string;
  allPassed: boolean;
  paperKeyId: string;
  liveKeyId: string;
  revokedKeysCount: number;
  checks: Array<{
    id: string;
    name: string;
    passed: boolean;
    detail: string;
  }>;
}

export interface EncryptedBackupDrillReport {
  drillId: string;
  executedAtIso: string;
  executedAtEatIso: string;
  passed: boolean;
  payloadBytes: number;
  checksumSha256: string;
  tamperRejectedCleanly: boolean;
  wrongScopeRejectedCleanly: boolean;
  restoreVerifiedMs: number;
  detail: string;
}

export interface EatLoadBenchmarkReport {
  benchmarkId: string;
  executedAtIso: string;
  executedAtEatIso: string;
  inPeakOverlapWindowEat: boolean;
  requestsSimulated: number;
  ecdsaVerifiesSimulated: number;
  outboxFlushed: number;
  gatewayP99Ms: number;
  riskGateP99Ms: number;
  throughputReqPerSec: number;
  passed: boolean;
}

export interface UgandaComplianceState {
  bouFxCap167Checked: boolean;
  fxAmendment2023Aligned: boolean;
  cma2025BoundaryVerified: boolean;
  fiaVaspZeroP2pAttested: boolean;
  proprietaryCapitalOnly: boolean;
  sanctionedPlatformsExcluded: boolean;
  uraAccountantSignoff: {
    signedOff: boolean;
    accountantName: string;
    licenseRef: string;
    taxYearEat: number;
    ledgerSha256: string;
    signedAtEatIso: string | null;
    signedByOperator: string | null;
  };
  lastUpdatedAtIso: string;
}

export function createInitialUgandaComplianceState(
  nowIso: string = new Date().toISOString()
): UgandaComplianceState {
  const parsedMs = Date.parse(nowIso);
  const eatYear = toEatTimeParts(Number.isFinite(parsedMs) ? parsedMs : Date.now()).taxYearEat;
  return {
    bouFxCap167Checked: false,
    fxAmendment2023Aligned: false,
    cma2025BoundaryVerified: false,
    fiaVaspZeroP2pAttested: false,
    proprietaryCapitalOnly: false,
    sanctionedPlatformsExcluded: false,
    uraAccountantSignoff: {
      signedOff: false,
      accountantName: '',
      licenseRef: '',
      taxYearEat: eatYear,
      ledgerSha256: '',
      signedAtEatIso: null,
      signedByOperator: null,
    },
    lastUpdatedAtIso: nowIso,
  };
}

export function evaluateUgandaComplianceStatus(state: UgandaComplianceState): {
  legalChecklistComplete: boolean;
  uraSignoffComplete: boolean;
  fullyCompliant: boolean;
  missingItems: string[];
} {
  const missingItems: string[] = [];
  if (!state.bouFxCap167Checked) missingItems.push('BoU Foreign Exchange Act Cap. 167 attestation');
  if (!state.fxAmendment2023Aligned) missingItems.push('FX Amendment Act 2023 alignment');
  if (!state.cma2025BoundaryVerified) missingItems.push('CMA 2025 personal-capital boundary verification');
  if (!state.fiaVaspZeroP2pAttested) missingItems.push('FIA VASP zero P2P mobile-money attestation');
  if (!state.proprietaryCapitalOnly) missingItems.push('Proprietary personal capital attestation');
  if (!state.sanctionedPlatformsExcluded) missingItems.push('Sanctioned/unverified platform exclusion');

  const legalChecklistComplete = missingItems.length === 0;
  const uraSignoffComplete =
    state.uraAccountantSignoff.signedOff &&
    state.uraAccountantSignoff.accountantName.trim().length >= 3 &&
    state.uraAccountantSignoff.ledgerSha256.trim().length >= 16;

  if (!uraSignoffComplete) {
    missingItems.push('Accountant URA Tax Ledger sign-off');
  }

  return {
    legalChecklistComplete,
    uraSignoffComplete,
    fullyCompliant: legalChecklistComplete && uraSignoffComplete,
    missingItems,
  };
}

export type ReleaseGateId =
  | 'GATE_A_ARCHITECTURAL'
  | 'GATE_B_DATA'
  | 'GATE_C_QUANTITATIVE'
  | 'GATE_D_SAFETY'
  | 'GATE_E_OPERATIONAL'
  | 'GATE_F_TRADING_AUTONOMY';

export interface ReleaseGateResult {
  gateId: ReleaseGateId;
  title: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  summary: string;
  criteria: Array<{
    label: string;
    passed: boolean;
    observed: string;
    required: string;
  }>;
}

export interface AdrPromotionRecord {
  adrId: string;
  title: string;
  fromLevel: AutonomyLevel;
  toLevel: AutonomyLevel;
  decision: 'APPROVED' | 'BLOCKED';
  blockers: string[];
  requesterEmail: string;
  approverEmail: string;
  mfaStepUpVerified: boolean;
  envLiveTradingEnabled: boolean;
  evidenceSnapshot: {
    dsr: number;
    ece: number;
    costRatio: number;
    maxPsi: number;
    cscvPbo: number;
    shadowBars: number;
    canaryTrades: number;
    smsOperationalHealth: StrategyHealthStatus;
  };
  createdAtIso: string;
  createdAtEatIso: string;
  checksumSha256: string;
}

export interface Phase3DurableState {
  compliance: UgandaComplianceState;
  verifiedRunbooks: Partial<Record<RunbookId, VerifiedRunbookRecord>>;
  latestKmsDrill: KmsPenetrationDrillReport | null;
  latestBackupDrill: EncryptedBackupDrillReport | null;
  latestLoadBenchmark: EatLoadBenchmarkReport | null;
  adrPromotionRecords: AdrPromotionRecord[];
  binanceMakerOnlyEnforced: boolean;
  ibkrPrimaryRailVerified: boolean;
}

export function createInitialPhase3DurableState(
  nowIso: string = new Date().toISOString()
): Phase3DurableState {
  return {
    compliance: createInitialUgandaComplianceState(nowIso),
    verifiedRunbooks: {},
    latestKmsDrill: null,
    latestBackupDrill: null,
    latestLoadBenchmark: null,
    adrPromotionRecords: [],
    binanceMakerOnlyEnforced: true,
    ibkrPrimaryRailVerified: false,
  };
}

export interface ReleaseGatesEvaluationInput {
  domainPurityVerified: boolean;
  dualTimestampsActive: boolean;
  closedBarFilterActive: boolean;
  productionReport: ProductionReadinessReport;
  quantEvidence: {
    bestDsr: number;
    bestEce: number;
    costRatio: number;
    cscvPbo: number;
    maxPsi: number;
    shadowBarsCount: number;
    canaryTradesCount: number;
    smsOperationalHealth: StrategyHealthStatus;
  };
  phase3State: Phase3DurableState;
  outboxDeadLetterCount: number;
  currentAutonomyLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
}

function gateStatusFromCriteria(
  criteria: Array<{ passed: boolean }>,
  allowWarnWhenPartiallyPending: boolean = false
): 'PASS' | 'WARN' | 'FAIL' {
  const passedCount = criteria.filter((c) => c.passed).length;
  if (passedCount === criteria.length) return 'PASS';
  if (allowWarnWhenPartiallyPending && passedCount > 0) return 'WARN';
  return 'FAIL';
}

export function evaluateReleaseGatesAtoF(
  input: ReleaseGatesEvaluationInput
): {
  gates: ReleaseGateResult[];
  gatesAThroughEPassed: boolean;
  allSixGatesPassed: boolean;
} {
  const findCheck = (id: string): ProductionCheckItem | undefined =>
    input.productionReport.checks.find((c) => c.id === id);

  // Gate A — Architectural
  const gateACriteria = [
    {
      label: 'Pure Domain Layer Isolation (src/domain)',
      passed: input.domainPurityVerified,
      observed: input.domainPurityVerified ? '0 I/O violations' : 'Purity violation detected',
      required: 'Zero network/fs/env calls in src/domain',
    },
    {
      label: 'Auth/RBAC/Audit Chain Boundary',
      passed: findCheck('SECURITY_HEADERS_AND_RULES')?.status === 'PASS',
      observed: findCheck('SECURITY_HEADERS_AND_RULES')?.observed ?? 'Unavailable',
      required: 'JWT + 7-Role RBAC + SHA-256 Chain PASS',
    },
  ];

  // Gate B — Data
  const wsCheck = findCheck('WS_MARKET_STREAM');
  const gateBCriteria = [
    {
      label: 'Dual-Timestamp Ingestion (observedAt vs receivedAt)',
      passed: input.dualTimestampsActive,
      observed: input.dualTimestampsActive ? 'Dual clocks enforced' : 'Single timestamp only',
      required: 'Strict exchange vs ingest clock separation',
    },
    {
      label: 'Closed-Bar Lookahead Prevention Filter',
      passed: input.closedBarFilterActive,
      observed: input.closedBarFilterActive ? 'Closed-bar check active' : 'Inactive',
      required: 'barStart + duration <= nowEpochMs',
    },
    {
      label: 'Venue Feed Quorum >= 80% & Quality >= 99%',
      passed: wsCheck?.status === 'PASS',
      observed: wsCheck?.observed ?? 'Unavailable',
      required: '>= 80% venues & >= 99.0% quality',
    },
  ];

  // Gate C — Quantitative
  const q = input.quantEvidence;
  const gateCCriteria = [
    {
      label: 'Deflated Sharpe Ratio (DSR >= 0.95)',
      passed: q.bestDsr >= 0.95,
      observed: `DSR ${q.bestDsr.toFixed(3)}`,
      required: '>= 0.950',
    },
    {
      label: 'Probability Calibration (ECE <= 0.05)',
      passed: q.bestEce <= 0.05,
      observed: `ECE ${q.bestEce.toFixed(4)}`,
      required: '<= 0.0500',
    },
    {
      label: 'All-In Cost Ratio (cR <= 0.10)',
      passed: q.costRatio <= 0.10,
      observed: `cR ${(q.costRatio * 100).toFixed(2)}%`,
      required: '<= 10.0%',
    },
    {
      label: 'CSCV PBO < 0.50 & Feature PSI <= 0.25',
      passed: q.cscvPbo < 0.5 && q.maxPsi <= 0.25,
      observed: `PBO ${q.cscvPbo.toFixed(3)} · Max PSI ${q.maxPsi.toFixed(3)}`,
      required: 'PBO < 0.50 & PSI <= 0.25',
    },
  ];

  // Gate D — Safety
  const killOk = findCheck('RISK_KILL_SWITCH_ARMED')?.status === 'PASS';
  const brokerOk = findCheck('BROKER_ADAPTER_QUORUM')?.status === 'PASS';
  const chaosOk = findCheck('CHAOS_DRILLS_VERIFIED')?.status === 'PASS';
  const kmsOk = Boolean(input.phase3State.latestKmsDrill?.allPassed);
  const backupOk = Boolean(input.phase3State.latestBackupDrill?.passed);
  const gateDCriteria = [
    {
      label: 'Kill-Switch Armed & Broker Custody Reconciled',
      passed: killOk && brokerOk,
      observed: `Kill=${killOk ? 'ARMED' : 'BLOCKED'} · Broker=${brokerOk ? 'OK' : 'DRIFT'}`,
      required: 'Kill Switch Armed + 0 Uncertain + 0 Drift',
    },
    {
      label: 'Phase 0/1 Chaos & Invariant Drills Verified',
      passed: chaosOk,
      observed: findCheck('CHAOS_DRILLS_VERIFIED')?.observed ?? 'Not run',
      required: '4/4 Chaos Drills Verified',
    },
    {
      label: 'KMS Keyring Isolation, ECDSA P-256 & AAD Red-Team Suite',
      passed: kmsOk,
      observed: input.phase3State.latestKmsDrill
        ? `${input.phase3State.latestKmsDrill.checks.filter((c) => c.passed).length}/${input.phase3State.latestKmsDrill.checks.length} Checks Passed`
        : 'Not executed in session',
      required: 'All KMS/ECDSA Red-Team Checks Pass',
    },
    {
      label: 'AES-256-GCM Encrypted Backup & Restore DR Drill',
      passed: backupOk,
      observed: input.phase3State.latestBackupDrill
        ? input.phase3State.latestBackupDrill.detail
        : 'Not executed in session',
      required: 'Backup seal, tamper-reject & restore pass',
    },
  ];

  // Gate E — Operational
  const verifiedRunbookCount = Object.values(input.phase3State.verifiedRunbooks).filter(
    (r) => r?.passed
  ).length;
  const loadOk = Boolean(input.phase3State.latestLoadBenchmark?.passed);
  const complianceStatus = evaluateUgandaComplianceStatus(input.phase3State.compliance);
  const outboxClean = input.outboxDeadLetterCount === 0;
  const gateECriteria = [
    {
      label: 'All 7 Operational Runbooks Verified',
      passed: verifiedRunbookCount >= OPERATIONAL_RUNBOOK_CATALOG.length,
      observed: `${verifiedRunbookCount} / ${OPERATIONAL_RUNBOOK_CATALOG.length} Verified`,
      required: '7 / 7 Runbooks',
    },
    {
      label: 'EAT 15:00-20:00 Sustained Load Benchmark (GW < 5ms, Risk < 1ms)',
      passed: loadOk,
      observed: input.phase3State.latestLoadBenchmark
        ? `GW P99 ${input.phase3State.latestLoadBenchmark.gatewayP99Ms.toFixed(2)}ms · Risk P99 ${input.phase3State.latestLoadBenchmark.riskGateP99Ms.toFixed(2)}ms`
        : 'Load benchmark pending',
      required: 'Passed within EAT SLO budgets',
    },
    {
      label: 'Outbox Relay Zero Dead-Letter Queue',
      passed: outboxClean,
      observed: `Dead-Letters: ${input.outboxDeadLetterCount}`,
      required: '0 Dead-Letter Events',
    },
    {
      label: 'Uganda Regulatory Attestation & Accountant URA Sign-Off',
      passed: complianceStatus.fullyCompliant,
      observed: complianceStatus.fullyCompliant
        ? `Signed off (${input.phase3State.compliance.uraAccountantSignoff.accountantName})`
        : `Missing: ${complianceStatus.missingItems[0] ?? 'Checklist/URA signoff'}`,
      required: '100% Legal Checklist + Signed URA Ledger',
    },
  ];

  const gatesAtoE: ReleaseGateResult[] = [
    {
      gateId: 'GATE_A_ARCHITECTURAL',
      title: 'Gate A · Architectural & Trust Boundary',
      status: gateStatusFromCriteria(gateACriteria),
      summary: 'Pure domain boundary, server-side authority, zero client secrets.',
      criteria: gateACriteria,
    },
    {
      gateId: 'GATE_B_DATA',
      title: 'Gate B · Market Data & Closed-Bar Integrity',
      status: gateStatusFromCriteria(gateBCriteria),
      summary: 'Dual timestamps, closed-bar anti-lookahead, venue feed quorum >= 80%.',
      criteria: gateBCriteria,
    },
    {
      gateId: 'GATE_C_QUANTITATIVE',
      title: 'Gate C · Quantitative Viability & Calibration',
      status: gateStatusFromCriteria(gateCCriteria),
      summary: 'Empirical DSR >= 0.95, ECE <= 0.05, cR <= 0.10, PBO < 0.50, PSI <= 0.25.',
      criteria: gateCCriteria,
    },
    {
      gateId: 'GATE_D_SAFETY',
      title: 'Gate D · Safety, KMS Isolation & DR Recovery',
      status: gateStatusFromCriteria(gateDCriteria, true),
      summary: 'ECDSA keyring isolation, kill-switch recovery, chaos drills, encrypted DR backup.',
      criteria: gateDCriteria,
    },
    {
      gateId: 'GATE_E_OPERATIONAL',
      title: 'Gate E · Operational, EAT Load & Uganda URA Compliance',
      status: gateStatusFromCriteria(gateECriteria, true),
      summary: '7 Runbooks, EAT peak overlap load test, 0 outbox DLQ, BoU/FIA/CMA/URA sign-off.',
      criteria: gateECriteria,
    },
  ];

  const gatesAThroughEPassed = gatesAtoE.every((g) => g.status === 'PASS');

  // Gate F — Trading & Earned Autonomy
  const smsHealthy =
    q.smsOperationalHealth === 'HEALTHY_VERIFIED' ||
    q.smsOperationalHealth === 'HEALTHY_PROVISIONAL' ||
    q.smsOperationalHealth === 'HEALTHY' ||
    q.smsOperationalHealth === 'WARNING' ||
    q.smsOperationalHealth === 'DEGRADED';
  const evidenceWindowMet = q.shadowBarsCount >= 250 && q.canaryTradesCount >= 20;
  const gateFCriteria = [
    {
      label: 'All Upstream Release Gates A-E Passing',
      passed: gatesAThroughEPassed,
      observed: `${gatesAtoE.filter((g) => g.status === 'PASS').length}/5 Gates Passed`,
      required: '5/5 Upstream Gates PASS',
    },
    {
      label: 'Shadow & Canary Evidence Window (250+ bars, 20+ trades)',
      passed: evidenceWindowMet,
      observed: `${q.shadowBarsCount} bars · ${q.canaryTradesCount} trades`,
      required: '>= 250 bars & >= 20 trades',
    },
    {
      label: 'SMS Strategy Monitoring Health Nominal',
      passed: smsHealthy,
      observed: q.smsOperationalHealth,
      required: 'HEALTHY_VERIFIED / HEALTHY_PROVISIONAL / HEALTHY / WARNING / DEGRADED',
    },
    {
      label: 'Server Live Trading Env Unlock (ATLAS_LIVE_TRADING_ENABLED)',
      passed: input.envLiveTradingEnabled,
      observed: input.envLiveTradingEnabled ? 'true (UNLOCKED)' : 'false (LOCKED_SAFE)',
      required: 'ATLAS_LIVE_TRADING_ENABLED="true" for L3+ live routing',
    },
  ];

  const gateF: ReleaseGateResult = {
    gateId: 'GATE_F_TRADING_AUTONOMY',
    title: 'Gate F · Earned Autonomy Promotion & Live Gate',
    status: gateStatusFromCriteria(gateFCriteria, true),
    summary: `Current Level: ${input.currentAutonomyLevel} · ADR dual-control + MFA step-up required for promotion.`,
    criteria: gateFCriteria,
  };

  const gates = [...gatesAtoE, gateF];
  const allSixGatesPassed = gates.every((g) => g.status === 'PASS');

  return {
    gates,
    gatesAThroughEPassed,
    allSixGatesPassed,
  };
}

export function evaluateEarnedAutonomyPromotion(params: {
  fromLevel: AutonomyLevel;
  toLevel: AutonomyLevel;
  requesterId: string;
  requesterEmail: string;
  approverId: string;
  approverEmail: string;
  approverRole: OperatorRole;
  mfaStepUpVerified: boolean;
  dualControlEnforced: boolean;
  allowSoloOwnerPaperProgression?: boolean;
  autonomousPaperPolicy?: boolean;
  envLiveTradingEnabled: boolean;
  gatesEvaluation: ReturnType<typeof evaluateReleaseGatesAtoF>;
  quantEvidence: ReleaseGatesEvaluationInput['quantEvidence'];
  nowIso?: string;
}): {
  approved: boolean;
  code:
    | 'APPROVED'
    | 'MFA_STEP_UP_REQUIRED'
    | 'SEPARATION_OF_DUTIES_BLOCKED'
    | 'QUANT_EVIDENCE_INSUFFICIENT'
    | 'RELEASE_GATES_INCOMPLETE'
    | 'LIVE_TRADING_LOCKED_BY_ENV'
    | 'NOOP_SAME_LEVEL';
  blockers: string[];
  adr: AdrPromotionRecord;
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const parsedMs = Date.parse(nowIso);
  const eatIso = toEatTimeParts(Number.isFinite(parsedMs) ? parsedMs : Date.now()).eatTimestampIso;
  const blockers: string[] = [];

  if (params.fromLevel === params.toLevel) {
    blockers.push(`Already operating at autonomy level ${params.toLevel}.`);
  }

  const isLiveTarget =
    params.toLevel === 'L3_SUPERVISED_LIVE' ||
    params.toLevel === 'L4_BOUNDED_AUTO_LIVE' ||
    params.toLevel === 'L5_FULL_AUTONOMOUS';

  const allowAutonomousPaper = Boolean(params.autonomousPaperPolicy) && !isLiveTarget;

  if (!allowAutonomousPaper && !params.mfaStepUpVerified) {
    blockers.push('Step-up MFA verification is required for all autonomy promotions.');
  }

  if (
    !allowAutonomousPaper &&
    (isSyntheticSystemActor(params.requesterId) ||
      isSyntheticSystemActor(params.requesterEmail) ||
      isSyntheticSystemActor(params.approverId) ||
      isSyntheticSystemActor(params.approverEmail))
  ) {
    blockers.push(
      'Synthetic system actors are prohibited from requesting or approving autonomy promotions; explicit human MFA dual control required.'
    );
  }

  // For L3+ live promotions, dual-control is strictly enforced. For L0->L2 paper progression, OWNER or authorized paper policy may advance.
  const allowSolo =
    Boolean(params.allowSoloOwnerPaperProgression) && !isLiveTarget;
  const sod = allowAutonomousPaper
    ? { allowed: true as const, reason: undefined }
    : enforceSeparationOfDuties({
        creatorId: params.requesterId,
        approverId: params.approverId,
        action: `AUTONOMY_PROMOTION_${params.toLevel}`,
        allowSoloOwnerOverride: allowSolo,
        approverRole: params.approverRole,
      });
  if (!sod.allowed && sod.reason) {
    blockers.push(sod.reason);
  }

  const q = params.quantEvidence;
  if (q.bestDsr < 0.95) blockers.push(`DSR ${q.bestDsr.toFixed(3)} < 0.950 required.`);
  if (q.bestEce > 0.05) blockers.push(`ECE ${q.bestEce.toFixed(4)} > 0.0500 threshold.`);
  if (q.costRatio > 0.1) blockers.push(`Cost Ratio ${(q.costRatio * 100).toFixed(2)}% > 10.0% cap.`);
  if (q.maxPsi > 0.25) blockers.push(`Max feature PSI ${q.maxPsi.toFixed(3)} > 0.250 breach.`);
  if (q.cscvPbo >= 0.5) blockers.push(`CSCV PBO ${q.cscvPbo.toFixed(3)} >= 0.50 overfit threshold.`);
  if (
    q.smsOperationalHealth === 'CRITICAL' ||
    q.smsOperationalHealth === 'HALTED' ||
    q.smsOperationalHealth === 'UNAVAILABLE' ||
    q.smsOperationalHealth === 'UNVERIFIED' ||
    q.smsOperationalHealth === 'INSUFFICIENT_DATA'
  ) {
    blockers.push(`SMS operational health is ${q.smsOperationalHealth}.`);
  }

  if (isLiveTarget) {
    if (q.shadowBarsCount < 250) {
      blockers.push(`Shadow evidence window ${q.shadowBarsCount} bars < 250 bars required for L3+.`);
    }
    if (q.canaryTradesCount < 20) {
      blockers.push(`Canary paper trades ${q.canaryTradesCount} < 20 trades required for L3+.`);
    }
    if (!params.gatesEvaluation.gatesAThroughEPassed) {
      const pendingGates = params.gatesEvaluation.gates
        .slice(0, 5)
        .filter((g) => g.status !== 'PASS')
        .map((g) => g.gateId);
      blockers.push(`Release Gates A-E incomplete (${pendingGates.join(', ')}).`);
    }
    if (!params.envLiveTradingEnabled) {
      blockers.push(
        'Server safety lock active: ATLAS_LIVE_TRADING_ENABLED !== "true". Live L3+ autonomy remains blocked.'
      );
    }
  }

  const approved = blockers.length === 0;
  let code:
    | 'APPROVED'
    | 'MFA_STEP_UP_REQUIRED'
    | 'SEPARATION_OF_DUTIES_BLOCKED'
    | 'QUANT_EVIDENCE_INSUFFICIENT'
    | 'RELEASE_GATES_INCOMPLETE'
    | 'LIVE_TRADING_LOCKED_BY_ENV'
    | 'NOOP_SAME_LEVEL' = 'APPROVED';

  if (!approved) {
    if (params.fromLevel === params.toLevel) code = 'NOOP_SAME_LEVEL';
    else if (!params.mfaStepUpVerified) code = 'MFA_STEP_UP_REQUIRED';
    else if (!sod.allowed) code = 'SEPARATION_OF_DUTIES_BLOCKED';
    else if (
      isLiveTarget &&
      !params.envLiveTradingEnabled &&
      params.gatesEvaluation.gatesAThroughEPassed
    ) {
      code = 'LIVE_TRADING_LOCKED_BY_ENV';
    } else if (isLiveTarget && !params.gatesEvaluation.gatesAThroughEPassed) {
      code = 'RELEASE_GATES_INCOMPLETE';
    } else if (isLiveTarget && !params.envLiveTradingEnabled) {
      code = 'LIVE_TRADING_LOCKED_BY_ENV';
    } else {
      code = 'QUANT_EVIDENCE_INSUFFICIENT';
    }
  }

  const digestPayload = JSON.stringify({
    fromLevel: params.fromLevel,
    toLevel: params.toLevel,
    approved,
    blockers,
    requesterEmail: params.requesterEmail,
    approverEmail: params.approverEmail,
    evidence: params.quantEvidence,
    nowIso,
  });
  const checksumSha256 = `0x${sha256Hex(digestPayload)}`;

  const adr: AdrPromotionRecord = {
    adrId: `ADR-${checksumSha256.slice(2, 10).toUpperCase()}`,
    title: `Autonomy Promotion ${params.fromLevel} -> ${params.toLevel}`,
    fromLevel: params.fromLevel,
    toLevel: params.toLevel,
    decision: approved ? 'APPROVED' : 'BLOCKED',
    blockers,
    requesterEmail: params.requesterEmail,
    approverEmail: params.approverEmail,
    mfaStepUpVerified: params.mfaStepUpVerified,
    envLiveTradingEnabled: params.envLiveTradingEnabled,
    evidenceSnapshot: {
      dsr: q.bestDsr,
      ece: q.bestEce,
      costRatio: q.costRatio,
      maxPsi: q.maxPsi,
      cscvPbo: q.cscvPbo,
      shadowBars: q.shadowBarsCount,
      canaryTrades: q.canaryTradesCount,
      smsOperationalHealth: q.smsOperationalHealth,
    },
    createdAtIso: nowIso,
    createdAtEatIso: eatIso,
    checksumSha256,
  };

  return { approved, code, blockers, adr };
}

export type L0ChecklistItemId =
  | 'MATH_CALIBRATION_AND_PURITY'
  | 'FINANCIAL_COMMAND_RECONCILED'
  | 'EMPIRICAL_QUANT_VALIDATION'
  | 'SMS_MONITORING_HEALTHY'
  | 'CHAOS_AND_SECURITY_DRILLS'
  | 'OUTBOX_AND_KILL_SWITCH'
  | 'AUTONOMY_L1_PROMOTION';

export interface L0ReadinessChecklistItem {
  id: L0ChecklistItemId;
  title: string;
  passed: boolean;
  observed: string;
  required: string;
}

export interface L0ReadinessChecklist {
  evaluatedAtIso: string;
  evaluatedAtEatIso: string;
  currentAutonomyLevel: AutonomyLevel;
  targetAutonomyLevel: 'L1_ASSISTED_COPILOT';
  envLiveTradingEnabled: boolean;
  liveTradingLocked: boolean;
  allL0PrerequisitesPassed: boolean;
  l1Progressed: boolean;
  passedCount: number;
  totalCount: number;
  items: L0ReadinessChecklistItem[];
}

export function evaluateL0ReadinessChecklistDomain(params: {
  domainPurityVerified: boolean;
  formulaCount: number;
  heuristicsSelfApprovedCount: number;
  financialCommandCalibrated: boolean;
  openDriftCount: number;
  uncertainSymbolsCount: number;
  validationReportsCount: number;
  quantEvidence: ReleaseGatesEvaluationInput['quantEvidence'];
  chaosDrillsPassed: boolean;
  chaosDrillsCount: number;
  kmsDrillPassed: boolean;
  backupDrillPassed: boolean;
  loadBenchmarkPassed: boolean;
  killSwitchArmed: boolean;
  outboxDeadLetterCount: number;
  currentAutonomyLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
  nowIso?: string;
}): L0ReadinessChecklist {
  const evaluatedAtIso = params.nowIso ?? new Date().toISOString();
  const parsedMs = Date.parse(evaluatedAtIso);
  const evaluatedAtEatIso = toEatTimeParts(
    Number.isFinite(parsedMs) ? parsedMs : Date.now()
  ).eatTimestampIso;

  const q = params.quantEvidence;
  const smsHealthy =
    q.smsOperationalHealth === 'HEALTHY_VERIFIED' ||
    q.smsOperationalHealth === 'HEALTHY_PROVISIONAL' ||
    q.smsOperationalHealth === 'HEALTHY' ||
    q.smsOperationalHealth === 'WARNING' ||
    q.smsOperationalHealth === 'DEGRADED';

  const quantPassed =
    params.validationReportsCount > 0 &&
    q.bestDsr >= 0.95 &&
    q.bestEce <= 0.05 &&
    q.costRatio <= 0.1 &&
    q.cscvPbo < 0.5 &&
    q.maxPsi <= 0.25;

  const drillsPassed =
    params.chaosDrillsPassed &&
    params.kmsDrillPassed &&
    params.backupDrillPassed &&
    params.loadBenchmarkPassed;

  const l1Progressed = params.currentAutonomyLevel !== 'L0_SHADOW_PAPER';

  const items: L0ReadinessChecklistItem[] = [
    {
      id: 'MATH_CALIBRATION_AND_PURITY',
      title: 'Master Math Register & Domain Purity',
      passed:
        params.domainPurityVerified &&
        params.formulaCount >= 12 &&
        params.heuristicsSelfApprovedCount === 0,
      observed: `${params.formulaCount} registered formula groups · Heuristics self-approved=${params.heuristicsSelfApprovedCount}`,
      required: 'Purity verified, >= 12 core formula groups, 0 self-approved heuristics',
    },
    {
      id: 'FINANCIAL_COMMAND_RECONCILED',
      title: 'Financial Command HWM/Risk Calibration & Broker Reconciliation',
      passed:
        params.financialCommandCalibrated &&
        params.openDriftCount === 0 &&
        params.uncertainSymbolsCount === 0,
      observed: `Calibrated=${params.financialCommandCalibrated} · Drift=${params.openDriftCount} · Uncertain=${params.uncertainSymbolsCount}`,
      required: 'HWM/CVaR99/Sortino/Calmar calibrated + 0 drift + 0 uncertain',
    },
    {
      id: 'EMPIRICAL_QUANT_VALIDATION',
      title: 'Statistical Validation (DSR, ECE, cR, PBO, PSI)',
      passed: quantPassed,
      observed:
        params.validationReportsCount > 0
          ? `DSR ${q.bestDsr.toFixed(3)} · ECE ${q.bestEce.toFixed(4)} · cR ${(q.costRatio * 100).toFixed(1)}% · PBO ${q.cscvPbo.toFixed(2)} · PSI ${q.maxPsi.toFixed(3)}`
          : '0 validation reports recorded',
      required: 'Reports >= 1, DSR >= 0.95, ECE <= 0.05, cR <= 10%, PBO < 0.50, PSI <= 0.25',
    },
    {
      id: 'SMS_MONITORING_HEALTHY',
      title: 'SMS Strategy Monitoring Telemetry Verified',
      passed: smsHealthy,
      observed: q.smsOperationalHealth,
      required: 'HEALTHY_VERIFIED / HEALTHY_PROVISIONAL / WARNING / DEGRADED',
    },
    {
      id: 'CHAOS_AND_SECURITY_DRILLS',
      title: 'Chaos Invariants, KMS Red-Team, Backup DR & EAT Load Drills',
      passed: drillsPassed,
      observed: `Chaos ${params.chaosDrillsCount}/4 (${params.chaosDrillsPassed ? 'PASS' : 'PENDING'}) · KMS ${params.kmsDrillPassed ? 'PASS' : 'PENDING'} · DR ${params.backupDrillPassed ? 'PASS' : 'PENDING'} · EAT ${params.loadBenchmarkPassed ? 'PASS' : 'PENDING'}`,
      required: 'All 4 Phase 0/1 Chaos + KMS + DR Backup + EAT Load drills PASS',
    },
    {
      id: 'OUTBOX_AND_KILL_SWITCH',
      title: 'Outbox Zero Dead-Letters & Global Kill-Switch Armed',
      passed: params.killSwitchArmed && params.outboxDeadLetterCount === 0,
      observed: `KillSwitch=${params.killSwitchArmed ? 'ARMED' : 'DISARMED/TRIPPED'} · DLQ=${params.outboxDeadLetterCount}`,
      required: 'Kill-switch ARMED + 0 Outbox dead-letters',
    },
    {
      id: 'AUTONOMY_L1_PROMOTION',
      title: 'Governed Progression to L1_ASSISTED_COPILOT (Paper Locked Safe)',
      passed: l1Progressed,
      observed: `${params.currentAutonomyLevel} (Live Lock=${!params.envLiveTradingEnabled ? 'LOCKED_SAFE' : 'ENV_UNLOCKED'})`,
      required: 'Level >= L1_ASSISTED_COPILOT with L3+ live routing locked safe',
    },
  ];

  const prerequisiteItems = items.slice(0, 6);
  const allL0PrerequisitesPassed = prerequisiteItems.every((item) => item.passed);
  const passedCount = items.filter((item) => item.passed).length;

  return {
    evaluatedAtIso,
    evaluatedAtEatIso,
    currentAutonomyLevel: params.currentAutonomyLevel,
    targetAutonomyLevel: 'L1_ASSISTED_COPILOT',
    envLiveTradingEnabled: params.envLiveTradingEnabled,
    liveTradingLocked: !params.envLiveTradingEnabled,
    allL0PrerequisitesPassed,
    l1Progressed,
    passedCount,
    totalCount: items.length,
    items,
  };
}

export type L1ChecklistItemId =
  | 'L1_ACTIVE_COPILOT_TIER'
  | 'L1_ATR_AND_FRICTION_GUARDRAIL'
  | 'L1_OPERATOR_COPILOT_SIGNOFFS'
  | 'QUANT_CALIBRATION_AND_DRIFT'
  | 'FINANCIAL_COMMAND_RECONCILED'
  | 'WATCHDOG_OUTBOX_HEALTHY'
  | 'AUTONOMY_L2_PROMOTION';

export interface L1ReadinessChecklistItem {
  id: L1ChecklistItemId;
  title: string;
  passed: boolean;
  observed: string;
  required: string;
}

export interface L1ReadinessChecklist {
  evaluatedAtIso: string;
  evaluatedAtEatIso: string;
  currentAutonomyLevel: AutonomyLevel;
  targetAutonomyLevel: 'L2_GUARDED_PAPER_AUTO';
  envLiveTradingEnabled: boolean;
  liveTradingLocked: boolean;
  allL1PrerequisitesPassed: boolean;
  l2Progressed: boolean;
  passedCount: number;
  totalCount: number;
  approvedCopilotExecutionsCount: number;
  rejectedCopilotProposalsCount: number;
  pendingCopilotProposalsCount: number;
  items: L1ReadinessChecklistItem[];
}

export function evaluateL1ReadinessChecklistDomain(params: {
  currentAutonomyLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
  approvedCopilotExecutionsCount: number;
  rejectedCopilotProposalsCount: number;
  pendingCopilotProposalsCount: number;
  atrAndFrictionGuardrailVerified: boolean;
  maxObservedFrictionCr: number;
  validationReportsCount: number;
  quantEvidence: ReleaseGatesEvaluationInput['quantEvidence'];
  financialCommandCalibrated: boolean;
  openDriftCount: number;
  uncertainSymbolsCount: number;
  killSwitchArmed: boolean;
  outboxDeadLetterCount: number;
  nowIso?: string;
}): L1ReadinessChecklist {
  const evaluatedAtIso = params.nowIso ?? new Date().toISOString();
  const parsedMs = Date.parse(evaluatedAtIso);
  const evaluatedAtEatIso = toEatTimeParts(
    Number.isFinite(parsedMs) ? parsedMs : Date.now()
  ).eatTimestampIso;

  const tierOrderIdx = AUTONOMY_LEVEL_ORDER.indexOf(params.currentAutonomyLevel);
  const l1OrderIdx = AUTONOMY_LEVEL_ORDER.indexOf('L1_ASSISTED_COPILOT');
  const l2OrderIdx = AUTONOMY_LEVEL_ORDER.indexOf('L2_GUARDED_PAPER_AUTO');

  const onOrBeyondL1 = tierOrderIdx >= l1OrderIdx;
  const l2Progressed = tierOrderIdx >= l2OrderIdx;
  const q = params.quantEvidence;

  const quantPassed =
    params.validationReportsCount > 0 &&
    q.bestDsr >= 0.95 &&
    q.bestEce <= 0.05 &&
    q.costRatio <= 0.1 &&
    q.cscvPbo < 0.5 &&
    q.maxPsi <= 0.25;

  const copilotSignedOff = params.approvedCopilotExecutionsCount >= 1;
  const guardrailPassed =
    params.atrAndFrictionGuardrailVerified &&
    params.maxObservedFrictionCr <= 0.1 &&
    q.costRatio <= 0.1;

  const items: L1ReadinessChecklistItem[] = [
    {
      id: 'L1_ACTIVE_COPILOT_TIER',
      title: 'L1 Assisted Co-Pilot Tier Active',
      passed: onOrBeyondL1,
      observed: `${params.currentAutonomyLevel}`,
      required: 'Level >= L1_ASSISTED_COPILOT (L0 prerequisites completed)',
    },
    {
      id: 'L1_ATR_AND_FRICTION_GUARDRAIL',
      title: 'L1 Risk Guardrails: ATR 1.2x Stop & Friction c/R <= 0.10',
      passed: guardrailPassed,
      observed: `Guardrail=${params.atrAndFrictionGuardrailVerified ? 'ARMED' : 'UNVERIFIED'} · Max c/R ${(Math.max(params.maxObservedFrictionCr, q.costRatio) * 100).toFixed(1)}%`,
      required: 'Stop >= 1.2x ATR(14) + Friction c/R <= 10.0%',
    },
    {
      id: 'L1_OPERATOR_COPILOT_SIGNOFFS',
      title: 'Operator L1 Co-Pilot Adjudication & Single-Use ECDSA Paper Execution',
      passed: copilotSignedOff,
      observed: `Approved=${params.approvedCopilotExecutionsCount} · Rejected=${params.rejectedCopilotProposalsCount} · Pending=${params.pendingCopilotProposalsCount}`,
      required: '>= 1 operator-signed L1 Co-Pilot execution through Risk Guardian & OMS',
    },
    {
      id: 'QUANT_CALIBRATION_AND_DRIFT',
      title: 'Calibrated Edge & Drift Bounds (DSR, ECE, PBO, PSI)',
      passed: quantPassed,
      observed:
        params.validationReportsCount > 0
          ? `DSR ${q.bestDsr.toFixed(3)} · ECE ${q.bestEce.toFixed(4)} · PBO ${q.cscvPbo.toFixed(2)} · PSI ${q.maxPsi.toFixed(3)}`
          : '0 validation reports recorded',
      required: 'DSR >= 0.95, ECE <= 0.05, PBO < 0.50, PSI <= 0.25',
    },
    {
      id: 'FINANCIAL_COMMAND_RECONCILED',
      title: 'AUFLCGE Double-Entry Ledger & Three-Way Broker Reconciliation',
      passed:
        params.financialCommandCalibrated &&
        params.openDriftCount === 0 &&
        params.uncertainSymbolsCount === 0,
      observed: `Calibrated=${params.financialCommandCalibrated} · Drift=${params.openDriftCount} · Uncertain=${params.uncertainSymbolsCount}`,
      required: 'HWM/CVaR99 calibrated + 0 drift + 0 uncertain symbols',
    },
    {
      id: 'WATCHDOG_OUTBOX_HEALTHY',
      title: 'Outbox Zero Dead-Letters & Fail-Closed Watchdog Armed',
      passed: params.killSwitchArmed && params.outboxDeadLetterCount === 0,
      observed: `KillSwitch=${params.killSwitchArmed ? 'ARMED' : 'TRIPPED'} · DLQ=${params.outboxDeadLetterCount}`,
      required: 'Kill-switch ARMED + 0 Outbox dead-letters',
    },
    {
      id: 'AUTONOMY_L2_PROMOTION',
      title: 'Governed Progression to L2_GUARDED_PAPER_AUTO (Live Capital Still Locked)',
      passed: l2Progressed,
      observed: `${params.currentAutonomyLevel} (Live Lock=${!params.envLiveTradingEnabled ? 'LOCKED_SAFE' : 'ENV_UNLOCKED'})`,
      required: 'Level >= L2_GUARDED_PAPER_AUTO with L3+ live routing locked safe',
    },
  ];

  const prerequisiteItems = items.slice(0, 6);
  const allL1PrerequisitesPassed = prerequisiteItems.every((item) => item.passed);
  const passedCount = items.filter((item) => item.passed).length;

  return {
    evaluatedAtIso,
    evaluatedAtEatIso,
    currentAutonomyLevel: params.currentAutonomyLevel,
    targetAutonomyLevel: 'L2_GUARDED_PAPER_AUTO',
    envLiveTradingEnabled: params.envLiveTradingEnabled,
    liveTradingLocked: !params.envLiveTradingEnabled,
    allL1PrerequisitesPassed,
    l2Progressed,
    passedCount,
    totalCount: items.length,
    approvedCopilotExecutionsCount: params.approvedCopilotExecutionsCount,
    rejectedCopilotProposalsCount: params.rejectedCopilotProposalsCount,
    pendingCopilotProposalsCount: params.pendingCopilotProposalsCount,
    items,
  };
}

export interface DynamicMasterPhaseSpec extends MasterPhaseSpec {
  liveEvidenceNote: string;
}

export interface DynamicRoadmapProgressSummary
  extends Omit<MasterRoadmapProgressSummary, 'activePhase'> {
  activePhase: DynamicMasterPhaseSpec;
  phases: DynamicMasterPhaseSpec[];
  acceptedCount: number;
  verifiedRunbooksCount: number;
  totalRunbooksCount: number;
  gatesAThroughEPassed: boolean;
  allSixGatesPassed: boolean;
  currentAutonomyLevel: AutonomyLevel;
  envLiveTradingEnabled: boolean;
}

const DYNAMIC_GATE_WEIGHT: Record<MasterGateStatus, number> = {
  PROPOSED: 0,
  'IN PROGRESS': 0.35,
  IMPLEMENTED: 0.75,
  TESTING: 0.85,
  VALIDATED: 1.0,
  ACCEPTED: 1.0,
};

const GATE_RANK: Record<MasterGateStatus, number> = {
  PROPOSED: 0,
  'IN PROGRESS': 1,
  IMPLEMENTED: 2,
  TESTING: 3,
  VALIDATED: 4,
  ACCEPTED: 5,
};

function maxGateStatus(a: MasterGateStatus, b: MasterGateStatus): MasterGateStatus {
  return GATE_RANK[b] > GATE_RANK[a] ? b : a;
}

export function evaluateDynamicRoadmapProgress(params: {
  currentAutonomyLevel: AutonomyLevel;
  gatesEvaluation: ReturnType<typeof evaluateReleaseGatesAtoF>;
  quantEvidence: ReleaseGatesEvaluationInput['quantEvidence'];
  phase3State: Phase3DurableState;
  chaosDrillsPassed: boolean;
  openDriftCount: number;
  uncertainSymbolsCount: number;
  outboxDeadLetterCount: number;
  killSwitchArmed: boolean;
  envLiveTradingEnabled: boolean;
  l1ApprovedCopilotCount: number;
}): DynamicRoadmapProgressSummary {
  const levelIdx = AUTONOMY_LEVEL_ORDER.indexOf(params.currentAutonomyLevel);
  const onOrBeyondL1 = levelIdx >= AUTONOMY_LEVEL_ORDER.indexOf('L1_ASSISTED_COPILOT');
  const onOrBeyondL2 = levelIdx >= AUTONOMY_LEVEL_ORDER.indexOf('L2_GUARDED_PAPER_AUTO');
  const onOrBeyondL3 = levelIdx >= AUTONOMY_LEVEL_ORDER.indexOf('L3_SUPERVISED_LIVE');

  const gateMap = new Map(params.gatesEvaluation.gates.map((g) => [g.gateId, g]));
  const gateAPass = gateMap.get('GATE_A_ARCHITECTURAL')?.status === 'PASS';
  const gateBPass = gateMap.get('GATE_B_DATA')?.status === 'PASS';
  const gateCPass = gateMap.get('GATE_C_QUANTITATIVE')?.status === 'PASS';
  const gateDPass = gateMap.get('GATE_D_SAFETY')?.status === 'PASS';
  const gateEPass = gateMap.get('GATE_E_OPERATIONAL')?.status === 'PASS';

  const verifiedRunbooksCount = Object.values(params.phase3State.verifiedRunbooks).filter(
    (r) => r?.passed
  ).length;
  const totalRunbooksCount = OPERATIONAL_RUNBOOK_CATALOG.length;
  const runbooksAllDone = verifiedRunbooksCount >= totalRunbooksCount;
  const backupOk = Boolean(params.phase3State.latestBackupDrill?.passed);
  const kmsOk = Boolean(params.phase3State.latestKmsDrill?.allPassed);
  const loadOk = Boolean(params.phase3State.latestLoadBenchmark?.passed);
  const outboxClean = params.outboxDeadLetterCount === 0;
  const custodyClean =
    params.killSwitchArmed && params.openDriftCount === 0 && params.uncertainSymbolsCount === 0;
  const smsHealthy =
    params.quantEvidence.smsOperationalHealth === 'HEALTHY_VERIFIED' ||
    params.quantEvidence.smsOperationalHealth === 'HEALTHY_PROVISIONAL' ||
    params.quantEvidence.smsOperationalHealth === 'HEALTHY' ||
    params.quantEvidence.smsOperationalHealth === 'WARNING';

  const phases: DynamicMasterPhaseSpec[] = MASTER_ROADMAP_PHASES.map((base) => {
    let status: MasterGateStatus = base.gateStatus;
    let liveEvidenceNote = base.runtimeCaveat;

    switch (base.phaseNumber) {
      case 0:
      case 1: {
        if (gateAPass && onOrBeyondL1) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = 'Gate A verified & L1+ governance active.';
        } else if (gateAPass) {
          status = maxGateStatus(status, 'VALIDATED');
        }
        break;
      }
      case 2:
      case 3: {
        if (backupOk && params.chaosDrillsPassed && outboxClean && onOrBeyondL2) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = 'Encrypted DR restore verified, 0 outbox DLQ & L2 auto-loop active.';
        } else if (backupOk && outboxClean && gateAPass) {
          status = maxGateStatus(status, 'VALIDATED');
          liveEvidenceNote = 'DR backup/tamper checks & zero-DLQ outbox relay verified.';
        } else if (outboxClean) {
          status = maxGateStatus(status, 'TESTING');
        }
        break;
      }
      case 4: {
        if (gateBPass && onOrBeyondL2) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = 'Dual-clock closed-bar ingestion & venue quorum verified under L2+ loop.';
        } else if (gateBPass) {
          status = maxGateStatus(status, 'VALIDATED');
          liveEvidenceNote = 'Gate B data quality & closed-bar invariants passing.';
        }
        break;
      }
      case 5: {
        if (kmsOk && gateAPass && onOrBeyondL2) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = 'ECDSA P-256 keyring isolation, KMS red-team & RBAC verified.';
        } else if (kmsOk && gateAPass) {
          status = maxGateStatus(status, 'VALIDATED');
        }
        break;
      }
      case 6:
      case 7:
      case 8: {
        if (gateCPass && onOrBeyondL2) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = `Gate C calibrated (DSR ${params.quantEvidence.bestDsr.toFixed(2)}, ECE ${params.quantEvidence.bestEce.toFixed(3)}) & L2 autonomous.`;
        } else if (gateCPass && onOrBeyondL1) {
          status = maxGateStatus(status, 'VALIDATED');
          liveEvidenceNote = `Gate C calibrated (DSR ${params.quantEvidence.bestDsr.toFixed(2)}, ECE ${params.quantEvidence.bestEce.toFixed(3)}) at ${params.currentAutonomyLevel}.`;
        } else if (gateCPass) {
          status = maxGateStatus(status, 'TESTING');
        }
        break;
      }
      case 9:
      case 10: {
        if (gateDPass && custodyClean && onOrBeyondL2) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = '8-step ECDSA Risk Guardian, 0 drift & L2 guarded OMS fills verified.';
        } else if (gateDPass && custodyClean && params.l1ApprovedCopilotCount >= 1) {
          status = maxGateStatus(status, 'VALIDATED');
          liveEvidenceNote = `Gate D passed with ${params.l1ApprovedCopilotCount} verified Co-Pilot fill(s).`;
        } else if (custodyClean) {
          status = maxGateStatus(status, 'TESTING');
        }
        break;
      }
      case 11:
      case 12: {
        if (smsHealthy && onOrBeyondL2 && (params.quantEvidence.canaryTradesCount >= 20 || params.gatesEvaluation.gatesAThroughEPassed)) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = `SMS ${params.quantEvidence.smsOperationalHealth} · ${params.quantEvidence.canaryTradesCount} canary fills recorded.`;
        } else if (smsHealthy && onOrBeyondL1) {
          status = maxGateStatus(status, 'VALIDATED');
          liveEvidenceNote = `SMS monitoring ${params.quantEvidence.smsOperationalHealth} with live EADI telemetry.`;
        } else if (smsHealthy) {
          status = maxGateStatus(status, 'TESTING');
        }
        break;
      }
      case 13: {
        if (gateEPass && params.gatesEvaluation.allSixGatesPassed && onOrBeyondL3) {
          status = maxGateStatus(status, 'ACCEPTED');
          liveEvidenceNote = `All 6 Release Gates A–F passing at ${params.currentAutonomyLevel}.`;
        } else if (
          gateAPass &&
          gateBPass &&
          gateCPass &&
          gateDPass &&
          runbooksAllDone &&
          loadOk &&
          outboxClean &&
          onOrBeyondL2
        ) {
          status = maxGateStatus(status, 'VALIDATED');
          liveEvidenceNote =
            gateEPass && !params.envLiveTradingEnabled
              ? 'All Paper/Sandbox Release Gates A–D + 7/7 Runbooks + EAT Load validated (L2 ceiling awaiting ATLAS_LIVE_TRADING_ENABLED="true").'
              : `Gates A–D + ${verifiedRunbooksCount}/${totalRunbooksCount} Runbooks + EAT Load validated at ${params.currentAutonomyLevel}.`;
        } else if (runbooksAllDone || loadOk || gateDPass) {
          status = maxGateStatus(status, 'TESTING');
          liveEvidenceNote = `Verification in progress (${verifiedRunbooksCount}/${totalRunbooksCount} Runbooks · ${params.quantEvidence.shadowBarsCount}/250 shadow bars · ${params.quantEvidence.canaryTradesCount}/20 canary trades).`;
        }
        break;
      }
      default:
        break;
    }

    return {
      ...base,
      gateStatus: status,
      liveEvidenceNote,
    };
  });

  const totalPhases = phases.length;
  const maxPhaseNumber = phases[totalPhases - 1]?.phaseNumber ?? 13;
  const acceptedCount = phases.filter((p) => p.gateStatus === 'ACCEPTED').length;
  const validatedCount = phases.filter(
    (p) => p.gateStatus === 'VALIDATED' || p.gateStatus === 'ACCEPTED'
  ).length;
  const implementedOrBeyondCount = phases.filter(
    (p) =>
      p.gateStatus === 'IMPLEMENTED' ||
      p.gateStatus === 'TESTING' ||
      p.gateStatus === 'VALIDATED' ||
      p.gateStatus === 'ACCEPTED'
  ).length;
  const testingCount = phases.filter((p) => p.gateStatus === 'TESTING').length;
  const inProgressCount = phases.filter((p) => p.gateStatus === 'IN PROGRESS').length;

  const weightedSum = phases.reduce(
    (sum, p) => sum + (DYNAMIC_GATE_WEIGHT[p.gateStatus] ?? 0),
    0
  );
  const overallProgressPct = Math.round((weightedSum / Math.max(1, totalPhases)) * 100);

  const frontierTestingOrActive = [...phases]
    .reverse()
    .find((p) => p.gateStatus === 'TESTING' || p.gateStatus === 'IN PROGRESS');
  const activePhase =
    frontierTestingOrActive ??
    phases.find((p) => p.gateStatus !== 'VALIDATED' && p.gateStatus !== 'ACCEPTED') ??
    phases[totalPhases - 1];

  const trimesters: TrimesterProgressSummary[] = MASTER_TRIMESTERS.map((tri) => {
    const triPhases = phases.filter((p) => p.trimesterId === tri.id);
    const triWeight = triPhases.reduce((s, p) => s + (DYNAMIC_GATE_WEIGHT[p.gateStatus] ?? 0), 0);
    return {
      id: tri.id,
      name: tri.name,
      totalPhases: triPhases.length,
      implementedOrBeyondCount: triPhases.filter(
        (p) => p.gateStatus !== 'PROPOSED' && p.gateStatus !== 'IN PROGRESS'
      ).length,
      validatedCount: triPhases.filter(
        (p) => p.gateStatus === 'VALIDATED' || p.gateStatus === 'ACCEPTED'
      ).length,
      progressPct: Math.round((triWeight / Math.max(1, triPhases.length)) * 100),
    };
  });

  return {
    totalPhases,
    maxPhaseNumber,
    validatedCount,
    acceptedCount,
    implementedOrBeyondCount,
    testingCount,
    inProgressCount,
    activePhase,
    activeTrimester: activePhase.trimesterId,
    overallProgressPct,
    trimesters,
    phases,
    verifiedRunbooksCount,
    totalRunbooksCount,
    gatesAThroughEPassed: params.gatesEvaluation.gatesAThroughEPassed,
    allSixGatesPassed: params.gatesEvaluation.allSixGatesPassed,
    currentAutonomyLevel: params.currentAutonomyLevel,
    envLiveTradingEnabled: params.envLiveTradingEnabled,
  };
}



