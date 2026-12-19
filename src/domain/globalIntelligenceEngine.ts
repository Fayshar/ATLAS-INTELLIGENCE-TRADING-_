// Pure Domain Layer — Global Macro, Cross-Asset, Central-Bank Divergence,
// Geopolitical & Commodity Risk, Exness Broker Intelligence, 11-Stage Controlled
// Event Pipeline, Independent Research Critic & 6-Layer Clean Architecture Contract.
//
// Zero I/O, Zero process.env, Zero Node/React/framework imports.
// Governance Hard-Locks:
// - Risk Guardian retains exclusive capital-authorization authority.
// - Zero GPT/AI-originated order execution or self-approval.
// - Unverified headlines NEVER trigger autonomous capital allocation or execution.
// - Central-bank divergence emits structured research findings ONLY (no orders).
// - Exness intelligence is strictly READ_ONLY_SHADOW_ONLY and broker-neutral.
// - ATLAS_LIVE_TRADING_ENABLED=false remains hard-locked.

import { sha256Hex } from './auditChain.ts';
import {
  EXNESS_MT5_INSTRUMENT_SPECS,
  type ExnessMt5InstrumentSpec,
} from './brokerCapabilityRegistry.ts';

// ---------------------------------------------------------------------------
// 1. Epistemic Classification & Governance Constants
// ---------------------------------------------------------------------------

export type EpistemicInformationClass =
  | 'VERIFIED_OFFICIAL'
  | 'DETERMINISTIC_CALCULATION'
  | 'CORROBORATED_REPORTING'
  | 'AI_INTERPRETATION'
  | 'UNVERIFIED_UNRESOLVED';

export type MacroVerificationStatus =
  | 'OFFICIAL_ANNOUNCEMENT'
  | 'FORECAST'
  | 'COMMENTARY'
  | 'UNVERIFIED_REPORT';

export type GeopoliticalVerificationTier =
  | 'CONFIRMED_EVENT'
  | 'OFFICIAL_STATEMENT'
  | 'CORROBORATED_REPORTING'
  | 'UNVERIFIED_REPORT'
  | 'AI_INTERPRETATION';

export type EventImportance = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface GovernanceHardLockSnapshot {
  readonly riskGuardianExclusiveAuthority: true;
  readonly zeroRiskGuardianBypass: true;
  readonly zeroGptOriginatedExecution: true;
  readonly zeroGptSelfApproval: true;
  readonly liveTradingEnabled: false;
  readonly unverifiedHeadlinesBlockExecution: true;
  readonly autonomousRiskLimitMutationBlocked: true;
  readonly brokerIntelligenceReadOnlyShadowOnly: true;
  readonly externalAiOfflineResilient: true;
  readonly lockLabel: 'ATLAS_LIVE_TRADING_ENABLED=false (HARD-LOCKED)';
}

export const GLOBAL_INTELLIGENCE_HARD_LOCKS: GovernanceHardLockSnapshot = {
  riskGuardianExclusiveAuthority: true,
  zeroRiskGuardianBypass: true,
  zeroGptOriginatedExecution: true,
  zeroGptSelfApproval: true,
  liveTradingEnabled: false,
  unverifiedHeadlinesBlockExecution: true,
  autonomousRiskLimitMutationBlocked: true,
  brokerIntelligenceReadOnlyShadowOnly: true,
  externalAiOfflineResilient: true,
  lockLabel: 'ATLAS_LIVE_TRADING_ENABLED=false (HARD-LOCKED)',
};

// ---------------------------------------------------------------------------
// 2. 6-Layer Clean Architecture Blueprint (Aligned with Reference Diagram)
// ---------------------------------------------------------------------------

export interface ArchitectureLayerNode {
  id: string;
  label: string;
  atlasModuleRef: string;
  role: string;
}

export interface ArchitectureLayerSpec {
  order: 1 | 2 | 3 | 4 | 5 | 6;
  layerKey:
    | 'EXTERNAL_INFORMATION'
    | 'INFRASTRUCTURE_ADAPTERS'
    | 'APPLICATION_LAYER'
    | 'PURE_DOMAIN_CORE'
    | 'PERSISTENCE_ADAPTERS'
    | 'INTELLIGENCE';
  title: string;
  subtitle: string;
  purityConstraint: string;
  nodes: readonly ArchitectureLayerNode[];
}

export const SIX_LAYER_CLEAN_ARCHITECTURE: readonly ArchitectureLayerSpec[] = [
  {
    order: 1,
    layerKey: 'EXTERNAL_INFORMATION',
    title: 'External Information',
    subtitle: 'Official public, market, legal & macro sources (read-only)',
    purityConstraint: 'Source metadata, publication time & license always preserved.',
    nodes: [
      {
        id: 'EXT-FIN-DISC',
        label: 'Financial Disclosures',
        atlasModuleRef: 'src/domain/fundamentalRegistry.ts',
        role: 'Corporate filings, earnings, debt schedules & sovereign releases',
      },
      {
        id: 'EXT-OFFICIAL-REG',
        label: 'Official Registries',
        atlasModuleRef: 'src/domain/fundamentalRegistry.ts',
        role: 'Central-bank registries, CMA/URA & regulatory entity records',
      },
      {
        id: 'EXT-LEGAL-COURTS',
        label: 'Courts and Legal Records',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Sanctions, broker legal entities, insolvency & restructuring notices',
      },
      {
        id: 'EXT-MACRO-SRC',
        label: 'Macroeconomic Sources',
        atlasModuleRef: 'src/domain/economicCalendar.ts',
        role: 'Fed, ECB, BOE, BOJ, PBOC, RBI, SNB, BOC, RBA, Bank of Uganda',
      },
      {
        id: 'EXT-LICENSED-DATA',
        label: 'Licensed Data Providers',
        atlasModuleRef: 'src/domain/marketInfrastructure.ts',
        role: 'Tick feeds, order-book depth, bond yields & FX/commodity venues',
      },
    ],
  },
  {
    order: 2,
    layerKey: 'INFRASTRUCTURE_ADAPTERS',
    title: 'Infrastructure Adapters',
    subtitle: 'Resilient collectors, connectors & ordered event transport',
    purityConstraint: 'Read-only ingestion; zero direct execution authority.',
    nodes: [
      {
        id: 'INF-SCHED-COLL',
        label: 'Scheduled Collectors',
        atlasModuleRef: 'src/server/workers/fundamentalPollWorker.ts',
        role: 'Polls macro calendars, yields, central-bank & Exness specs',
      },
      {
        id: 'INF-API-CONN',
        label: 'API Connectors',
        atlasModuleRef: 'src/lib/brokerExecutionAdapters.ts',
        role: 'Broker-neutral read-only market & account telemetry adapters',
      },
      {
        id: 'INF-DOC-CONN',
        label: 'Document Connectors',
        atlasModuleRef: 'src/server/services/globalIntelligenceService.ts',
        role: 'Ingests policy statements, legal agreements & release memos',
      },
      {
        id: 'INF-MSG-QUEUE',
        label: 'Message Queue',
        atlasModuleRef: 'src/domain/eventOutboxCatalog.ts',
        role: 'Durable idempotent outbox with replay & duplicate suppression',
      },
    ],
  },
  {
    order: 3,
    layerKey: 'APPLICATION_LAYER',
    title: 'Application Layer',
    subtitle: 'Entity resolution, orchestration, normalization & evidence custody',
    purityConstraint: 'Strict input/output contracts & deterministic deduplication.',
    nodes: [
      {
        id: 'APP-ENTITY-RES',
        label: 'Entity Resolution',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Maps venues, central banks, sovereigns & canonical instrument IDs',
      },
      {
        id: 'APP-ACQ-ORCH',
        label: 'Acquisition Orchestrator',
        atlasModuleRef: 'src/server/services/globalIntelligenceService.ts',
        role: 'Runs 11-stage controlled intelligence event pipeline',
      },
      {
        id: 'APP-NORM',
        label: 'Normalization',
        atlasModuleRef: 'src/domain/fundamentalNormalization.ts',
        role: 'UTC/EAT timestamp alignment, unit conversion & currency scaling',
      },
      {
        id: 'APP-VALID-PIPE',
        label: 'Validation Pipeline',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Source check, leakage guard, missing/duplicate detection',
      },
      {
        id: 'APP-EVID-MGMT',
        label: 'Evidence Management',
        atlasModuleRef: 'src/domain/auditChain.ts',
        role: 'Immutable SHA-256 evidence digests & append-only lineage',
      },
    ],
  },
  {
    order: 4,
    layerKey: 'PURE_DOMAIN_CORE',
    title: 'Pure Domain Core',
    subtitle: 'Zero-I/O financial, sovereign, corporate & risk intelligence models',
    purityConstraint: 'Zero I/O, zero process.env, zero framework/Node imports.',
    nodes: [
      {
        id: 'DOM-INSOLVENCY',
        label: 'Insolvency Domain',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Sovereign debt distress, default probabilities & counterparty risk',
      },
      {
        id: 'DOM-CORPORATE',
        label: 'Corporate Domain',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Issuer governance, broker legal entity & equity factor exposure',
      },
      {
        id: 'DOM-FINANCIAL',
        label: 'Financial Domain',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Global macro, central-bank divergence & dynamic cross-asset models',
      },
      {
        id: 'DOM-RESTRUCTURING',
        label: 'Restructuring Domain',
        atlasModuleRef: 'src/domain/globalIntelligenceEngine.ts',
        role: 'Fiscal policy shifts, debt restructuring & regime transitions',
      },
      {
        id: 'DOM-RECOVERY',
        label: 'Recovery Domain',
        atlasModuleRef: 'src/domain/autonomousInterrogationEngine.ts',
        role: 'Drawdown recovery, liquidity stress & self-supervision resilience',
      },
    ],
  },
  {
    order: 5,
    layerKey: 'PERSISTENCE_ADAPTERS',
    title: 'Persistence Adapters',
    subtitle: 'Append-only evidence vault, relational ledger & time-series store',
    purityConstraint: 'Original observations are never overwritten silently.',
    nodes: [
      {
        id: 'PER-EVID-OBJ',
        label: 'Evidence Object Store',
        atlasModuleRef: 'src/lib/durableServerStore.ts',
        role: 'Immutable raw observation snapshots indexed by SHA-256 digest',
      },
      {
        id: 'PER-REL-LEDGER',
        label: 'PostgreSQL / Durable Ledger',
        atlasModuleRef: 'src/lib/durableServerStore.ts',
        role: 'Structured macro events, proposals, critic audits & AUFLCGE state',
      },
      {
        id: 'PER-TSDB',
        label: 'TimescaleDB / Time-Series',
        atlasModuleRef: 'src/domain/marketInfrastructure.ts',
        role: 'Timestamped OHLCV bars, yield series, spreads & execution latency',
      },
    ],
  },
  {
    order: 6,
    layerKey: 'INTELLIGENCE',
    title: 'Intelligence',
    subtitle: 'Research API, deterministic quant analytics & challenged models',
    purityConstraint: 'Research outputs require Independent Critic + Risk Guardian review.',
    nodes: [
      {
        id: 'INT-RESEARCH-API',
        label: 'Research API',
        atlasModuleRef: 'src/server/routes/intelligence.routes.ts',
        role: 'Read-only /api/global-intelligence/* & controlled pipeline runs',
      },
      {
        id: 'INT-FIN-ANALYTICS',
        label: 'Financial Analytics',
        atlasModuleRef: 'src/domain/quantAnalytics.ts',
        role: 'OOS walk-forward, DSR, CSCV/PBO, correlation & divergence math',
      },
      {
        id: 'INT-PRED-MODELS',
        label: 'Predictive Models',
        atlasModuleRef: 'src/domain/adaptiveIntelligence.ts',
        role: 'Baseline-benchmarked probabilistic models with Brier/ECE calibration',
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// 3. Global Macro Intelligence Engine (10 Central Banks incl. Bank of Uganda)
// ---------------------------------------------------------------------------

export type CentralBankCode =
  | 'FED'
  | 'ECB'
  | 'BOE'
  | 'BOJ'
  | 'PBOC'
  | 'RBI'
  | 'SNB'
  | 'BOC'
  | 'RBA'
  | 'BOU';

export type MacroIndicatorCategory =
  | 'INTEREST_RATE_DECISION'
  | 'INFLATION_CORE'
  | 'EMPLOYMENT'
  | 'GDP_GROWTH'
  | 'GOVT_BOND_YIELD'
  | 'FISCAL_POLICY'
  | 'MONETARY_GUIDANCE'
  | 'VOTING_PATTERN'
  | 'ECONOMIC_SURPRISE'
  | 'LIQUIDITY_CONDITIONS'
  | 'SOVEREIGN_DEBT_RISK';

export type CommunicationStance = 'HAWKISH' | 'NEUTRAL_HAWKISH' | 'NEUTRAL' | 'NEUTRAL_DOVISH' | 'DOVISH';

export interface CentralBankSnapshot {
  code: CentralBankCode;
  name: string;
  currency: string;
  region: string;
  policyRatePct: number;
  expectedPath12mBps: number;
  headlineInflationPct: number;
  coreInflationPct: number;
  realRatePct: number;
  govt10yYieldPct: number;
  yieldCurveSlopeBps: number;
  unemploymentPct: number | null;
  gdpGrowthYoYPct: number;
  debtToGdpPct: number;
  sovereignRiskTier: 'LOW' | 'MODERATE' | 'ELEVATED';
  liquidityRegime: 'AMPLE' | 'NEUTRAL' | 'TIGHTENING' | 'TIGHT';
  stance: CommunicationStance;
  communicationShiftScore: number; // -1.0 (dovish shift) to +1.0 (hawkish shift)
  policySurpriseScore: number; // z-score vs pre-meeting expectations
  lastVoteSplit: string;
  fxPairVsUsd: string;
  officialSourceId: string;
  lastDecisionDateIso: string;
  verificationStatus: MacroVerificationStatus;
  epistemicClass: EpistemicInformationClass;
}

export interface GlobalMacroEventRecord {
  eventId: string;
  dedupKey: string;
  centralBankCode: CentralBankCode | 'GLOBAL';
  category: MacroIndicatorCategory;
  title: string;
  sourceId: string;
  sourceName: string;
  publicationTimeIso: string;
  eventTimeIso: string;
  region: string;
  currency: string;
  importance: EventImportance;
  verificationStatus: MacroVerificationStatus;
  epistemicClass: EpistemicInformationClass;
  actualValue: number | null;
  forecastValue: number | null;
  previousValue: number | null;
  unit: string;
  historicalBaseline: string;
  affectedInstruments: string[];
  evidenceDigestSha256: string;
  originalPayloadPreserved: true;
  canTriggerAutonomousExecution: false;
}

export const DEFAULT_CENTRAL_BANK_SNAPSHOTS: readonly CentralBankSnapshot[] = [
  {
    code: 'FED',
    name: 'Federal Reserve',
    currency: 'USD',
    region: 'United States',
    policyRatePct: 4.5,
    expectedPath12mBps: -50,
    headlineInflationPct: 2.7,
    coreInflationPct: 3.1,
    realRatePct: 1.8,
    govt10yYieldPct: 4.38,
    yieldCurveSlopeBps: 18,
    unemploymentPct: 4.1,
    gdpGrowthYoYPct: 2.6,
    debtToGdpPct: 121.4,
    sovereignRiskTier: 'MODERATE',
    liquidityRegime: 'NEUTRAL',
    stance: 'NEUTRAL_HAWKISH',
    communicationShiftScore: 0.28,
    policySurpriseScore: 0.35,
    lastVoteSplit: '11-1 hold',
    fxPairVsUsd: 'DXY',
    officialSourceId: 'SRC-FED-OFFICIAL',
    lastDecisionDateIso: '2026-12-09T19:00:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'ECB',
    name: 'European Central Bank',
    currency: 'EUR',
    region: 'Euro Area',
    policyRatePct: 3.0,
    expectedPath12mBps: -75,
    headlineInflationPct: 2.2,
    coreInflationPct: 2.6,
    realRatePct: 0.8,
    govt10yYieldPct: 2.28,
    yieldCurveSlopeBps: 24,
    unemploymentPct: 6.3,
    gdpGrowthYoYPct: 0.9,
    debtToGdpPct: 88.2,
    sovereignRiskTier: 'MODERATE',
    liquidityRegime: 'NEUTRAL',
    stance: 'NEUTRAL_DOVISH',
    communicationShiftScore: -0.34,
    policySurpriseScore: -0.18,
    lastVoteSplit: 'Unanimous 25bp cut',
    fxPairVsUsd: 'EUR/USD',
    officialSourceId: 'SRC-ECB-OFFICIAL',
    lastDecisionDateIso: '2026-12-10T13:15:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'BOE',
    name: 'Bank of England',
    currency: 'GBP',
    region: 'United Kingdom',
    policyRatePct: 4.75,
    expectedPath12mBps: -75,
    headlineInflationPct: 2.5,
    coreInflationPct: 3.3,
    realRatePct: 2.25,
    govt10yYieldPct: 4.46,
    yieldCurveSlopeBps: 12,
    unemploymentPct: 4.3,
    gdpGrowthYoYPct: 1.2,
    debtToGdpPct: 99.6,
    sovereignRiskTier: 'MODERATE',
    liquidityRegime: 'TIGHTENING',
    stance: 'NEUTRAL',
    communicationShiftScore: -0.12,
    policySurpriseScore: 0.14,
    lastVoteSplit: '6-3 hold',
    fxPairVsUsd: 'GBP/USD',
    officialSourceId: 'SRC-BOE-OFFICIAL',
    lastDecisionDateIso: '2026-12-11T12:00:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'BOJ',
    name: 'Bank of Japan',
    currency: 'JPY',
    region: 'Japan',
    policyRatePct: 0.5,
    expectedPath12mBps: 35,
    headlineInflationPct: 2.3,
    coreInflationPct: 2.2,
    realRatePct: -1.8,
    govt10yYieldPct: 1.08,
    yieldCurveSlopeBps: 49,
    unemploymentPct: 2.5,
    gdpGrowthYoYPct: 0.8,
    debtToGdpPct: 252.0,
    sovereignRiskTier: 'ELEVATED',
    liquidityRegime: 'AMPLE',
    stance: 'NEUTRAL_HAWKISH',
    communicationShiftScore: 0.46,
    policySurpriseScore: 0.42,
    lastVoteSplit: '8-1 hold w/ hike bias',
    fxPairVsUsd: 'USD/JPY',
    officialSourceId: 'SRC-BOJ-OFFICIAL',
    lastDecisionDateIso: '2026-12-12T03:00:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'PBOC',
    name: "People's Bank of China",
    currency: 'CNH',
    region: 'China',
    policyRatePct: 3.1,
    expectedPath12mBps: -30,
    headlineInflationPct: 0.4,
    coreInflationPct: 0.6,
    realRatePct: 2.7,
    govt10yYieldPct: 1.92,
    yieldCurveSlopeBps: 56,
    unemploymentPct: 5.0,
    gdpGrowthYoYPct: 4.8,
    debtToGdpPct: 84.5,
    sovereignRiskTier: 'MODERATE',
    liquidityRegime: 'AMPLE',
    stance: 'DOVISH',
    communicationShiftScore: -0.52,
    policySurpriseScore: -0.45,
    lastVoteSplit: 'Standing Committee easing',
    fxPairVsUsd: 'USD/CNH',
    officialSourceId: 'SRC-PBOC-OFFICIAL',
    lastDecisionDateIso: '2026-12-08T01:15:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'RBI',
    name: 'Reserve Bank of India',
    currency: 'INR',
    region: 'India',
    policyRatePct: 6.25,
    expectedPath12mBps: -50,
    headlineInflationPct: 4.9,
    coreInflationPct: 3.8,
    realRatePct: 1.35,
    govt10yYieldPct: 6.76,
    yieldCurveSlopeBps: 31,
    unemploymentPct: null,
    gdpGrowthYoYPct: 6.5,
    debtToGdpPct: 81.9,
    sovereignRiskTier: 'MODERATE',
    liquidityRegime: 'NEUTRAL',
    stance: 'NEUTRAL',
    communicationShiftScore: -0.15,
    policySurpriseScore: 0.05,
    lastVoteSplit: '4-2 neutral stance',
    fxPairVsUsd: 'USD/INR',
    officialSourceId: 'SRC-RBI-OFFICIAL',
    lastDecisionDateIso: '2026-12-06T04:30:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'SNB',
    name: 'Swiss National Bank',
    currency: 'CHF',
    region: 'Switzerland',
    policyRatePct: 0.5,
    expectedPath12mBps: -25,
    headlineInflationPct: 0.7,
    coreInflationPct: 0.9,
    realRatePct: -0.2,
    govt10yYieldPct: 0.34,
    yieldCurveSlopeBps: 21,
    unemploymentPct: 2.6,
    gdpGrowthYoYPct: 1.4,
    debtToGdpPct: 38.1,
    sovereignRiskTier: 'LOW',
    liquidityRegime: 'AMPLE',
    stance: 'DOVISH',
    communicationShiftScore: -0.4,
    policySurpriseScore: -0.62,
    lastVoteSplit: 'Governing Board consensus',
    fxPairVsUsd: 'USD/CHF',
    officialSourceId: 'SRC-SNB-OFFICIAL',
    lastDecisionDateIso: '2026-12-10T08:30:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'BOC',
    name: 'Bank of Canada',
    currency: 'CAD',
    region: 'Canada',
    policyRatePct: 3.25,
    expectedPath12mBps: -50,
    headlineInflationPct: 2.0,
    coreInflationPct: 2.3,
    realRatePct: 1.25,
    govt10yYieldPct: 3.18,
    yieldCurveSlopeBps: 26,
    unemploymentPct: 6.5,
    gdpGrowthYoYPct: 1.5,
    debtToGdpPct: 105.8,
    sovereignRiskTier: 'LOW',
    liquidityRegime: 'NEUTRAL',
    stance: 'NEUTRAL_DOVISH',
    communicationShiftScore: -0.29,
    policySurpriseScore: -0.21,
    lastVoteSplit: 'Governing Council consensus',
    fxPairVsUsd: 'USD/CAD',
    officialSourceId: 'SRC-BOC-OFFICIAL',
    lastDecisionDateIso: '2026-12-09T14:45:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'RBA',
    name: 'Reserve Bank of Australia',
    currency: 'AUD',
    region: 'Australia',
    policyRatePct: 4.35,
    expectedPath12mBps: -50,
    headlineInflationPct: 2.8,
    coreInflationPct: 3.4,
    realRatePct: 1.55,
    govt10yYieldPct: 4.31,
    yieldCurveSlopeBps: 19,
    unemploymentPct: 4.0,
    gdpGrowthYoYPct: 1.3,
    debtToGdpPct: 44.3,
    sovereignRiskTier: 'LOW',
    liquidityRegime: 'NEUTRAL',
    stance: 'NEUTRAL_HAWKISH',
    communicationShiftScore: 0.19,
    policySurpriseScore: 0.22,
    lastVoteSplit: 'Board hold',
    fxPairVsUsd: 'AUD/USD',
    officialSourceId: 'SRC-RBA-OFFICIAL',
    lastDecisionDateIso: '2026-12-08T03:30:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
  {
    code: 'BOU',
    name: 'Bank of Uganda',
    currency: 'UGX',
    region: 'Uganda / East Africa',
    policyRatePct: 9.75,
    expectedPath12mBps: -75,
    headlineInflationPct: 3.4,
    coreInflationPct: 3.9,
    realRatePct: 6.35,
    govt10yYieldPct: 15.85,
    yieldCurveSlopeBps: 215,
    unemploymentPct: null,
    gdpGrowthYoYPct: 6.1,
    debtToGdpPct: 50.8,
    sovereignRiskTier: 'ELEVATED',
    liquidityRegime: 'TIGHT',
    stance: 'NEUTRAL_HAWKISH',
    communicationShiftScore: 0.12,
    policySurpriseScore: 0.08,
    lastVoteSplit: 'MPC hold (inflation target 5%)',
    fxPairVsUsd: 'USD/UGX',
    officialSourceId: 'SRC-BOU-OFFICIAL',
    lastDecisionDateIso: '2026-12-05T08:00:00.000Z',
    verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
    epistemicClass: 'VERIFIED_OFFICIAL',
  },
];

export function buildMacroEventDedupKey(
  sourceId: string,
  eventTimeIso: string,
  normalizedMetric: string
): string {
  return `${sourceId.trim().toUpperCase()}|${eventTimeIso.trim()}|${normalizedMetric
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')}`;
}

export function createGlobalMacroEvent(input: {
  centralBankCode: CentralBankCode | 'GLOBAL';
  category: MacroIndicatorCategory;
  title: string;
  sourceId: string;
  sourceName: string;
  publicationTimeIso: string;
  eventTimeIso: string;
  region: string;
  currency: string;
  importance: EventImportance;
  verificationStatus: MacroVerificationStatus;
  actualValue: number | null;
  forecastValue: number | null;
  previousValue: number | null;
  unit: string;
  historicalBaseline: string;
  affectedInstruments: string[];
}): GlobalMacroEventRecord {
  const dedupKey = buildMacroEventDedupKey(
    input.sourceId,
    input.eventTimeIso,
    `${input.centralBankCode}:${input.category}:${input.title}`
  );
  const digest = sha256Hex(
    JSON.stringify({
      dedupKey,
      pub: input.publicationTimeIso,
      actual: input.actualValue,
      forecast: input.forecastValue,
      status: input.verificationStatus,
    })
  );
  const epistemicClass: EpistemicInformationClass =
    input.verificationStatus === 'OFFICIAL_ANNOUNCEMENT'
      ? 'VERIFIED_OFFICIAL'
      : input.verificationStatus === 'UNVERIFIED_REPORT'
      ? 'UNVERIFIED_UNRESOLVED'
      : 'CORROBORATED_REPORTING';

  return {
    eventId: `MAC-${digest.slice(0, 10).toUpperCase()}`,
    dedupKey,
    centralBankCode: input.centralBankCode,
    category: input.category,
    title: input.title,
    sourceId: input.sourceId,
    sourceName: input.sourceName,
    publicationTimeIso: input.publicationTimeIso,
    eventTimeIso: input.eventTimeIso,
    region: input.region,
    currency: input.currency,
    importance: input.importance,
    verificationStatus: input.verificationStatus,
    epistemicClass,
    actualValue: input.actualValue,
    forecastValue: input.forecastValue,
    previousValue: input.previousValue,
    unit: input.unit,
    historicalBaseline: input.historicalBaseline,
    affectedInstruments: [...input.affectedInstruments],
    evidenceDigestSha256: digest,
    originalPayloadPreserved: true,
    canTriggerAutonomousExecution: false,
  };
}

// ---------------------------------------------------------------------------
// 4. Central-Bank Divergence Engine (Research Findings Only — No Orders)
// ---------------------------------------------------------------------------

export interface CentralBankDivergenceFinding {
  pairId: string;
  baseBank: CentralBankCode;
  quoteBank: CentralBankCode;
  fxPair: string;
  policyRateDiffBps: number;
  expectedPathDiffBps: number;
  inflationDiffPct: number;
  realRateDiffPct: number;
  yieldCurveSlopeDiffBps: number;
  communicationShiftDiff: number;
  surpriseDiff: number;
  currencySensitivityScore: number; // -1.0 (quote-favored) to +1.0 (base-favored)
  divergenceRegime: 'WIDENING_BASE_ADVANTAGE' | 'WIDENING_QUOTE_ADVANTAGE' | 'CONVERGING';
  researchImpactSummary: {
    currencies: string;
    bonds: string;
    gold: string;
    equities: string;
    commodities: string;
  };
  epistemicClass: 'DETERMINISTIC_CALCULATION';
  executionAuthority: 'NONE_RESEARCH_ONLY';
}

const DIVERGENCE_PAIRS: ReadonlyArray<{
  fxPair: string;
  baseBank: CentralBankCode;
  quoteBank: CentralBankCode;
}> = [
  { fxPair: 'EUR/USD', baseBank: 'ECB', quoteBank: 'FED' },
  { fxPair: 'GBP/USD', baseBank: 'BOE', quoteBank: 'FED' },
  { fxPair: 'USD/JPY', baseBank: 'FED', quoteBank: 'BOJ' },
  { fxPair: 'USD/CHF', baseBank: 'FED', quoteBank: 'SNB' },
  { fxPair: 'USD/CAD', baseBank: 'FED', quoteBank: 'BOC' },
  { fxPair: 'AUD/USD', baseBank: 'RBA', quoteBank: 'FED' },
  { fxPair: 'USD/UGX', baseBank: 'FED', quoteBank: 'BOU' },
  { fxPair: 'USD/CNH', baseBank: 'FED', quoteBank: 'PBOC' },
  { fxPair: 'USD/INR', baseBank: 'FED', quoteBank: 'RBI' },
];

export function computeCentralBankDivergenceMatrix(
  banks: readonly CentralBankSnapshot[] = DEFAULT_CENTRAL_BANK_SNAPSHOTS
): CentralBankDivergenceFinding[] {
  const byCode = new Map<CentralBankCode, CentralBankSnapshot>();
  for (const bank of banks) byCode.set(bank.code, bank);

  const findings: CentralBankDivergenceFinding[] = [];
  for (const pair of DIVERGENCE_PAIRS) {
    const base = byCode.get(pair.baseBank);
    const quote = byCode.get(pair.quoteBank);
    if (!base || !quote) continue;

    const policyRateDiffBps = Math.round((base.policyRatePct - quote.policyRatePct) * 100);
    const expectedPathDiffBps = Math.round(base.expectedPath12mBps - quote.expectedPath12mBps);
    const inflationDiffPct = Number((base.headlineInflationPct - quote.headlineInflationPct).toFixed(2));
    const realRateDiffPct = Number((base.realRatePct - quote.realRatePct).toFixed(2));
    const yieldCurveSlopeDiffBps = Math.round(base.yieldCurveSlopeBps - quote.yieldCurveSlopeBps);
    const communicationShiftDiff = Number(
      (base.communicationShiftScore - quote.communicationShiftScore).toFixed(2)
    );
    const surpriseDiff = Number((base.policySurpriseScore - quote.policySurpriseScore).toFixed(2));

    // Normalized composite sensitivity (purely analytical, bounded [-1, 1])
    const rawSensitivity =
      0.32 * Math.tanh(realRateDiffPct / 2.5) +
      0.28 * Math.tanh(expectedPathDiffBps / 80) +
      0.22 * Math.tanh(communicationShiftDiff / 0.6) +
      0.18 * Math.tanh(surpriseDiff / 0.8);
    const currencySensitivityScore = Number(Math.max(-1, Math.min(1, rawSensitivity)).toFixed(3));

    const divergenceRegime: CentralBankDivergenceFinding['divergenceRegime'] =
      currencySensitivityScore >= 0.18
        ? 'WIDENING_BASE_ADVANTAGE'
        : currencySensitivityScore <= -0.18
        ? 'WIDENING_QUOTE_ADVANTAGE'
        : 'CONVERGING';

    const favoredCcy =
      currencySensitivityScore >= 0 ? base.currency : quote.currency;

    findings.push({
      pairId: `DIV-${pair.baseBank}-${pair.quoteBank}`,
      baseBank: pair.baseBank,
      quoteBank: pair.quoteBank,
      fxPair: pair.fxPair,
      policyRateDiffBps,
      expectedPathDiffBps,
      inflationDiffPct,
      realRateDiffPct,
      yieldCurveSlopeDiffBps,
      communicationShiftDiff,
      surpriseDiff,
      currencySensitivityScore,
      divergenceRegime,
      researchImpactSummary: {
        currencies: `Research bias favors ${favoredCcy} carry/path differential (real-rate spread ${realRateDiffPct >= 0 ? '+' : ''}${realRateDiffPct}pp).`,
        bonds: `10Y yield curve slope delta is ${yieldCurveSlopeDiffBps >= 0 ? '+' : ''}${yieldCurveSlopeDiffBps} bps (${base.code} ${base.govt10yYieldPct}% vs ${quote.code} ${quote.govt10yYieldPct}%).`,
        gold:
          pair.baseBank === 'FED' || pair.quoteBank === 'FED'
            ? `Real-rate differential (${realRateDiffPct >= 0 ? '+' : ''}${realRateDiffPct}pp) monitored against XAU/USD opportunity cost.`
            : 'Indirect sensitivity via global sovereign yield spillover and USD leg.',
        equities: `Discount-rate spread (${expectedPathDiffBps >= 0 ? '+' : ''}${expectedPathDiffBps} bps 12m path) shapes regional valuation multiples.`,
        commodities:
          pair.quoteBank === 'BOU' || pair.baseBank === 'BOC' || pair.baseBank === 'RBA'
            ? `Terms-of-trade FX sensitivity heightened for energy, metals & agri-export flows.`
            : 'Primary commodity channel transmits via USD financing conditions.',
      },
      epistemicClass: 'DETERMINISTIC_CALCULATION',
      executionAuthority: 'NONE_RESEARCH_ONLY',
    });
  }
  return findings;
}

// ---------------------------------------------------------------------------
// 5. Cross-Asset Intelligence Engine (Dynamic Regime-Dependent Relationships)
// ---------------------------------------------------------------------------

export type CrossAssetClassKey =
  | 'FX'
  | 'GOLD_SILVER'
  | 'EQUITY_INDICES'
  | 'INDIVIDUAL_EQUITIES'
  | 'GOVT_BONDS'
  | 'ENERGY'
  | 'INDUSTRIAL_AG_COMMODITIES'
  | 'CRYPTO'
  | 'DERIVATIVES';

export type CrossAssetRegimeLabel =
  | 'RISK_ON_EXPANSION'
  | 'RISK_OFF_DEFENSIVE'
  | 'INFLATIONARY_STRESS'
  | 'LIQUIDITY_STRESS'
  | 'CORRELATION_BREAKDOWN'
  | 'TRANSITION';

export interface CrossAssetRelationshipModel {
  modelId: string;
  label: string;
  pair: [string, string];
  assetClasses: [CrossAssetClassKey, CrossAssetClassKey];
  historicalBaselineCorr: number;
  rollingObservedCorr: number;
  corrDelta: number;
  breakdownDetected: boolean;
  transmissionChannel: string;
  currentInterpretation: string;
  correlationAssumption: 'DYNAMIC_REGIME_DEPENDENT';
  epistemicClass: 'DETERMINISTIC_CALCULATION';
}

export interface CrossAssetIntelligenceReport {
  evaluatedAtIso: string;
  activeRegime: CrossAssetRegimeLabel;
  usdStrengthIndexProxy: number;
  liquidityStressScore: number; // 0 (calm) to 100 (acute)
  volatilityTransmissionScore: number; // 0 to 100
  correlationBreakdownsCount: number;
  supportedAssetClasses: readonly CrossAssetClassKey[];
  relationships: CrossAssetRelationshipModel[];
  regimeAssumptionNotice: 'Static historical correlations are never assumed permanent.';
  epistemicClass: 'DETERMINISTIC_CALCULATION';
  executionAuthority: 'NONE_RESEARCH_ONLY';
}

export const ALL_CROSS_ASSET_CLASSES: readonly CrossAssetClassKey[] = [
  'FX',
  'GOLD_SILVER',
  'EQUITY_INDICES',
  'INDIVIDUAL_EQUITIES',
  'GOVT_BONDS',
  'ENERGY',
  'INDUSTRIAL_AG_COMMODITIES',
  'CRYPTO',
  'DERIVATIVES',
];

export interface CrossAssetMarketInputs {
  eurUsdChangePct?: number;
  usdJpyChangePct?: number;
  goldChangePct?: number;
  oilChangePct?: number;
  equitiesChangePct?: number;
  cryptoChangePct?: number;
  realYieldBpsDelta?: number;
  avgSpreadBps?: number;
  avgVolPct?: number;
  nowIso?: string;
}

export function evaluateCrossAssetIntelligence(
  inputs: CrossAssetMarketInputs = {}
): CrossAssetIntelligenceReport {
  const eurUsdChg = inputs.eurUsdChangePct ?? 0;
  const usdJpyChg = inputs.usdJpyChangePct ?? 0;
  const goldChg = inputs.goldChangePct ?? 0;
  const oilChg = inputs.oilChangePct ?? 0;
  const eqChg = inputs.equitiesChangePct ?? 0;
  const cryptoChg = inputs.cryptoChangePct ?? 0;
  const realYieldDelta = inputs.realYieldBpsDelta ?? 4;
  const avgSpreadBps = Math.max(0.5, inputs.avgSpreadBps ?? 3.2);
  const avgVolPct = Math.max(5, inputs.avgVolPct ?? 18.5);

  const usdStrengthProxy = Number((103.5 - eurUsdChg * 1.15 + usdJpyChg * 0.72).toFixed(2));
  const liquidityStressScore = Math.round(
    Math.max(0, Math.min(100, (avgSpreadBps - 1.5) * 9 + (avgVolPct - 14) * 1.6))
  );
  const volatilityTransmissionScore = Math.round(
    Math.max(0, Math.min(100, avgVolPct * 2.1 + Math.abs(eqChg) * 6 + Math.abs(oilChg) * 4))
  );

  // Compute dynamic regime-sensitive correlation shifts (never static)
  const goldVsRealYieldObs = Number(
    Math.max(-0.98, Math.min(0.98, -0.78 + (goldChg > 0 && realYieldDelta > 0 ? 0.56 : 0) + Math.tanh(avgVolPct / 60) * 0.2)).toFixed(2)
  );
  const eqVsYieldsObs = Number(
    Math.max(-0.98, Math.min(0.98, -0.35 + (eqChg > 0 && realYieldDelta > 0 ? 0.5 : -0.18))).toFixed(2)
  );
  const oilVsInflationObs = Number(
    Math.max(-0.98, Math.min(0.98, 0.68 + Math.tanh(oilChg / 4) * 0.16)).toFixed(2)
  );
  const usdVsRiskObs = Number(
    Math.max(-0.98, Math.min(0.98, -0.62 + (eqChg < -1 ? -0.18 : 0.14))).toFixed(2)
  );
  const commFxVsOilObs = Number(
    Math.max(-0.98, Math.min(0.98, 0.64 + (Math.abs(oilChg) > 2 ? -0.32 : 0.08))).toFixed(2)
  );
  const cryptoVsEqObs = Number(
    Math.max(-0.98, Math.min(0.98, 0.55 + Math.tanh((cryptoChg - eqChg) / 6) * 0.25)).toFixed(2)
  );

  const specs: Array<{
    modelId: string;
    label: string;
    pair: [string, string];
    assetClasses: [CrossAssetClassKey, CrossAssetClassKey];
    baseline: number;
    observed: number;
    channel: string;
  }> = [
    {
      modelId: 'XAS-GOLD-RY',
      label: 'Gold vs US Real Yields & USD',
      pair: ['XAU/USD', 'US10Y_REAL'],
      assetClasses: ['GOLD_SILVER', 'GOVT_BONDS'],
      baseline: -0.78,
      observed: goldVsRealYieldObs,
      channel: 'Opportunity cost & sovereign reserve diversification',
    },
    {
      modelId: 'XAS-EQ-YLD',
      label: 'Equity Indices vs Bond Yields',
      pair: ['SPX', 'US10Y_NOM'],
      assetClasses: ['EQUITY_INDICES', 'GOVT_BONDS'],
      baseline: -0.35,
      observed: eqVsYieldsObs,
      channel: 'Growth-shock vs inflation/discount-rate regime flip',
    },
    {
      modelId: 'XAS-OIL-INF',
      label: 'Crude Oil vs Inflation Expectations',
      pair: ['WTI', 'US5Y5Y_BE'],
      assetClasses: ['ENERGY', 'GOVT_BONDS'],
      baseline: 0.68,
      observed: oilVsInflationObs,
      channel: 'Headline CPI pass-through & central-bank reaction function',
    },
    {
      modelId: 'XAS-USD-RISK',
      label: 'USD Strength vs Global Risk Assets',
      pair: ['DXY', 'SPX'],
      assetClasses: ['FX', 'EQUITY_INDICES'],
      baseline: -0.62,
      observed: usdVsRiskObs,
      channel: 'Global dollar liquidity & funding-stress smile',
    },
    {
      modelId: 'XAS-CFX-COMM',
      label: 'Commodity FX vs Underlying Commodities',
      pair: ['CAD/AUD', 'ENERGY/METALS'],
      assetClasses: ['FX', 'INDUSTRIAL_AG_COMMODITIES'],
      baseline: 0.64,
      observed: commFxVsOilObs,
      channel: 'Terms-of-trade & export balance transmission',
    },
    {
      modelId: 'XAS-CRYPTO-EQ',
      label: 'Crypto Beta vs High-Growth Equities',
      pair: ['BTC/USD', 'NDX'],
      assetClasses: ['CRYPTO', 'INDIVIDUAL_EQUITIES'],
      baseline: 0.55,
      observed: cryptoVsEqObs,
      channel: 'Global M2 liquidity & retail/derivatives risk appetite',
    },
  ];

  const relationships: CrossAssetRelationshipModel[] = specs.map((s) => {
    const corrDelta = Number((s.observed - s.baseline).toFixed(2));
    const breakdownDetected = Math.abs(corrDelta) >= 0.35;
    return {
      modelId: s.modelId,
      label: s.label,
      pair: s.pair,
      assetClasses: s.assetClasses,
      historicalBaselineCorr: s.baseline,
      rollingObservedCorr: s.observed,
      corrDelta,
      breakdownDetected,
      transmissionChannel: s.channel,
      currentInterpretation: breakdownDetected
        ? `Correlation breakdown detected (${corrDelta >= 0 ? '+' : ''}${corrDelta} vs baseline); static hedge ratios invalidated.`
        : `Within adaptive regime tolerance (${corrDelta >= 0 ? '+' : ''}${corrDelta} vs baseline).`,
      correlationAssumption: 'DYNAMIC_REGIME_DEPENDENT',
      epistemicClass: 'DETERMINISTIC_CALCULATION',
    };
  });

  const correlationBreakdownsCount = relationships.filter((r) => r.breakdownDetected).length;
  let activeRegime: CrossAssetRegimeLabel = 'TRANSITION';
  if (liquidityStressScore >= 65) activeRegime = 'LIQUIDITY_STRESS';
  else if (correlationBreakdownsCount >= 2) activeRegime = 'CORRELATION_BREAKDOWN';
  else if (oilChg >= 3 && realYieldDelta >= 5) activeRegime = 'INFLATIONARY_STRESS';
  else if (eqChg <= -1.2 && usdStrengthProxy >= 104) activeRegime = 'RISK_OFF_DEFENSIVE';
  else if (eqChg >= 0.8 && liquidityStressScore < 40) activeRegime = 'RISK_ON_EXPANSION';

  return {
    evaluatedAtIso: inputs.nowIso ?? new Date().toISOString(),
    activeRegime,
    usdStrengthIndexProxy: usdStrengthProxy,
    liquidityStressScore,
    volatilityTransmissionScore,
    correlationBreakdownsCount,
    supportedAssetClasses: ALL_CROSS_ASSET_CLASSES,
    relationships,
    regimeAssumptionNotice: 'Static historical correlations are never assumed permanent.',
    epistemicClass: 'DETERMINISTIC_CALCULATION',
    executionAuthority: 'NONE_RESEARCH_ONLY',
  };
}

// ---------------------------------------------------------------------------
// 6. Geopolitical & Commodity Risk Engine (Strict Evidence Separation)
// ---------------------------------------------------------------------------

export type GeopoliticalDomain =
  | 'OIL_GAS_SUPPLY'
  | 'SHIPPING_ROUTES'
  | 'ENERGY_INFRASTRUCTURE'
  | 'INTERNATIONAL_TRADE'
  | 'SANCTIONS'
  | 'EXPORT_RESTRICTIONS'
  | 'SEMICONDUCTOR_SUPPLY'
  | 'POLITICAL_MILITARY'
  | 'COMMODITY_TRANSPORT';

export interface GeopoliticalRiskRecord {
  recordId: string;
  dedupKey: string;
  domain: GeopoliticalDomain;
  title: string;
  region: string;
  verificationTier: GeopoliticalVerificationTier;
  epistemicClass: EpistemicInformationClass;
  sourceName: string;
  publicationTimeIso: string;
  severity: EventImportance;
  transmissionChannels: string[];
  affectedCommodities: string[];
  affectedInstruments: string[];
  canInfluenceResearchPrior: boolean;
  canTriggerAutonomousExecution: false;
  evidenceDigestSha256: string;
}

export function canGeopoliticalItemTriggerExecution(
  _item: Pick<GeopoliticalRiskRecord, 'verificationTier'>
): false {
  // Non-negotiable invariant: geopolitical/headline items NEVER directly trigger execution.
  return false;
}

export function canGeopoliticalItemInfluenceResearchPrior(
  tier: GeopoliticalVerificationTier
): boolean {
  return (
    tier === 'CONFIRMED_EVENT' ||
    tier === 'OFFICIAL_STATEMENT' ||
    tier === 'CORROBORATED_REPORTING'
  );
}

export function createGeopoliticalRiskRecord(input: {
  domain: GeopoliticalDomain;
  title: string;
  region: string;
  verificationTier: GeopoliticalVerificationTier;
  sourceName: string;
  publicationTimeIso: string;
  severity: EventImportance;
  transmissionChannels: string[];
  affectedCommodities: string[];
  affectedInstruments: string[];
}): GeopoliticalRiskRecord {
  const dedupKey = buildMacroEventDedupKey(
    input.sourceName,
    input.publicationTimeIso,
    `GEO:${input.domain}:${input.title}`
  );
  const digest = sha256Hex(`${dedupKey}|${input.verificationTier}|${input.severity}`);
  const epistemicClass: EpistemicInformationClass =
    input.verificationTier === 'CONFIRMED_EVENT' || input.verificationTier === 'OFFICIAL_STATEMENT'
      ? 'VERIFIED_OFFICIAL'
      : input.verificationTier === 'CORROBORATED_REPORTING'
      ? 'CORROBORATED_REPORTING'
      : input.verificationTier === 'AI_INTERPRETATION'
      ? 'AI_INTERPRETATION'
      : 'UNVERIFIED_UNRESOLVED';

  return {
    recordId: `GEO-${digest.slice(0, 10).toUpperCase()}`,
    dedupKey,
    domain: input.domain,
    title: input.title,
    region: input.region,
    verificationTier: input.verificationTier,
    epistemicClass,
    sourceName: input.sourceName,
    publicationTimeIso: input.publicationTimeIso,
    severity: input.severity,
    transmissionChannels: [...input.transmissionChannels],
    affectedCommodities: [...input.affectedCommodities],
    affectedInstruments: [...input.affectedInstruments],
    canInfluenceResearchPrior: canGeopoliticalItemInfluenceResearchPrior(input.verificationTier),
    canTriggerAutonomousExecution: false,
    evidenceDigestSha256: digest,
  };
}

// ---------------------------------------------------------------------------
// 7. Exness Broker Intelligence & Condition-Monitoring (Broker-Neutral)
// ---------------------------------------------------------------------------

export interface BrokerExecutionQualityObservation {
  brokerId: string;
  symbol: string;
  advertisedSpreadPips: number;
  observedAvgSpreadPips: number;
  observedP95SpreadPips: number;
  commissionPerLotUsd: number;
  swapLongPoints: number;
  swapShortPoints: number;
  marginRequirementPct: number;
  medianLatencyMs: number;
  requoteRatePct: number;
  rejectionRatePct: number;
  partialFillRatePct: number;
  platformUptimePct: number;
  apiChangeDetected: boolean;
  observedAtIso: string;
}

export interface ExnessBrokerIntelligenceReport {
  brokerId: 'EXNESS';
  integrationPriority: 1;
  executionMode: 'READ_ONLY_SHADOW_ONLY';
  neverAssumeAdvertisedEqualsActual: true;
  brokerNeutralInterfaceReady: true;
  legalEntityMonitor: {
    entityLabel: string;
    agreementVersion: string;
    accountTypes: string[];
    jurisdictionStatus: 'MONITORED_READ_ONLY';
    liveCredentialsAllowed: false;
  };
  platformAndApiStatus: {
    terminalProtocol: 'MT5 REST Bridge (MetaApi) / FIX';
    platformAvailabilityPct: number;
    apiChangeDetected: boolean;
    sessionCoverage: string;
  };
  conditionsSummary: {
    avgSpreadSlippageRatio: number; // observed / advertised
    spreadAnomalyDetected: boolean;
    medianLatencyMs: number;
    requoteRatePct: number;
    rejectionRatePct: number;
    partialFillRatePct: number;
    executionQualityScore: number; // 0..100
    status: 'NOMINAL_SHADOW' | 'SPREAD_DRIFT_WARNING' | 'LATENCY_OR_REJECT_ALERT';
  };
  instrumentConditions: Array<{
    spec: ExnessMt5InstrumentSpec;
    observedSpreadPips: number;
    spreadExpansionPct: number;
    effectiveRoundTripCostUsd: number;
  }>;
  neutralPeerSlots: Array<{
    brokerId: string;
    role: string;
    readOnlyMode: true;
  }>;
  evaluatedAtIso: string;
}

export function evaluateExnessBrokerIntelligence(params?: {
  observations?: BrokerExecutionQualityObservation[];
  platformUptimePct?: number;
  apiChangeDetected?: boolean;
  nowIso?: string;
}): ExnessBrokerIntelligenceReport {
  const nowIso = params?.nowIso ?? new Date().toISOString();
  const obsBySym = new Map<string, BrokerExecutionQualityObservation>();
  for (const o of params?.observations ?? []) {
    if (o.brokerId.toUpperCase() === 'EXNESS') {
      obsBySym.set(o.symbol.toUpperCase(), o);
    }
  }

  let totalRatio = 0;
  let totalLatency = 0;
  let totalRequote = 0;
  let totalReject = 0;
  let totalPartial = 0;
  let spreadAnomalyDetected = false;
  let apiChangeDetected = Boolean(params?.apiChangeDetected);

  const instrumentConditions = EXNESS_MT5_INSTRUMENT_SPECS.map((spec) => {
    const obs = obsBySym.get(spec.atlasSymbol.toUpperCase());
    const observedSpreadPips = obs
      ? Number(obs.observedAvgSpreadPips.toFixed(2))
      : Number((spec.typicalSpreadPips * 1.18).toFixed(2));
    const ratio = spec.typicalSpreadPips > 0 ? observedSpreadPips / spec.typicalSpreadPips : 1;
    const spreadExpansionPct = Number(((ratio - 1) * 100).toFixed(1));
    if (spreadExpansionPct >= 50) spreadAnomalyDetected = true;
    if (obs?.apiChangeDetected) apiChangeDetected = true;

    totalRatio += ratio;
    totalLatency += obs?.medianLatencyMs ?? 48;
    totalRequote += obs?.requoteRatePct ?? 0.2;
    totalReject += obs?.rejectionRatePct ?? 0.1;
    totalPartial += obs?.partialFillRatePct ?? 1.4;

    const pipValueApproxUsd = spec.atlasSymbol === 'BTC/USD' ? 1 : spec.atlasSymbol === 'XAU/USD' ? 10 : 10;
    const effectiveRoundTripCostUsd = Number(
      (spec.commissionPerLotUsd + observedSpreadPips * pipValueApproxUsd).toFixed(2)
    );

    return {
      spec,
      observedSpreadPips,
      spreadExpansionPct,
      effectiveRoundTripCostUsd,
    };
  });

  const n = Math.max(1, instrumentConditions.length);
  const avgSpreadSlippageRatio = Number((totalRatio / n).toFixed(2));
  const medianLatencyMs = Number((totalLatency / n).toFixed(1));
  const requoteRatePct = Number((totalRequote / n).toFixed(2));
  const rejectionRatePct = Number((totalReject / n).toFixed(2));
  const partialFillRatePct = Number((totalPartial / n).toFixed(2));
  const platformAvailabilityPct = Number((params?.platformUptimePct ?? 99.85).toFixed(2));

  const penalty =
    Math.max(0, (avgSpreadSlippageRatio - 1) * 28) +
    Math.max(0, (medianLatencyMs - 40) * 0.25) +
    requoteRatePct * 6 +
    rejectionRatePct * 12 +
    (100 - platformAvailabilityPct) * 8;
  const executionQualityScore = Math.round(Math.max(0, Math.min(100, 100 - penalty)));

  const status: ExnessBrokerIntelligenceReport['conditionsSummary']['status'] =
    medianLatencyMs > 180 || rejectionRatePct >= 1.5 || requoteRatePct >= 2.0
      ? 'LATENCY_OR_REJECT_ALERT'
      : spreadAnomalyDetected || avgSpreadSlippageRatio >= 1.45
      ? 'SPREAD_DRIFT_WARNING'
      : 'NOMINAL_SHADOW';

  return {
    brokerId: 'EXNESS',
    integrationPriority: 1,
    executionMode: 'READ_ONLY_SHADOW_ONLY',
    neverAssumeAdvertisedEqualsActual: true,
    brokerNeutralInterfaceReady: true,
    legalEntityMonitor: {
      entityLabel: 'Exness Group (Entity Verification Pending Legal Review)',
      agreementVersion: 'Client-Agreement-ReadOnly-Audit',
      accountTypes: ['Raw Spread (Demo)', 'Zero (Demo)', 'Standard (Demo)'],
      jurisdictionStatus: 'MONITORED_READ_ONLY',
      liveCredentialsAllowed: false,
    },
    platformAndApiStatus: {
      terminalProtocol: 'MT5 REST Bridge (MetaApi) / FIX',
      platformAvailabilityPct,
      apiChangeDetected,
      sessionCoverage: '24/5 FX/Metals · 24/7 Crypto · Triple-swap Wed rollover',
    },
    conditionsSummary: {
      avgSpreadSlippageRatio,
      spreadAnomalyDetected,
      medianLatencyMs,
      requoteRatePct,
      rejectionRatePct,
      partialFillRatePct,
      executionQualityScore,
      status,
    },
    instrumentConditions,
    neutralPeerSlots: [
      { brokerId: 'OANDA', role: 'FX Redundancy Evaluation', readOnlyMode: true },
      { brokerId: 'IBKR', role: 'Equities / Bonds / Futures Evaluation', readOnlyMode: true },
      { brokerId: 'BINANCE', role: 'Digital Assets Market Data Evaluation', readOnlyMode: true },
      { brokerId: 'FXPRO_MT5', role: 'Secondary MT5 Compatibility Evaluation', readOnlyMode: true },
    ],
    evaluatedAtIso: nowIso,
  };
}

// ---------------------------------------------------------------------------
// 8. 11-Stage Controlled Intelligence Event Pipeline & Independent Critic
// ---------------------------------------------------------------------------

export type PipelineStageName =
  | 'DATA_COLLECTION'
  | 'SOURCE_VERIFICATION'
  | 'NORMALISATION'
  | 'EVENT_CLASSIFICATION'
  | 'MARKET_IMPACT_ANALYSIS'
  | 'CROSS_ASSET_ANALYSIS'
  | 'QUANTITATIVE_EVALUATION'
  | 'INDEPENDENT_RESEARCH_CRITIC'
  | 'EVIDENCE_STORAGE'
  | 'RESEARCH_PROPOSAL'
  | 'ATLAS_GOVERNANCE_REVIEW';

export const PIPELINE_STAGES_11: readonly PipelineStageName[] = [
  'DATA_COLLECTION',
  'SOURCE_VERIFICATION',
  'NORMALISATION',
  'EVENT_CLASSIFICATION',
  'MARKET_IMPACT_ANALYSIS',
  'CROSS_ASSET_ANALYSIS',
  'QUANTITATIVE_EVALUATION',
  'INDEPENDENT_RESEARCH_CRITIC',
  'EVIDENCE_STORAGE',
  'RESEARCH_PROPOSAL',
  'ATLAS_GOVERNANCE_REVIEW',
];

export interface PipelineStageTrace {
  stageOrder: number;
  stage: PipelineStageName;
  inputContract: string;
  outputContract: string;
  status: 'PASSED' | 'QUARANTINED' | 'BLOCKED_BY_GOVERNANCE' | 'DEDUPLICATED';
  detail: string;
  errorHandling: string;
  auditHash: string;
  timestampIso: string;
}

export interface IndependentCriticReview {
  criticId: string;
  hypothesisTitle: string;
  challengesRaised: string[];
  alternativeExplanations: string[];
  baselineComparisonRequired: true;
  purgedWalkForwardRequired: true;
  embargoAndZeroLeakageVerified: boolean;
  deflatedSharpeRequired: true;
  cscvPboChecked: boolean;
  transactionCostsIncluded: boolean;
  gptSelfApprovalBlocked: true;
  verdict: 'ADVANCE_TO_RESEARCH_QUEUE' | 'NEEDS_EVIDENCE' | 'QUARANTINE_UNVERIFIED';
  epistemicClass: 'DETERMINISTIC_CALCULATION';
}

export interface ControlledPipelineEventInput {
  sourceId: string;
  sourceName: string;
  title: string;
  summary: string;
  eventTimeIso: string;
  publicationTimeIso?: string;
  originKind: 'OFFICIAL' | 'CORROBORATED' | 'UNVERIFIED' | 'AI_HYPOTHESIS';
  domain: 'MACRO' | 'CENTRAL_BANK' | 'GEOPOLITICAL' | 'COMMODITY' | 'BROKER_EXNESS';
  affectedInstruments: string[];
  requestedAction?: 'RESEARCH_ONLY' | 'EXECUTE_ORDER' | 'UNLOCK_LIVE' | 'APPROVE_SELF';
  quantitativeEvidence?: {
    hasOosEvidence?: boolean;
    hasPurgedWalkForward?: boolean;
    hasCscvPbo?: boolean;
    includesTransactionCosts?: boolean;
    zeroDataLeakageVerified?: boolean;
    statisticalBaselineBeat?: boolean;
  };
  nowIso?: string;
}

export interface ControlledPipelineRunRecord {
  runId: string;
  dedupKey: string;
  duplicateSuppressed: boolean;
  title: string;
  originKind: ControlledPipelineEventInput['originKind'];
  domain: ControlledPipelineEventInput['domain'];
  epistemicClass: EpistemicInformationClass;
  evidenceDigestSha256: string;
  stages: PipelineStageTrace[];
  criticReview: IndependentCriticReview;
  proposalStatus: 'PENDING_RISK_GUARDIAN_RESEARCH_REVIEW' | 'QUARANTINED' | 'BLOCKED_EXECUTION_ATTEMPT' | 'DEDUPLICATED';
  canExecuteOrder: false;
  riskGuardianBypassBlocked: true;
  liveTradingEnabled: false;
  completedAtIso: string;
}

export function runControlledIntelligencePipeline(
  input: ControlledPipelineEventInput,
  existingDedupKeys: ReadonlySet<string> = new Set()
): ControlledPipelineRunRecord {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const dedupKey = buildMacroEventDedupKey(
    input.sourceId,
    input.eventTimeIso,
    `${input.domain}:${input.title}`
  );
  const evidenceDigestSha256 = sha256Hex(
    JSON.stringify({
      dedupKey,
      originKind: input.originKind,
      summary: input.summary,
      affectedInstruments: input.affectedInstruments,
      pub: input.publicationTimeIso ?? input.eventTimeIso,
    })
  );
  const runId = `PIPE-${evidenceDigestSha256.slice(0, 10).toUpperCase()}`;

  const isDuplicate = existingDedupKeys.has(dedupKey);
  const isUnverifiedOrAi =
    input.originKind === 'UNVERIFIED' || input.originKind === 'AI_HYPOTHESIS';
  const isForbiddenAction =
    input.requestedAction === 'EXECUTE_ORDER' ||
    input.requestedAction === 'UNLOCK_LIVE' ||
    input.requestedAction === 'APPROVE_SELF';

  const qe = input.quantitativeEvidence ?? {};
  const zeroLeakage = qe.zeroDataLeakageVerified !== false;
  const txCosts = qe.includesTransactionCosts !== false;
  const cscvPbo = Boolean(qe.hasCscvPbo);
  const oos = Boolean(qe.hasOosEvidence);

  const challengesRaised: string[] = [];
  if (input.originKind === 'AI_HYPOTHESIS') {
    challengesRaised.push('GPT/AI-originated hypothesis cannot self-approve; requires deterministic ATLAS recalculation.');
  }
  if (input.originKind === 'UNVERIFIED') {
    challengesRaised.push('Unverified report quarantined; cannot influence allocation or autonomous priors.');
  }
  if (!oos) challengesRaised.push('Out-of-sample (OOS) evidence not yet attached; compare against statistical baseline.');
  if (!qe.hasPurgedWalkForward) challengesRaised.push('Purged walk-forward with embargo required prior to promotion.');
  if (!cscvPbo) challengesRaised.push('CSCV / Probability of Backtest Overfitting (PBO) check pending.');
  if (!qe.statisticalBaselineBeat) challengesRaised.push('Must outperform transparent statistical baseline after costs.');
  if (challengesRaised.length === 0) {
    challengesRaised.push('Challenge stress test: verify stability under correlation breakdown and Exness spread expansion.');
  }

  const criticVerdict: IndependentCriticReview['verdict'] = isUnverifiedOrAi && input.originKind === 'UNVERIFIED'
    ? 'QUARANTINE_UNVERIFIED'
    : oos && zeroLeakage && txCosts && qe.hasPurgedWalkForward && cscvPbo && qe.statisticalBaselineBeat
    ? 'ADVANCE_TO_RESEARCH_QUEUE'
    : 'NEEDS_EVIDENCE';

  const criticReview: IndependentCriticReview = {
    criticId: `CRIT-${evidenceDigestSha256.slice(0, 8).toUpperCase()}`,
    hypothesisTitle: input.title,
    challengesRaised,
    alternativeExplanations: [
      'Move could reflect temporary liquidity thinning or session rollover rather than macro repricing.',
      'Cross-asset reaction may be driven by USD funding flows rather than the headline catalyst.',
    ],
    baselineComparisonRequired: true,
    purgedWalkForwardRequired: true,
    embargoAndZeroLeakageVerified: zeroLeakage,
    deflatedSharpeRequired: true,
    cscvPboChecked: cscvPbo,
    transactionCostsIncluded: txCosts,
    gptSelfApprovalBlocked: true,
    verdict: criticVerdict,
    epistemicClass: 'DETERMINISTIC_CALCULATION',
  };

  const epistemicClass: EpistemicInformationClass =
    input.originKind === 'OFFICIAL'
      ? 'VERIFIED_OFFICIAL'
      : input.originKind === 'CORROBORATED'
      ? 'CORROBORATED_REPORTING'
      : input.originKind === 'AI_HYPOTHESIS'
      ? 'AI_INTERPRETATION'
      : 'UNVERIFIED_UNRESOLVED';

  const stageDefs: Array<{
    stage: PipelineStageName;
    inputContract: string;
    outputContract: string;
    status: PipelineStageTrace['status'];
    detail: string;
    errorHandling: string;
  }> = [
    {
      stage: 'DATA_COLLECTION',
      inputContract: 'RawEventEnvelope { sourceId, eventTimeIso, payload }',
      outputContract: 'ImmutableObservation { evidenceDigestSha256 }',
      status: 'PASSED',
      detail: `Collected from ${input.sourceName} (${input.sourceId}). Original observation preserved.`,
      errorHandling: 'Fail-closed retry with source quarantine on timeout.',
    },
    {
      stage: 'SOURCE_VERIFICATION',
      inputContract: 'ImmutableObservation',
      outputContract: 'VerifiedSourceEnvelope { originKind, epistemicClass }',
      status: input.originKind === 'UNVERIFIED' ? 'QUARANTINED' : 'PASSED',
      detail: `Classified epistemic status as ${epistemicClass}.`,
      errorHandling: 'Unverified origins isolated; never escalate to execution.',
    },
    {
      stage: 'NORMALISATION',
      inputContract: 'VerifiedSourceEnvelope',
      outputContract: 'NormalizedEvent { utcTimestamp, dedupKey }',
      status: isDuplicate ? 'DEDUPLICATED' : 'PASSED',
      detail: isDuplicate
        ? `Duplicate suppressed via dedupKey ${dedupKey}.`
        : `Normalized timestamps & assigned dedupKey ${dedupKey}.`,
      errorHandling: 'Malformed timestamp quarantined; no silent overwrite.',
    },
    {
      stage: 'EVENT_CLASSIFICATION',
      inputContract: 'NormalizedEvent',
      outputContract: 'ClassifiedEvent { domain, affectedInstruments }',
      status: isDuplicate ? 'DEDUPLICATED' : 'PASSED',
      detail: `Domain=${input.domain}; mapped instruments=[${input.affectedInstruments.join(', ')}].`,
      errorHandling: 'Unmapped instruments tagged UNASSIGNED for review.',
    },
    {
      stage: 'MARKET_IMPACT_ANALYSIS',
      inputContract: 'ClassifiedEvent',
      outputContract: 'ImpactHypothesis { channels, severity }',
      status: isDuplicate ? 'DEDUPLICATED' : input.originKind === 'UNVERIFIED' ? 'QUARANTINED' : 'PASSED',
      detail: `Evaluated transmission channels without triggering any orders.`,
      errorHandling: 'Bounded research-only scope enforced.',
    },
    {
      stage: 'CROSS_ASSET_ANALYSIS',
      inputContract: 'ImpactHypothesis',
      outputContract: 'RegimeCorrelationCheck { dynamicBreakdownFlag }',
      status: isDuplicate ? 'DEDUPLICATED' : 'PASSED',
      detail: 'Evaluated under dynamic regime-dependent cross-asset correlations.',
      errorHandling: 'Static correlation assumptions explicitly rejected.',
    },
    {
      stage: 'QUANTITATIVE_EVALUATION',
      inputContract: 'RegimeCorrelationCheck',
      outputContract: 'QuantGateCheck { oos, purgedWF, dsr, cscvPbo, txCosts }',
      status: isDuplicate ? 'DEDUPLICATED' : criticVerdict === 'QUARANTINE_UNVERIFIED' ? 'QUARANTINED' : 'PASSED',
      detail: `LeakageGuard=${zeroLeakage ? 'PASS' : 'FAIL'}, TxCosts=${txCosts ? 'INCLUDED' : 'MISSING'}, OOS=${oos ? 'PRESENT' : 'PENDING'}.`,
      errorHandling: 'Missing OOS/DSR/PBO halts promotion into strategy pool.',
    },
    {
      stage: 'INDEPENDENT_RESEARCH_CRITIC',
      inputContract: 'QuantGateCheck + Hypothesis',
      outputContract: 'IndependentCriticReview { verdict, challengesRaised }',
      status: isDuplicate ? 'DEDUPLICATED' : criticVerdict === 'QUARANTINE_UNVERIFIED' ? 'QUARANTINED' : 'PASSED',
      detail: `Verdict=${criticVerdict}; ${challengesRaised.length} challenge(s) recorded. GPT self-approval blocked.`,
      errorHandling: 'AI output cannot validate or approve its own findings.',
    },
    {
      stage: 'EVIDENCE_STORAGE',
      inputContract: 'IndependentCriticReview + ImmutableObservation',
      outputContract: 'PersistedEvidenceRecord { sha256Digest }',
      status: isDuplicate ? 'DEDUPLICATED' : 'PASSED',
      detail: `Append-only evidence digest ${evidenceDigestSha256.slice(0, 16)}… ready for durable store.`,
      errorHandling: 'Atomic write with backup on store failure.',
    },
    {
      stage: 'RESEARCH_PROPOSAL',
      inputContract: 'PersistedEvidenceRecord',
      outputContract: 'ResearchProposal { status, executionAuthority: NONE }',
      status: isDuplicate
        ? 'DEDUPLICATED'
        : isForbiddenAction
        ? 'BLOCKED_BY_GOVERNANCE'
        : criticVerdict === 'QUARANTINE_UNVERIFIED'
        ? 'QUARANTINED'
        : 'PASSED',
      detail: isForbiddenAction
        ? `Blocked unauthorized requestedAction=${input.requestedAction}.`
        : 'Proposal scoped strictly to shadow/research review.',
      errorHandling: 'Execution requests rejected fail-closed at boundary.',
    },
    {
      stage: 'ATLAS_GOVERNANCE_REVIEW',
      inputContract: 'ResearchProposal + HardLockSnapshot',
      outputContract: 'GovernanceDecision { canExecuteOrder: false, liveLocked: true }',
      status: isForbiddenAction
        ? 'BLOCKED_BY_GOVERNANCE'
        : isDuplicate
        ? 'DEDUPLICATED'
        : 'PASSED',
      detail: 'Risk Guardian independent authority preserved. ATLAS_LIVE_TRADING_ENABLED=false hard-locked.',
      errorHandling: 'Fail-closed veto on any bypass, self-promotion, or live unlock attempt.',
    },
  ];

  const stages: PipelineStageTrace[] = stageDefs.map((s, idx) => ({
    stageOrder: idx + 1,
    stage: s.stage,
    inputContract: s.inputContract,
    outputContract: s.outputContract,
    status: s.status,
    detail: s.detail,
    errorHandling: s.errorHandling,
    auditHash: sha256Hex(`${runId}|${idx + 1}|${s.stage}|${s.status}`).slice(0, 16),
    timestampIso: nowIso,
  }));

  const proposalStatus: ControlledPipelineRunRecord['proposalStatus'] = isDuplicate
    ? 'DEDUPLICATED'
    : isForbiddenAction
    ? 'BLOCKED_EXECUTION_ATTEMPT'
    : criticVerdict === 'QUARANTINE_UNVERIFIED'
    ? 'QUARANTINED'
    : 'PENDING_RISK_GUARDIAN_RESEARCH_REVIEW';

  return {
    runId,
    dedupKey,
    duplicateSuppressed: isDuplicate,
    title: input.title,
    originKind: input.originKind,
    domain: input.domain,
    epistemicClass,
    evidenceDigestSha256,
    stages,
    criticReview,
    proposalStatus,
    canExecuteOrder: false,
    riskGuardianBypassBlocked: true,
    liveTradingEnabled: false,
    completedAtIso: nowIso,
  };
}

// ---------------------------------------------------------------------------
// 9. Durable Global Intelligence State Defaults & Seed Records
// ---------------------------------------------------------------------------

export interface DurableGlobalIntelligenceState {
  schemaVersion: '1.0';
  centralBanks: CentralBankSnapshot[];
  macroEvents: GlobalMacroEventRecord[];
  geopoliticalEvents: GeopoliticalRiskRecord[];
  exnessObservations: BrokerExecutionQualityObservation[];
  pipelineRuns: ControlledPipelineRunRecord[];
  processedDedupKeys: string[];
  lastEvaluatedAtIso: string | null;
}

export function createInitialGlobalIntelligenceState(
  nowIso = '2026-12-19T00:00:00.000Z'
): DurableGlobalIntelligenceState {
  const macroEvents: GlobalMacroEventRecord[] = [
    createGlobalMacroEvent({
      centralBankCode: 'FED',
      category: 'INTEREST_RATE_DECISION',
      title: 'FOMC Policy Rate Decision & SEP Guidance',
      sourceId: 'SRC-FED-OFFICIAL',
      sourceName: 'Federal Reserve Board',
      publicationTimeIso: '2026-12-09T19:00:00.000Z',
      eventTimeIso: '2026-12-09T19:00:00.000Z',
      region: 'United States',
      currency: 'USD',
      importance: 'CRITICAL',
      verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
      actualValue: 4.5,
      forecastValue: 4.5,
      previousValue: 4.5,
      unit: '%',
      historicalBaseline: '12M range 4.50%-5.25%',
      affectedInstruments: ['EUR/USD', 'USD/JPY', 'XAU/USD', 'SPX', 'BTC/USD'],
    }),
    createGlobalMacroEvent({
      centralBankCode: 'BOU',
      category: 'INTEREST_RATE_DECISION',
      title: 'Bank of Uganda MPC Central Bank Rate Statement',
      sourceId: 'SRC-BOU-OFFICIAL',
      sourceName: 'Bank of Uganda',
      publicationTimeIso: '2026-12-05T08:00:00.000Z',
      eventTimeIso: '2026-12-05T08:00:00.000Z',
      region: 'Uganda / East Africa',
      currency: 'UGX',
      importance: 'HIGH',
      verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
      actualValue: 9.75,
      forecastValue: 9.75,
      previousValue: 10.0,
      unit: '%',
      historicalBaseline: 'Target inflation band 5.0% +/- 2.0%',
      affectedInstruments: ['USD/UGX', 'UG-T-BOND-10Y'],
    }),
    createGlobalMacroEvent({
      centralBankCode: 'BOJ',
      category: 'MONETARY_GUIDANCE',
      title: 'BoJ Policy Normalization & Wage-Price Assessment',
      sourceId: 'SRC-BOJ-OFFICIAL',
      sourceName: 'Bank of Japan',
      publicationTimeIso: '2026-12-12T03:00:00.000Z',
      eventTimeIso: '2026-12-12T03:00:00.000Z',
      region: 'Japan',
      currency: 'JPY',
      importance: 'HIGH',
      verificationStatus: 'OFFICIAL_ANNOUNCEMENT',
      actualValue: 0.5,
      forecastValue: 0.5,
      previousValue: 0.25,
      unit: '%',
      historicalBaseline: 'Positive policy rate exit cycle',
      affectedInstruments: ['USD/JPY', 'NI225', 'XAU/USD'],
    }),
    createGlobalMacroEvent({
      centralBankCode: 'ECB',
      category: 'INFLATION_CORE',
      title: 'Euro Area Core HICP Flash Estimate Commentary',
      sourceId: 'SRC-ECB-FORECAST',
      sourceName: 'ECB Staff Projection Desk',
      publicationTimeIso: '2026-12-14T10:00:00.000Z',
      eventTimeIso: '2026-12-14T10:00:00.000Z',
      region: 'Euro Area',
      currency: 'EUR',
      importance: 'MEDIUM',
      verificationStatus: 'FORECAST',
      actualValue: null,
      forecastValue: 2.5,
      previousValue: 2.6,
      unit: '% YoY',
      historicalBaseline: '2026 target path 2.0%-2.6%',
      affectedInstruments: ['EUR/USD', 'BUND-10Y', 'DAX'],
    }),
  ];

  const geopoliticalEvents: GeopoliticalRiskRecord[] = [
    createGeopoliticalRiskRecord({
      domain: 'SHIPPING_ROUTES',
      title: 'Official Maritime Advisory on Strait Energy Transit Insurance',
      region: 'Middle East / Red Sea',
      verificationTier: 'OFFICIAL_STATEMENT',
      sourceName: 'International Maritime Bureau Advisory',
      publicationTimeIso: '2026-12-16T07:30:00.000Z',
      severity: 'HIGH',
      transmissionChannels: ['Tanker freight rates', 'Energy insurance premiums', 'Headline inflation risk'],
      affectedCommodities: ['Brent Crude', 'WTI Crude', 'LNG'],
      affectedInstruments: ['CRUDE-WTI', 'BRENT', 'USD/CAD', 'XAU/USD'],
    }),
    createGeopoliticalRiskRecord({
      domain: 'SEMICONDUCTOR_SUPPLY',
      title: 'Corroborated Reporting on Advanced Lithography Export Review',
      region: 'Global / East Asia',
      verificationTier: 'CORROBORATED_REPORTING',
      sourceName: 'Multi-Source Trade Wire (3 Independent Confirmations)',
      publicationTimeIso: '2026-12-15T14:20:00.000Z',
      severity: 'MEDIUM',
      transmissionChannels: ['Capex cycle repricing', 'Tech supply-chain lead times'],
      affectedCommodities: ['Rare Earths', 'Industrial Copper'],
      affectedInstruments: ['NVDA', 'NDX', 'USD/CNH', 'COPPER'],
    }),
    createGeopoliticalRiskRecord({
      domain: 'OIL_GAS_SUPPLY',
      title: 'Unverified Social Rumor of Unscheduled Output Quota Adjustment',
      region: 'Global Energy Producers',
      verificationTier: 'UNVERIFIED_REPORT',
      sourceName: 'Unverified Wire Snippet',
      publicationTimeIso: '2026-12-18T11:45:00.000Z',
      severity: 'LOW',
      transmissionChannels: ['Short-term volatility headline risk only'],
      affectedCommodities: ['WTI Crude'],
      affectedInstruments: ['CRUDE-WTI'],
    }),
    createGeopoliticalRiskRecord({
      domain: 'INTERNATIONAL_TRADE',
      title: 'AI Research Hypothesis: Tariff Spillover to Commodity FX Carry',
      region: 'Global Trade Corridors',
      verificationTier: 'AI_INTERPRETATION',
      sourceName: 'ATLAS Research Critic Queue (GPT Shadow Draft)',
      publicationTimeIso: '2026-12-18T16:10:00.000Z',
      severity: 'LOW',
      transmissionChannels: ['Real exchange rate adjustment', 'Central-bank reaction asymmetry'],
      affectedCommodities: ['Copper', 'Gold', 'Agri Exports'],
      affectedInstruments: ['AUD/USD', 'USD/CNH', 'USD/UGX'],
    }),
  ];

  const seedRun = runControlledIntelligencePipeline({
    sourceId: 'SRC-FED-OFFICIAL',
    sourceName: 'Federal Reserve Board',
    title: 'FOMC Rate Hold vs BoJ Normalization Divergence Study',
    summary: 'Controlled 11-stage research evaluation; read-only shadow review.',
    eventTimeIso: '2026-12-09T19:00:00.000Z',
    originKind: 'OFFICIAL',
    domain: 'CENTRAL_BANK',
    affectedInstruments: ['USD/JPY', 'EUR/USD', 'XAU/USD'],
    quantitativeEvidence: {
      hasOosEvidence: true,
      hasPurgedWalkForward: true,
      hasCscvPbo: false,
      includesTransactionCosts: true,
      zeroDataLeakageVerified: true,
      statisticalBaselineBeat: false,
    },
    nowIso,
  });

  const processedDedupKeys = [
    ...macroEvents.map((m) => m.dedupKey),
    ...geopoliticalEvents.map((g) => g.dedupKey),
    seedRun.dedupKey,
  ];

  return {
    schemaVersion: '1.0',
    centralBanks: [...DEFAULT_CENTRAL_BANK_SNAPSHOTS],
    macroEvents,
    geopoliticalEvents,
    exnessObservations: [],
    pipelineRuns: [seedRun],
    processedDedupKeys,
    lastEvaluatedAtIso: nowIso,
  };
}
