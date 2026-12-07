// Pure Domain Specification Catalog — Reconciles Master Development Roadmap v1.0,
// Risk Guardian 2.0 Phase 0 Crosswalk, and EADI Phase 0B Experience Architecture
// with verified repository state. Zero I/O, zero side effects.

import type { DeskTab } from '../types/atlas';

export type MasterGateStatus =
  | 'PROPOSED'
  | 'IN PROGRESS'
  | 'IMPLEMENTED'
  | 'TESTING'
  | 'VALIDATED'
  | 'ACCEPTED';

export interface MasterTrimesterSpec {
  id: 'T1' | 'T2' | 'T3';
  name: string;
  focus: string;
  proposedDuration: string;
  scope: string;
  expectedOutcome: string;
  liveAuthorityGate: string;
}

export interface MasterPhaseSpec {
  phaseNumber: number;
  phaseLabel: string;
  trimesterId: 'T1' | 'T2' | 'T3';
  engineeringFocus: string;
  estimatedDuration: string;
  gateStatus: MasterGateStatus;
  runtimeCaveat: string;
  verifiedEvidence: string[];
  openGaps: string[];
}

export interface RiskGuardianSubsystemSpec {
  id:
    | 'RG-01'
    | 'RG-02'
    | 'RG-03'
    | 'RG-04'
    | 'RG-05'
    | 'RG-06'
    | 'RG-07'
    | 'RG-08'
    | 'RG-09'
    | 'RG-10'
    | 'RG-11'
    | 'RG-12'
    | 'RG-13';
  name: string;
  responsibility: string;
  mappedPaths: string[];
  status: 'IMPLEMENTED' | 'PARTIAL' | 'PLANNED';
  targetRgPhase: string;
}

export interface RiskGuardianForensicLead {
  leadNumber: number;
  title: string;
  status: 'RESOLVED' | 'PARTIAL_OPEN' | 'ISOLATED';
  verifiedEvidence: string;
  remainingAction: string;
}

export interface EadiPrimaryModuleSpec {
  moduleNumber: number;
  name: string;
  routeSlug: string;
  domainPurpose: string;
  mappedDeskTabs: DeskTab[];
  mappedComponents: string[];
  alignmentStatus: 'ALIGNED' | 'VERIFIED' | 'PARTIAL';
  phaseAction: string;
}

export interface ArchitectureSpecsSummary {
  posture: 'RESEARCH_SHADOW_PAPER_ONLY';
  liveTradingEnabled: false;
  defaultCalendarTimezone: 'Africa/Kampala (UTC+3)';
  canonicalStorageTimezone: 'UTC';
  trimestersCount: number;
  masterPhasesCount: number;
  validatedPhasesCount: number;
  rgSubsystemsCount: number;
  rgImplementedCount: number;
  forensicLeadsResolvedOrIsolatedCount: number;
  forensicLeadsOpenPartialCount: number;
  eadiModulesCount: number;
  mappedDeskTabsCount: number;
  masterPhase3RuntimeCaveat: string;
  phase4PrimaryBlocker: string;
  geminiArchVersion: 'ATLAS-GEMINI-ARCH-001 v1.0';
  geminiComponentsCount: number;
  geminiPhasesCount: number;
  geminiBlockersCount: number;
  geminiLiveTradingLock: 'ATLAS_LIVE_TRADING_ENABLED=false';
  ppaieVersion: 'ATLAS-PPAIE v1.0';
  ppaieModulesCount: number;
}

export interface GeminiArchComponentSpec {
  componentNumber: number;
  name: string;
  specTargetPath: string;
  mappedRepoPath: string;
  specification: string;
  status: 'IMPLEMENTED' | 'PARTIAL';
}

export interface GeminiForbiddenActionRule {
  id: string;
  category: 'BROKER_VAULT' | 'EXECUTION' | 'RISK_GUARDIAN' | 'GOVERNANCE';
  prohibitedAction: string;
  enforcementLayer: string;
}

export interface GeminiEvaluationArmSpec {
  armId: 'ARM_A' | 'ARM_B' | 'ARM_C';
  name: string;
  configuration: string;
  primaryQuestion: string;
}

export interface GeminiArchPhaseSpec {
  phaseNumber: number;
  phaseLabel: string;
  dependenciesAndFiles: string[];
  acceptanceEvidence: string;
  riskAndRollback: string;
  status: 'VALIDATED' | 'IMPLEMENTED' | 'ACTIVE_SHADOW' | 'READY_PENDING_KEY';
}

export interface GeminiArchBlockerSpec {
  blockerId: 'BLOCKER_1' | 'BLOCKER_2' | 'BLOCKER_3';
  title: string;
  requirement: string;
  atlasWorkspaceStatus: string;
}

export const MASTER_PHASE_GATE_LIFECYCLE: readonly MasterGateStatus[] = [
  'PROPOSED',
  'IN PROGRESS',
  'IMPLEMENTED',
  'TESTING',
  'VALIDATED',
  'ACCEPTED',
];

export const RG_DECISION_TAXONOMY = [
  'APPROVE',
  'APPROVE_WITH_RESTRICTIONS',
  'WAIT',
  'REJECT',
  'RESTRICT',
  'SUSPEND',
  'HALT',
  'REASSESS',
] as const;

export const EADI_PROVENANCE_TAGS = [
  'LIVE',
  'PAPER',
  'SHADOW',
  'SIMULATED',
  'SYNTHETIC',
  'HISTORICAL',
  'STALE',
  'UNAVAILABLE',
  'UNVERIFIED',
] as const;

export const MASTER_TRIMESTERS: readonly MasterTrimesterSpec[] = [
  {
    id: 'T1',
    name: 'Trimester 1 — Foundation & Sensory Development',
    focus: 'Architecture, DDD Contracts, Event Bus, Persistence, Market Data & RG0',
    proposedDuration: '4–6 months',
    scope:
      'System architecture & domain boundaries, core infrastructure, persistence & event bus, market data acquisition & quality, market perception, Market Intelligence foundations, security & governance.',
    expectedOutcome:
      'Foundational OS capable of acquiring, validating, processing, storing, and distributing reliable market telemetry.',
    liveAuthorityGate: 'Disabled (L0–L2 Research / Paper / Shadow only)',
  },
  {
    id: 'T2',
    name: 'Trimester 2 — Intelligence & Research Development',
    focus: 'Analytical Core, CIEE Discovery, Strategy Engine & Statistical Validation',
    proposedDuration: '5–7 months',
    scope:
      'Analytical Core, Pure Price Action, CIEE concept discovery, Strategy Engine, statistical edge identification, walk-forward, Monte Carlo, shadow evaluation, intermarket analysis, regime detection.',
    expectedOutcome:
      'Evidence-based intelligence capable of generating, evaluating, ranking, and rejecting opportunities without compromising capital.',
    liveAuthorityGate: 'Disabled (L0–L2 Research / Paper / Shadow only)',
  },
  {
    id: 'T3',
    name: 'Trimester 3 — Autonomy & Controlled Evolution',
    focus: 'Risk Guardian 2.0, Portfolio, Execution, Learning, EADI UI & Gate Sign-Off',
    proposedDuration: '4–6 months',
    scope:
      'Risk Guardian 2.0, Portfolio Intelligence, Execution Engine, Learning Engine, autonomous decision orchestration, broker connectivity, reconciliation, controlled paper trading, operational readiness, progressive autonomy authorization.',
    expectedOutcome:
      'Mature system capable of progressively earning higher autonomy only after independent evidence-based approval.',
    liveAuthorityGate: 'Completion of Trimester 3 does NOT auto-authorize live trading',
  },
];

export const MASTER_ROADMAP_PHASES: readonly MasterPhaseSpec[] = [
  {
    phaseNumber: 0,
    phaseLabel: 'Phase 0',
    trimesterId: 'T1',
    engineeringFocus: 'Repository Discovery & Source Verification',
    estimatedDuration: '1–2 weeks',
    gateStatus: 'VALIDATED',
    runtimeCaveat: 'Pending final Owner Sign-Off across RG0 (Section T) & EADI Phase 0B map.',
    verifiedEvidence: [
      'docs/PHASE_0_ACCEPTANCE.md (12/12 V0 baseline gate)',
      'docs/RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md',
      'docs/EADI_PHASE0_EXPERIENCE_ARCHITECTURE.md',
      'src/server/phase0Acceptance.test.ts',
    ],
    openGaps: [
      'Confirm Owner sign-off on Risk Guardian 2.0 Section T policy & EADI 11-module consolidation.',
    ],
  },
  {
    phaseNumber: 1,
    phaseLabel: 'Phase 1',
    trimesterId: 'T1',
    engineeringFocus: 'Foundation & Architectural Contracts',
    estimatedDuration: '2–4 weeks',
    gateStatus: 'VALIDATED',
    runtimeCaveat: 'TypeScript domain purity & division boundaries enforced in CI.',
    verifiedEvidence: [
      'ATLAS/ 10-division modular monolith & divisions/risk_guardian/index.ts',
      'scripts/check_domain_purity.ts (npm run lint:domain)',
      'src/domain/contracts.ts & src/domain/authSecurity.ts',
      'ATLAS/tests/security/dependencyBoundariesAndLocks.test.ts',
    ],
    openGaps: [
      'Enforce Python import-linter checks when backend .venv is provisioned.',
    ],
  },
  {
    phaseNumber: 2,
    phaseLabel: 'Phase 2',
    trimesterId: 'T1',
    engineeringFocus: 'Core Intelligence Infrastructure',
    estimatedDuration: '3–5 weeks',
    gateStatus: 'VALIDATED',
    runtimeCaveat: '11-stage Central Orchestrator & outbox relay active in TypeScript runtime.',
    verifiedEvidence: [
      'ATLAS/core/orchestrator/centralOrchestrator.ts',
      'ATLAS/intelligence/contracts/intelligenceResult.ts',
      'src/domain/eventOutboxCatalog.ts (44 entities)',
      'src/domain/mccTelemetry.ts (57 event specs) & outboxRelayWorker.ts',
    ],
    openGaps: [
      'Standardize RG-01..RG-13 schemaVersion "2.0.0" event envelopes.',
    ],
  },
  {
    phaseNumber: 3,
    phaseLabel: 'Phase 3',
    trimesterId: 'T1',
    engineeringFocus: 'Data Persistence & Event Infrastructure',
    estimatedDuration: '3–5 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat:
      'TS JSON/JSONL runtime + V1 readiness (phase3Readiness.ts) verified; PostgreSQL 15 / Redis 7 sidecar (.venv absent) stays on disk only.',
    verifiedEvidence: [
      'src/lib/durableServerStore.ts (atomic JSON + AES-256-GCM DR backups)',
      'src/server/services/ledgerArchiveService.ts (ledger-archive.jsonl)',
      'src/domain/phase3Readiness.ts & src/domain/auditChain.ts',
      'backend/alembic/versions/0001..0002 & backend/app/models.py (on disk)',
    ],
    openGaps: [
      'Provision .venv, PostgreSQL 15 & Redis 7 and execute transactional repository cutover before marking Master Phase 3 ACCEPTED.',
    ],
  },
  {
    phaseNumber: 4,
    phaseLabel: 'Phase 4',
    trimesterId: 'T1',
    engineeringFocus: 'Market Data & Quality',
    estimatedDuration: '4–6 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat:
      'OHLCV normalization, weekend isolation, per-symbol sequences & RG-04 Monthly/7–90d Economic Calendar pass tests; PG historical bar persistence open.',
    verifiedEvidence: [
      'src/domain/marketInfrastructure.ts & src/domain/gmosCalendar.ts (EAT UTC+3)',
      'src/domain/economicCalendar.ts & src/components/EconomicCalendarPanel.tsx (RG-04)',
      'src/lib/marketDataConnectors.ts (Coinbase, Kraken, ECB/Frankfurter, Yahoo)',
      'src/server/services/marketEngineService.ts (SESSION_CLOSED + lastSequenceBySymbol)',
      'src/server/pidcpRegression.test.ts',
    ],
    openGaps: [
      'Ingest live external unscheduled macro-news wires & move historical bars off MAX_BARS=240 JSON into durable time-series storage.',
    ],
  },
  {
    phaseNumber: 5,
    phaseLabel: 'Phase 5',
    trimesterId: 'T2',
    engineeringFocus: 'Market Intelligence',
    estimatedDuration: '4–6 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'Session, regime, volatility & intermarket knowledge graph operational in shadow/paper mode.',
    verifiedEvidence: [
      'src/domain/arateEngine.ts & src/domain/soiEngine.ts',
      'src/domain/adaptiveIntelligence.ts & totalMarketIntelligence.ts',
      'ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts',
    ],
    openGaps: [
      'Feed live unscheduled macro-event risk and verified cross-asset correlation shocks into RG-03/RG-04.',
    ],
  },
  {
    phaseNumber: 6,
    phaseLabel: 'Phase 6',
    trimesterId: 'T2',
    engineeringFocus: 'Analytical Core & CIEE',
    estimatedDuration: '6–8 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'MCDE v1.1.0 (Structural + FVG + Liquidity Sweep) active; calibration gate holds posteriors withheld while OOS N < 30.',
    verifiedEvidence: [
      'ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts (MCDE v1.1.0)',
      'src/domain/ciee/ (families.ts, detectors.ts, obFsm.ts, dossierBuilder.ts)',
      'src/domain/smcStructureEngine.ts, alaiIntelligence.ts, ibfiIntelligence.ts',
      'src/domain/quantAnalytics.ts (GARCH(1,1), OU, Kaufman ER, causal pivots)',
    ],
    openGaps: [
      'Accumulate genuine closed-bar OOS sample history N >= 30 so evaluateCalibrationGate() passes organically.',
    ],
  },
  {
    phaseNumber: 7,
    phaseLabel: 'Phase 7',
    trimesterId: 'T2',
    engineeringFocus: 'Adaptive & Strategy Intelligence',
    estimatedDuration: '6–8 weeks',
    gateStatus: 'TESTING',
    runtimeCaveat: '4-way utility arbitration & friction checks implemented; empirical OOS proof ongoing.',
    verifiedEvidence: [
      'src/domain/strategyOrchestrator.ts & src/domain/ciee/decisionLifecycle.ts',
      'src/domain/liquiditySweepPocStrategies.ts & dualLaneStrategies.ts',
      'src/domain/strategyBacktester.ts',
    ],
    openGaps: [
      'Resolve sub-hourly churn suppression & document multi-regime friction-adjusted OOS attribution.',
    ],
  },
  {
    phaseNumber: 8,
    phaseLabel: 'Phase 8',
    trimesterId: 'T3',
    engineeringFocus: 'Risk Guardian (v1.0 -> RG 2.0)',
    estimatedDuration: '6–8 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'v1.0 8-step ECDSA P-256 grants, MCDE FVG/Liquidity Sweep veto & 3-state Kill Switch verified; RG 2.0 at Phase 0/Implemented.',
    verifiedEvidence: [
      'src/domain/riskAuthorization.ts & src/lib/riskSigningAuthority.ts',
      'ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts -> Risk Guardian Pipeline',
      'src/domain/killSwitchFsm.ts & src/domain/riskInvariants.ts',
      'src/domain/atlasCeiIntelligence.ts',
      'docs/RISK_GUARDIAN_2_0_PHASE0_CROSSWALK.md (RG-01..RG-13)',
    ],
    openGaps: [
      'Complete live Postgres persistence across RG-01..RG-13 & finalize RG-09 command signatures post-sign-off.',
    ],
  },
  {
    phaseNumber: 9,
    phaseLabel: 'Phase 9',
    trimesterId: 'T3',
    engineeringFocus: 'Portfolio Intelligence',
    estimatedDuration: '4–6 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'Paper portfolio accounting, 5 capital buckets, 0.25x Kelly & USD+UGX URA projections active.',
    verifiedEvidence: [
      'src/domain/paperTradingEngine.ts & src/domain/portfolioSizing.ts',
      'src/domain/atlasCeiIntelligence.ts & src/domain/uraTaxLedger.ts',
      'src/domain/mccTelemetry.ts (buildFinancialLedgerProjection)',
    ],
    openGaps: [
      'Unify portfolio correlation stress tests cleanly with RG-05 factor cluster limits.',
    ],
  },
  {
    phaseNumber: 10,
    phaseLabel: 'Phase 10',
    trimesterId: 'T3',
    engineeringFocus: 'Execution Engine (Exness Priority)',
    estimatedDuration: '5–7 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'Strictly locked to Paper/Sandbox/Demo-Read-Only only (ATLAS_LIVE_TRADING_ENABLED="false").',
    verifiedEvidence: [
      'src/domain/orderLifecycleFsm.ts (12-state FSM, UNKNOWN freeze)',
      'src/domain/brokerIntegration.ts & brokerCapabilityRegistry.ts',
      'src/domain/fxproMt5Connector.ts & bridge/fxpro_mt5/ (Phase D2 Read-Only Demo)',
      'src/lib/brokerExecutionAdapters.ts & brokerCredentialVault.ts',
      'src/server/routes/riskAndPaper.routes.ts & fxproMt5.routes.ts',
    ],
    openGaps: [
      'Verify Exness & FxPro MT5 demo terminal connectivity in Windows bridge and execute drop-copy reconciliation soak before Gate F.',
    ],
  },
  {
    phaseNumber: 11,
    phaseLabel: 'Phase 11',
    trimesterId: 'T3',
    engineeringFocus: 'Learning & Research Intelligence',
    estimatedDuration: '5–7 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'Shadow learning, SMS 7-detector drift monitor, PIDCP PF01-PF16 forensics & AACI attribution verified.',
    verifiedEvidence: [
      'src/domain/smsMonitor.ts (Lifecycle vs Operational Health)',
      'ATLAS/divisions/analytical_intelligence/PnLForensicsEngine.tsx (PF01-PF16)',
      'src/domain/excursionLabeler.ts & forensicBacktester.ts',
      'src/domain/qrlResearchEngine.ts & aaciEngine.ts',
      'src/server/services/aaciService.ts',
    ],
    openGaps: [
      'Complete automated ablation benchmarks & collect N >= 30 genuine calibration outcomes.',
    ],
  },
  {
    phaseNumber: 12,
    phaseLabel: 'Phase 12',
    trimesterId: 'T3',
    engineeringFocus: 'Command Centre & Operational Intelligence (EADI)',
    estimatedDuration: '4–6 weeks',
    gateStatus: 'IMPLEMENTED',
    runtimeCaveat: 'All 21 active workspace tabs mapped onto 11 EADI primary modules with Ctrl/Cmd+K Quick Jump, ProvenanceBadge, and RG-04 Event Calendar.',
    verifiedEvidence: [
      'src/App.tsx, WorkspaceSidebar.tsx, Header.tsx, CommandPaletteModal.tsx, MasterCommandCentre.tsx',
      'src/components/HourlyPnLD3Chart.tsx, RiskDesk.tsx, EconomicCalendarPanel.tsx, ExecutionDesk.tsx',
      'docs/EADI_PHASE0_EXPERIENCE_ARCHITECTURE.md (11 modules / 21 tabs)',
    ],
    openGaps: [
      'Persist custom per-operator saved multi-pane workspace presets in Postgres/Firestore.',
    ],
  },
  {
    phaseNumber: 13,
    phaseLabel: 'Phase 13',
    trimesterId: 'T3',
    engineeringFocus: 'Integration, Validation & Operational Readiness',
    estimatedDuration: '6–10 weeks',
    gateStatus: 'TESTING',
    runtimeCaveat: '57+ Vitest suites & Release Gates A–F framework active; multi-day PG/broker soak still pending.',
    verifiedEvidence: [
      'src/domain/phase3Readiness.ts (Release Gates A–F, 7 Runbooks)',
      'src/server/phase3ProductionHardening.test.ts & mccEndToEnd.test.ts',
      'src/server/pidcpRegression.test.ts',
    ],
    openGaps: [
      'Complete live Postgres/Redis soak, Exness sandbox soak & independent URA/Gate F sign-offs before L3.',
    ],
  },
];

export const RISK_GUARDIAN_2_0_SUBSYSTEMS: readonly RiskGuardianSubsystemSpec[] = [
  {
    id: 'RG-01',
    name: 'Intelligence Gateway',
    responsibility: 'Collects typed cross-domain frames with provenance, correlationId, and staleness checks.',
    mappedPaths: ['src/server/services/telemetryProjectionService.ts', 'src/server/services/aaciService.ts'],
    status: 'PARTIAL',
    targetRgPhase: 'RG1',
  },
  {
    id: 'RG-02',
    name: 'Unified Risk Context Engine',
    responsibility: 'Maintains timestamped market, portfolio, strategy, execution, and operational risk snapshots.',
    mappedPaths: ['src/server/state/atlasRuntime.ts', 'src/domain/atlasCeiIntelligence.ts'],
    status: 'PARTIAL',
    targetRgPhase: 'RG2',
  },
  {
    id: 'RG-03',
    name: 'Market Risk Intelligence',
    responsibility: 'Monitors GARCH volatility, spread/liquidity shocks, correlation clusters, and regime shifts.',
    mappedPaths: ['src/domain/mccTelemetry.ts', 'src/domain/tradingIntelligence.ts', 'src/domain/arateEngine.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG3',
  },
  {
    id: 'RG-04',
    name: 'Event Risk Intelligence',
    responsibility: 'Evaluates 11-category Monthly/Weekly/Daily/7–90d calendar (UTC stored, EAT rendered) + unscheduled news.',
    mappedPaths: ['src/domain/economicCalendar.ts', 'src/domain/mccTelemetry.ts (evaluateMacroCalendarAndShockGuard)', 'src/domain/gmosCalendar.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG6',
  },
  {
    id: 'RG-05',
    name: 'Portfolio Risk Engine',
    responsibility: 'Enforces exposure, VaR99/CVaR99, drawdown, margin, concentration, and 5 capital bucket budgets.',
    mappedPaths: ['src/domain/paperTradingEngine.ts', 'src/domain/atlasCeiIntelligence.ts', 'src/domain/portfolioSizing.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG3',
  },
  {
    id: 'RG-06',
    name: 'Strategy Supervision',
    responsibility: 'Monitors strategy operational health, candidate validity, throttling, restrictions, and quarantine.',
    mappedPaths: ['src/domain/smsMonitor.ts', 'src/domain/masGovernance.ts', 'src/server/services/autopilotService.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG3 / RG7',
  },
  {
    id: 'RG-07',
    name: 'Execution Risk Monitor',
    responsibility: 'Tracks 12-state Order FSM, fills, Markout_tau slippage, venue health, and UNKNOWN reconciliation freezes.',
    mappedPaths: ['src/domain/orderLifecycleFsm.ts', 'src/domain/brokerIntegration.ts', 'src/domain/productionValidation.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG3 / RG7',
  },
  {
    id: 'RG-08',
    name: 'Risk Decision Engine',
    responsibility: 'Outputs explicit 8-decision taxonomy (APPROVE..REASSESS) across 22 dimensions with hard policy overrides.',
    mappedPaths: ['src/domain/riskAuthorization.ts (classifyRiskGuardianDecision8)'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG3',
  },
  {
    id: 'RG-09',
    name: 'Command Policy Engine',
    responsibility: 'Issues signed, scoped, short-TTL bounded commands (REQUEST_*, RESTRICT_*, SUSPEND_*, TRIGGER_*). Never mints trade grants.',
    mappedPaths: ['src/domain/mccTelemetry.ts (MccCommandRecord)', 'src/domain/aaciContracts.ts', 'src/server/routes/mcc.routes.ts'],
    status: 'PARTIAL',
    targetRgPhase: 'RG4',
  },
  {
    id: 'RG-10',
    name: 'Independent Authorization Service',
    responsibility: 'Issues and atomically verifies single-use ECDSA P-256 grants with 96-bit CSPRNG nonces; fails closed.',
    mappedPaths: ['src/domain/riskAuthorization.ts', 'src/lib/riskSigningAuthority.ts', 'src/server/routes/riskAndPaper.routes.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG5',
  },
  {
    id: 'RG-11',
    name: 'Continuous Risk Monitor',
    responsibility: 'Continuously re-evaluates working brackets, OCO exits, regime shifts, and portfolio drawdown.',
    mappedPaths: ['src/server/workers/marketLoopWorker.ts', 'src/server/services/aaciService.ts'],
    status: 'PARTIAL',
    targetRgPhase: 'RG7',
  },
  {
    id: 'RG-12',
    name: 'Audit & Evidence Ledger',
    responsibility: 'Maintains tamper-evident SHA-256 hash-chained records and append-only pre-eviction JSONL archival.',
    mappedPaths: ['src/domain/auditChain.ts', 'src/server/services/ledgerArchiveService.ts', 'src/lib/durableServerStore.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG1..RG9',
  },
  {
    id: 'RG-13',
    name: 'Risk Governance',
    responsibility: 'Governs policy versions, 7-role RBAC permissions, maker-checker SoD, and Live Trading Hard Lock.',
    mappedPaths: ['src/domain/masGovernance.ts', 'src/domain/authSecurity.ts', 'src/domain/phase3Readiness.ts'],
    status: 'IMPLEMENTED',
    targetRgPhase: 'RG0 / RG4 / RG9',
  },
];

export const RISK_GUARDIAN_FORENSIC_LEADS: readonly RiskGuardianForensicLead[] = [
  {
    leadNumber: 1,
    title: 'Legacy paper state override',
    status: 'RESOLVED',
    verifiedEvidence: 'server.ts one-shot clean boot archived pre-reset state (atlas-state.phase1.5-forensic-archive.json) to flat $10M baseline.',
    remainingAction: 'Closed — verify backup archive retention under ops DR schedule.',
  },
  {
    leadNumber: 2,
    title: 'AACI daily P&L mapping',
    status: 'RESOLVED',
    verifiedEvidence: 'aaciService.ts maps dailyPnlUsd from paperPortfolio.snapshot.dailyPnlUsd with reconciled lot/fill fees.',
    remainingAction: 'Closed — regression guarded in pidcpRegression.test.ts.',
  },
  {
    leadNumber: 3,
    title: 'Weekend bars ingestion',
    status: 'RESOLVED',
    verifiedEvidence: 'marketEngineService.ts & autopilotService.ts mark closed sessions SESSION_CLOSED and block bar cache/history appends.',
    remainingAction: 'Closed — verified via Saturday isolation regression test.',
  },
  {
    leadNumber: 4,
    title: 'Sequence regression tests',
    status: 'RESOLVED',
    verifiedEvidence: 'marketEngineService.ts tracks per-(venueId, symbol) monotonic lastSequenceBySymbol.',
    remainingAction: 'Closed — multi-symbol sequence test passing.',
  },
  {
    leadNumber: 5,
    title: 'Outbox archival cap',
    status: 'RESOLVED',
    verifiedEvidence: 'ledgerArchiveService.ts archives evicted EVENT records to ledger-archive.jsonl prior to MAX_EVENT_LOG FIFO cap.',
    remainingAction: 'Closed — transition to PostgreSQL outbox table in Master Phase 3.',
  },
  {
    leadNumber: 6,
    title: 'Calibration fixture counting',
    status: 'RESOLVED',
    verifiedEvidence: 'evaluateCalibrationGate() fails closed (calibratedPosterior: null) while OOS sample count N < 30.',
    remainingAction: 'Ongoing empirical OOS collection to organically reach N >= 30.',
  },
  {
    leadNumber: 7,
    title: 'Market-data archive gaps',
    status: 'RESOLVED',
    verifiedEvidence: 'market-history.phase1.5-backup.json preserved; live runtime persists up to 240 closed bars per symbol.',
    remainingAction: 'Extend to durable PostgreSQL market_bars store in Master Phase 3/4.',
  },
  {
    leadNumber: 8,
    title: 'Calendar policy enforcement',
    status: 'PARTIAL_OPEN',
    verifiedEvidence: 'evaluateMacroCalendarAndShockGuard enforces dynamic policy for configuredMacroEvents, defaulting to [].',
    remainingAction: 'Open for RG-04: integrate 11-category Monthly/7–90d calendar & unscheduled news feeds.',
  },
  {
    leadNumber: 9,
    title: 'Seeded paper fixtures',
    status: 'ISOLATED',
    verifiedEvidence: 'createSeededPaperState is excluded from runtime boot and restricted to explicit unit tests / sandbox reset routes.',
    remainingAction: 'Closed — enforce fixture isolation invariant in CI.',
  },
];

export const EADI_PRIMARY_MODULES: readonly EadiPrimaryModuleSpec[] = [
  {
    moduleNumber: 1,
    name: 'Command Centre',
    routeSlug: '/',
    domainPurpose: 'Unified executive landing view: operating posture, kill switch, equity/P&L, watchlist, chart, alerts, queue.',
    mappedDeskTabs: ['COMMAND_CENTRE'],
    mappedComponents: ['MasterCommandCentre.tsx', 'AaciNaturalLanguageBar.tsx', 'AaciWhatMattersNow.tsx'],
    alignmentStatus: 'ALIGNED',
    phaseAction: 'Preserve as / landing screen; add EADI queue triage & Ctrl/Cmd+K jump links.',
  },
  {
    moduleNumber: 2,
    name: 'Market Intelligence',
    routeSlug: '/market-intelligence',
    domainPurpose: 'Multi-asset watchlists, session schedules (EAT UTC+3), Monthly Economic Calendar (RG-04), quality & instruments.',
    mappedDeskTabs: ['MARKET_HEATMAP', 'INSTRUMENT_MASTER'],
    mappedComponents: ['MarketHeatmap.tsx', 'InstrumentMasterStudio.tsx'],
    alignmentStatus: 'PARTIAL',
    phaseAction: 'Merge Heatmap, Instrument Master & upcoming RG-04 Monthly Event Calendar into sub-views.',
  },
  {
    moduleNumber: 3,
    name: 'Analytical Core',
    routeSlug: '/analytical-core',
    domainPurpose: 'OHLCV price action, SMC structure, liquidity auctions, Order Blocks, FVGs, volume, indicators & MTF context.',
    mappedDeskTabs: ['MARKET_OBSERVATORY', 'ARATE_ENGINE'],
    mappedComponents: ['MarketObservatory.tsx', 'ArateEngineView.tsx', 'LiquidityAuctionWorkspace.tsx', 'SoiSmcWorkspacePanel.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Synchronize Observatory & ARATE/SMC panels with shared MTF & crosshair cursor state.',
  },
  {
    moduleNumber: 4,
    name: 'Strategy Engine',
    routeSlug: '/strategy-engine',
    domainPurpose: 'Strategy registry, 8-state lifecycle, CIEE concept candidates, 4-way utility arbitration & forensics.',
    mappedDeskTabs: ['STRATEGY_LAB'],
    mappedComponents: ['StrategyLaboratory.tsx', 'CieeDossierInspector.tsx', 'DualLaneForensicPanel.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Add side-by-side candidate comparison & arbitration evidence drawer.',
  },
  {
    moduleNumber: 5,
    name: 'Risk Guardian',
    routeSlug: '/risk-guardian',
    domainPurpose: 'Exposure, VaR/CVaR, hourly P&L trends, rejections, kill switch, Event Risk Calendar, RG-09 commands & RG-10 grants.',
    mappedDeskTabs: ['RISK_CAPITAL'],
    mappedComponents: ['RiskDesk.tsx', 'RiskGuardianPillarsPanel.tsx', 'HourlyPnLD3Chart.tsx', 'CapitalExposureWorkspace.tsx'],
    alignmentStatus: 'PARTIAL',
    phaseAction: 'Expose dedicated Event Risk Calendar, RG-09 Command Console & RG-10 Grant Registry sub-tabs.',
  },
  {
    moduleNumber: 6,
    name: 'Portfolio Intelligence',
    routeSlug: '/portfolio-intelligence',
    domainPurpose: 'Equity progression, USD+UGX treasury ledger, open lots, realized/unrealized attribution & URA tax export.',
    mappedDeskTabs: ['URA_LEDGER'],
    mappedComponents: ['UraTaxLedgerView.tsx', 'MasterCommandCentre.tsx (Treasury)', 'RiskDesk.tsx'],
    alignmentStatus: 'PARTIAL',
    phaseAction: 'Consolidate equity attribution, open lots & URA Tax Ledger under unified Portfolio module.',
  },
  {
    moduleNumber: 7,
    name: 'Execution Intelligence',
    routeSlug: '/execution-intelligence',
    domainPurpose: 'Order book depth, 12-state Order FSM, saga trace, fills, fees, spread, slippage & reconciliation.',
    mappedDeskTabs: ['EXECUTION_DESK', 'SAGA_SEQUENCE'],
    mappedComponents: ['ExecutionDesk.tsx', 'SagaSequenceSimulator.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Add execution quality KPI strip & row-to-FSM audit trace drill-down.',
  },
  {
    moduleNumber: 8,
    name: 'Predictive Intelligence',
    routeSlug: '/predictive-intelligence',
    domainPurpose: 'Directional forecasts, calibrated posteriors (fail-closed N < 30), entropy, AACI advisor & feature lineage.',
    mappedDeskTabs: ['AI_INTELLIGENCE'],
    mappedComponents: ['AIIntelligenceCentre.tsx', 'AaciAgentActivityPanel.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Render strict UNVERIFIED provenance tags whenever calibration sample size < 30.',
  },
  {
    moduleNumber: 9,
    name: 'Research & Learning',
    routeSlug: '/research-learning',
    domainPurpose: 'Walk-forward validation, Monte Carlo, PIDCP PF01-PF16 PnL forensics, QRL experiments, SMS drift monitor & promotion gates.',
    mappedDeskTabs: ['QUANTITATIVE_RESEARCH', 'SMS_MONITOR', 'PNL_FORENSICS'],
    mappedComponents: ['QuantitativeResearchLab.tsx', 'SmsMonitoringDashboard.tsx', 'PnLForensicsEngine.tsx', 'StrategyValidationPanel.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Group Quant Research Lab, PIDCP PnL Forensics, SMS Drift Monitor & Model Registry under one module.',
  },
  {
    moduleNumber: 10,
    name: 'System Operations',
    routeSlug: '/system-operations',
    domainPurpose: '24/7 Cloud Autonomy daemon, topology, 10-division codebase & roadmap navigator, venue latency, alerts, outbox & audit chains.',
    mappedDeskTabs: ['ALERT_CONSOLE', 'TOPOLOGY', 'CODEBASE_DDD', 'CLOUD_AUTONOMY', 'AUDIT_GOVERNANCE', 'SHARED_COLLAB'],
    mappedComponents: ['AlertConsole.tsx', 'TopologyView.tsx', 'CodebaseArchitectureView.tsx', 'CloudAutonomyConsole.tsx', 'BrokerLatencyMonitor.tsx', 'SharedAuditWorkspace.tsx', 'SharedCollaborationWorkspace.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Consolidate Alerts, Cloud Autonomy, Topology, Latency & Blueprint/Roadmap views under System Ops.',
  },
  {
    moduleNumber: 11,
    name: 'Master Administration',
    routeSlug: '/master-admin',
    domainPurpose: '7-role RBAC, MAS earned autonomy L0–L5, broker vault/connectors (incl. FxPro MT5 Demo Read-Only Bridge), KYC/WebAuthn & Phase 3 Gate F.',
    mappedDeskTabs: ['SYSTEM_ADMIN', 'BROKER_DASHBOARD', 'VERIFICATION_CENTER'],
    mappedComponents: ['SystemAdmin.tsx', 'MasAdminConsole.tsx', 'Phase3ReadinessPanel.tsx', 'BrokerConnectionDashboard.tsx', 'FxProMt5StatusPanel.tsx', 'VerificationCenter.tsx'],
    alignmentStatus: 'VERIFIED',
    phaseAction: 'Unify MAS policies, Broker Vault, FxPro MT5 Bridge, Operator KYC & Gate F readiness under Maker-Checker sign-off.',
  },
];

export interface TrimesterProgressSummary {
  id: 'T1' | 'T2' | 'T3';
  name: string;
  totalPhases: number;
  implementedOrBeyondCount: number;
  validatedCount: number;
  progressPct: number;
}

export interface MasterRoadmapProgressSummary {
  totalPhases: number;
  maxPhaseNumber: number;
  validatedCount: number;
  implementedOrBeyondCount: number;
  testingCount: number;
  inProgressCount: number;
  activePhase: MasterPhaseSpec;
  activeTrimester: 'T1' | 'T2' | 'T3';
  overallProgressPct: number;
  trimesters: TrimesterProgressSummary[];
}

const GATE_WEIGHT: Record<MasterGateStatus, number> = {
  PROPOSED: 0,
  'IN PROGRESS': 0.35,
  IMPLEMENTED: 0.75,
  TESTING: 0.85,
  VALIDATED: 1.0,
  ACCEPTED: 1.0,
};

export function getMasterRoadmapProgressSummary(): MasterRoadmapProgressSummary {
  const totalPhases = MASTER_ROADMAP_PHASES.length;
  const maxPhaseNumber = MASTER_ROADMAP_PHASES[totalPhases - 1]?.phaseNumber ?? 13;
  const validatedCount = MASTER_ROADMAP_PHASES.filter(
    (p) => p.gateStatus === 'VALIDATED' || p.gateStatus === 'ACCEPTED'
  ).length;
  const implementedOrBeyondCount = MASTER_ROADMAP_PHASES.filter(
    (p) =>
      p.gateStatus === 'IMPLEMENTED' ||
      p.gateStatus === 'TESTING' ||
      p.gateStatus === 'VALIDATED' ||
      p.gateStatus === 'ACCEPTED'
  ).length;
  const testingCount = MASTER_ROADMAP_PHASES.filter((p) => p.gateStatus === 'TESTING').length;
  const inProgressCount = MASTER_ROADMAP_PHASES.filter((p) => p.gateStatus === 'IN PROGRESS').length;

  const weightedSum = MASTER_ROADMAP_PHASES.reduce(
    (sum, p) => sum + (GATE_WEIGHT[p.gateStatus] ?? 0),
    0
  );
  const overallProgressPct = Math.round((weightedSum / Math.max(1, totalPhases)) * 100);

  // Active frontier phase: highest phase currently in IN PROGRESS / TESTING, or first non-validated
  const frontierTestingOrActive = [...MASTER_ROADMAP_PHASES]
    .reverse()
    .find((p) => p.gateStatus === 'TESTING' || p.gateStatus === 'IN PROGRESS');
  const activePhase =
    frontierTestingOrActive ??
    MASTER_ROADMAP_PHASES.find(
      (p) => p.gateStatus !== 'VALIDATED' && p.gateStatus !== 'ACCEPTED'
    ) ??
    MASTER_ROADMAP_PHASES[totalPhases - 1];

  const trimesters: TrimesterProgressSummary[] = MASTER_TRIMESTERS.map((tri) => {
    const phases = MASTER_ROADMAP_PHASES.filter((p) => p.trimesterId === tri.id);
    const triWeight = phases.reduce((s, p) => s + (GATE_WEIGHT[p.gateStatus] ?? 0), 0);
    return {
      id: tri.id,
      name: tri.name,
      totalPhases: phases.length,
      implementedOrBeyondCount: phases.filter(
        (p) => p.gateStatus !== 'PROPOSED' && p.gateStatus !== 'IN PROGRESS'
      ).length,
      validatedCount: phases.filter(
        (p) => p.gateStatus === 'VALIDATED' || p.gateStatus === 'ACCEPTED'
      ).length,
      progressPct: Math.round((triWeight / Math.max(1, phases.length)) * 100),
    };
  });

  return {
    totalPhases,
    maxPhaseNumber,
    validatedCount,
    implementedOrBeyondCount,
    testingCount,
    inProgressCount,
    activePhase,
    activeTrimester: activePhase.trimesterId,
    overallProgressPct,
    trimesters,
  };
}

export function summarizeArchitectureSpecsStatus(): ArchitectureSpecsSummary {
  const validatedPhasesCount = MASTER_ROADMAP_PHASES.filter(
    (p) => p.gateStatus === 'VALIDATED' || p.gateStatus === 'ACCEPTED'
  ).length;
  const rgImplementedCount = RISK_GUARDIAN_2_0_SUBSYSTEMS.filter((s) => s.status === 'IMPLEMENTED').length;
  const forensicLeadsResolvedOrIsolatedCount = RISK_GUARDIAN_FORENSIC_LEADS.filter(
    (l) => l.status === 'RESOLVED' || l.status === 'ISOLATED'
  ).length;
  const forensicLeadsOpenPartialCount = RISK_GUARDIAN_FORENSIC_LEADS.filter(
    (l) => l.status === 'PARTIAL_OPEN'
  ).length;
  const uniqueMappedTabs = new Set<DeskTab>();
  for (const mod of EADI_PRIMARY_MODULES) {
    for (const tab of mod.mappedDeskTabs) {
      uniqueMappedTabs.add(tab);
    }
  }

  return {
    posture: 'RESEARCH_SHADOW_PAPER_ONLY',
    liveTradingEnabled: false,
    defaultCalendarTimezone: 'Africa/Kampala (UTC+3)',
    canonicalStorageTimezone: 'UTC',
    trimestersCount: MASTER_TRIMESTERS.length,
    masterPhasesCount: MASTER_ROADMAP_PHASES.length,
    validatedPhasesCount,
    rgSubsystemsCount: RISK_GUARDIAN_2_0_SUBSYSTEMS.length,
    rgImplementedCount,
    forensicLeadsResolvedOrIsolatedCount,
    forensicLeadsOpenPartialCount,
    eadiModulesCount: EADI_PRIMARY_MODULES.length,
    mappedDeskTabsCount: uniqueMappedTabs.size,
    masterPhase3RuntimeCaveat:
      'TS JSON/JSONL persistence & V1 Phase 3 readiness verified; PG 15 / Redis 7 sidecar (.venv absent) stays partial on disk.',
    phase4PrimaryBlocker:
      'RG-04 calendar implemented; live unscheduled wire ingestion & PG durable historical bar reconciliation remain open.',
    geminiArchVersion: 'ATLAS-GEMINI-ARCH-001 v1.0',
    geminiComponentsCount: GEMINI_ARCH_001_COMPONENTS.length,
    geminiPhasesCount: GEMINI_ARCH_PHASES.length,
    geminiBlockersCount: GEMINI_ARCH_BLOCKERS.length,
    geminiLiveTradingLock: 'ATLAS_LIVE_TRADING_ENABLED=false',
    ppaieVersion: 'ATLAS-PPAIE v1.0',
    ppaieModulesCount: PPAIE_V1_MODULES.length,
  };
}

export const GEMINI_ARCH_001_COMPONENTS: readonly GeminiArchComponentSpec[] = [
  {
    componentNumber: 1,
    name: 'Gemini Intelligence Gateway',
    specTargetPath: 'domains/learning-engine/ports/IntelligenceGatewayPort.ts & BACKEND/services/GeminiIntelligenceGateway.ts',
    mappedRepoPath: 'src/domain/intelligenceGatewayPort.ts & src/lib/geminiResearchGateway.ts',
    specification: 'Application gateway enforcing rate limits (24 rpm), prompt token caps (12k), 3-failure circuit breaking, correlation IDs, and fail-closed UNAVAILABLE fallback.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 2,
    name: 'Gemini GenAI API Adapter',
    specTargetPath: 'integrations/external-ai-providers/gemini/GeminiGenAiAdapter.ts',
    mappedRepoPath: 'src/lib/geminiResearchGateway.ts & src/lib/aiProviderService.ts',
    specification: 'Server-side @google/genai SDK adapter enforcing systemInstruction, low-variance temperature, strict JSON responseSchema, and provenance hashes.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 3,
    name: 'Research Context Builder',
    specTargetPath: 'domains/ciee/context-engine/GeminiResearchContextBuilder.ts',
    mappedRepoPath: 'src/domain/geminiResearchContext.ts',
    specification: 'Constructs point-in-time (PIT) snapshots (bars[0..t_eval], datasetManifestId, UTC/EAT timestamps) with zero future data or secrets.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 4,
    name: 'Research Orchestrator',
    specTargetPath: 'workers/research-worker/GeminiResearchOrchestrator.ts',
    mappedRepoPath: 'src/lib/geminiResearchGateway.ts (runCollaborativeCapabilityWorkflow)',
    specification: 'Coordinates asynchronous multi-step workflows (hypothesis extraction -> adversarial critic -> schema validation -> experiment registration).',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 5,
    name: 'Six Specialised Research Capabilities',
    specTargetPath: 'domains/global-market-operating-system/market-research/gemini/ & domains/ciee/decision-synthesis/',
    mappedRepoPath: 'src/domain/intelligenceGatewayPort.ts & src/server/routes/gemini.routes.ts',
    specification: '(1) Macro provenance; (2) Multimodal chart-vs-numerical audit; (3) Hypothesis formulation; (4) Adversarial critic; (5) CIEEDossier narrative; (6) SMS drift triage.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 6,
    name: 'Research Experiment Manager',
    specTargetPath: 'domains/learning-engine/ResearchExperimentManager.ts (Atlas/learning/experiments/)',
    mappedRepoPath: 'src/lib/geminiResearchGateway.ts (runArmBenchmarkEvaluation) & atlasRuntime.ts',
    specification: 'Logs every Gemini-assisted trial in the immutable experiment registry (PROPOSED -> VALIDATED / REJECTED) preserving trial count N for DSR/PBO deflation.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 7,
    name: 'Gemini Response Validator',
    specTargetPath: 'integrations/external-ai-providers/gemini/GeminiResponseValidator.ts',
    mappedRepoPath: 'src/lib/geminiResearchGateway.ts (validateGeminiStructuredResponse)',
    specification: 'Runtime schema validator rejecting malformed JSON, ungrounded price claims, look-ahead timestamps, and raw uncalibrated probability overrides.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 8,
    name: 'Evidence & Knowledge Repository',
    specTargetPath: 'Atlas/learning/modelEvaluations/, Atlas/intelligence/researchBriefs/, Atlas/audit/',
    mappedRepoPath: 'src/lib/durableServerStore.ts & src/domain/auditChain.ts',
    specification: 'Persists immutable inputHash, promptHash, modelVersion, citations, disagreement flags, and SHA-256 hash-chained audit events.',
    status: 'IMPLEMENTED',
  },
  {
    componentNumber: 9,
    name: 'Research Monitoring & Observability',
    specTargetPath: 'core/observability/GeminiTelemetryCollector.ts & Master Command Centre UI',
    mappedRepoPath: 'src/components/GeminiResearchGatewayPanel.tsx & AIIntelligenceCentre.tsx',
    specification: 'Monitors latency, schema-rejection rate, fallback rate, token spend, and empirical DSR/PBO conversion across Gemini-assisted hypotheses.',
    status: 'IMPLEMENTED',
  },
];

export const GEMINI_FORBIDDEN_ACTIONS: readonly GeminiForbiddenActionRule[] = [
  {
    id: 'FORBID-01',
    category: 'BROKER_VAULT',
    prohibitedAction: 'Access broker credentials (Exness, IBKR, Binance, OANDA, FxPro) or decrypt vaults.',
    enforcementLayer: 'Dependency boundary test + zero credential vault imports in geminiResearchGateway.ts',
  },
  {
    id: 'FORBID-02',
    category: 'EXECUTION',
    prohibitedAction: 'Place, modify, cancel orders, or emit TradeIntent / OrderCommand payloads.',
    enforcementLayer: 'Type-system advisoryOnly: true discriminant + execution engine isolation',
  },
  {
    id: 'FORBID-03',
    category: 'RISK_GUARDIAN',
    prohibitedAction: 'Modify risk limits (0.5%-1.5% Kelly, CVaR/CDaR, cR <= 0.10) or disable kill switches.',
    enforcementLayer: 'Risk Guardian G1-G5 independent server evaluation + zero write endpoints',
  },
  {
    id: 'FORBID-04',
    category: 'RISK_GUARDIAN',
    prohibitedAction: 'Issue ECDSA Risk Guardian authorization tokens or alter calibratedProbability.',
    enforcementLayer: 'GeminiResponseValidator SAFETY_BOUNDARY_VIOLATION + hardware/CSPRNG nonce isolation',
  },
  {
    id: 'FORBID-05',
    category: 'GOVERNANCE',
    prohibitedAction: 'Approve strategies for production or bypass MAS step-up MFA & live trading lock.',
    enforcementLayer: 'ATLAS_LIVE_TRADING_ENABLED=false hard lock + MAS dual-control promotion queue',
  },
];

export const GEMINI_EVALUATION_ARMS: readonly GeminiEvaluationArmSpec[] = [
  {
    armId: 'ARM_A',
    name: 'Arm A: Existing ATLAS',
    configuration: 'Deterministic ARATE + CIEE v2 + classical/quantum-inspired research engines without Gemini assistance.',
    primaryQuestion: 'Establishes reproducible baseline net expectancy, Sharpe, DSR, PBO, and regime stability.',
  },
  {
    armId: 'ARM_B',
    name: 'Arm B: ATLAS + Gemini Research',
    configuration: 'Arm A pipeline augmented with Gemini macro provenance tags, multimodal audits, and candidate hypotheses.',
    primaryQuestion: 'Tests whether structured unstructured-data synthesis and hypothesis generation improve OOS net performance.',
  },
  {
    armId: 'ARM_C',
    name: 'Arm C: ATLAS + Gemini + Critic',
    configuration: 'Arm B plus mandatory Gemini Adversarial Devil-Advocate Critic rejecting fragile or regime-mismatched hypotheses.',
    primaryQuestion: 'Tests whether automated adversarial filtering reduces false discoveries, improves PBO/DSR, and cuts tail risk.',
  },
];

export const GEMINI_VALIDATION_INVARIANTS = {
  minDeflatedSharpeRatio: 0.95,
  maxExpectedCalibrationError: 0.05,
  maxPsiDrift: 0.25,
  closedBarCausalityRule: 'barStartEpochMs + timeframeDurationMs <= nowEpochMs',
  regimesRequired: ['trending', 'range-bound', 'volatility-expansion', 'liquidity-stress', 'event-driven'] as const,
  replayHashesRequired: ['datasetManifestId', 'inputHash', 'promptHash', 'modelVersion'] as const,
};

export const GEMINI_ARCH_PHASES: readonly GeminiArchPhaseSpec[] = [
  {
    phaseNumber: 0,
    phaseLabel: 'Phase 0: Discovery & Audit',
    dependenciesAndFiles: ['Existing ATLAS specs & repo', 'ATLAS-GEMINI-ARCH-001 audit report'],
    acceptanceEvidence: 'Verified 4-layer architecture map, security threat model, and confirmation ATLAS_LIVE_TRADING_ENABLED=false.',
    riskAndRollback: 'Repository discovery verified against active workspace & dependency boundary tests.',
    status: 'VALIDATED',
  },
  {
    phaseNumber: 1,
    phaseLabel: 'Phase 1: Secure Connectivity',
    dependenciesAndFiles: ['intelligenceGatewayPort.ts', 'geminiResearchGateway.ts', 'server GEMINI_API_KEY binding'],
    acceptanceEvidence: 'Unit tests for schema rejection, timeout fallback to UNAVAILABLE, secret redaction, and boundary lint.',
    riskAndRollback: 'API outage or malformed JSON; instant kill-switch rollback via GEMINI_INTEGRATION_ENABLED=false.',
    status: 'VALIDATED',
  },
  {
    phaseNumber: 2,
    phaseLabel: 'Phase 2: Research Intelligence',
    dependenciesAndFiles: ['geminiResearchContext.ts', 'detectVisualNumericalDisagreement', 'CIEEDossier narrative synthesis'],
    acceptanceEvidence: 'Golden-fixture tests proving deterministic ARATE/CIEE overrides visual disagreements and calibratedProbability stays untouched.',
    riskAndRollback: 'Look-ahead leak in context builder; enforced by PIT causal bar boundary assertions.',
    status: 'VALIDATED',
  },
  {
    phaseNumber: 3,
    phaseLabel: 'Phase 3: Experiment Collaboration',
    dependenciesAndFiles: ['runArmBenchmarkEvaluation', 'ResearchExperimentArmRecord', 'durableServerStore briefs/trials'],
    acceptanceEvidence: 'Replay reproducibility (inputHash + promptHash), trial-count N logging, and Arm A/B/C DSR/PBO benchmarks.',
    riskAndRollback: 'Hypothesis inflation; mitigated by mandatory Arm C adversarial critic and DSR >= 0.95 / PBO gates.',
    status: 'IMPLEMENTED',
  },
  {
    phaseNumber: 4,
    phaseLabel: 'Phase 4: Shadow Operations',
    dependenciesAndFiles: ['Outbox/Event bus Gemini events', 'Master Command Centre & AI Intelligence panels'],
    acceptanceEvidence: 'Zero ingestion/OMS latency impact, bounded document persistence, and complete SHA-256 audit chain.',
    riskAndRollback: 'Worker backlog; mitigated by 24 rpm rate cap and 3-failure cooldown circuit breaker.',
    status: 'ACTIVE_SHADOW',
  },
  {
    phaseNumber: 5,
    phaseLabel: 'Phase 5: Continuous Research',
    dependenciesAndFiles: ['Prompt-injection test suite', 'MAS step-up MFA strategy promotion queue'],
    acceptanceEvidence: 'Adversarial prompt-injection assertions passing; human step-up MFA required for promotion.',
    riskAndRollback: 'Silent drift or unauthorized promotion; blocked by MAS dual-control & Risk Guardian.',
    status: 'READY_PENDING_KEY',
  },
];

export const GEMINI_ARCH_BLOCKERS: readonly GeminiArchBlockerSpec[] = [
  {
    blockerId: 'BLOCKER_1',
    title: 'Local Repository & Test Suite Verification',
    requirement: 'Inspect on-disk files, .env.example, security boundaries, and Vitest test suites.',
    atlasWorkspaceStatus: 'RECONCILED — Vitest unit/security suites & domain purity linter active across src/ and ATLAS/.',
  },
  {
    blockerId: 'BLOCKER_2',
    title: 'CIEE Contract & Provenance Schema Closure',
    requirement: 'Freeze runtime schemas for CIEEDossier and StrategyCandidate so Gemini narratives bind to immutable IDs.',
    atlasWorkspaceStatus: 'RECONCILED — CIEEDossier, TradeCandidate, and GeminiResearchEnvelope bind to immutable SHA-256 digests.',
  },
  {
    blockerId: 'BLOCKER_3',
    title: 'Server-Side Secret & IAM Provisioning',
    requirement: 'Provision GEMINI_API_KEY strictly in server-side runtime secrets with zero client-bundle exposure.',
    atlasWorkspaceStatus: 'FAIL_CLOSED_READY — Server-side process.env binding enforced; degrades safely to UNAVAILABLE until key is provisioned.',
  },
];

export interface PpaieModuleSpec {
  id:
    | 'PPA-01'
    | 'PPA-02'
    | 'PPA-03'
    | 'PPA-04'
    | 'PPA-05'
    | 'PPA-06'
    | 'PPA-07'
    | 'PPA-08'
    | 'PPA-09'
    | 'PPA-10'
    | 'PPA-11'
    | 'PPA-12';
  name: string;
  formulaOrContract: string;
  mappedRepoPath: string;
  status: 'IMPLEMENTED';
}

export const PPAIE_V1_INVARIANTS = {
  schemaVersion: '1.0.0',
  minQuantitativeSampleSize: 30,
  wilsonConfidenceLevel: 0.95,
  causalRightShoulderRequired: true,
  zeroRangeDivisionGuard: true,
  advisoryOnly: true,
} as const;

export const PPAIE_V1_MODULES: readonly PpaieModuleSpec[] = [
  {
    id: 'PPA-01',
    name: 'Normalized Candle Anatomy & True Range',
    formulaOrContract: 'Range=H-L; BodyRatio=|C-O|/Range; CLV=((C-L)-(H-C))/Range clamped [-1,+1]; zero-range returns 0.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (computeCandleAnatomy)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-02',
    name: 'Causal Swing & Fractal Confirmation',
    formulaOrContract: 'Separates formedAtUtc (bar t) from confirmedAtUtc (bar t+N right-shoulder close) to eliminate lookahead.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (detectCausalSwings)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-03',
    name: 'Close-Based Market Structure (BOS / CHoCH)',
    formulaOrContract: 'External & internal protected swings evaluated strictly on closed candle closes (never intrabar wicks).',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (evaluateStructureBreaks)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-04',
    name: 'Structural Swing Efficiency Ratio',
    formulaOrContract: 'SwingEfficiencyRatio = |P_end - P_start| / sum(TR_i) over trailing structure window.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (computeStructuralEfficiency)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-05',
    name: '3-Candle Fair Value Gap & Consequent Encroachment',
    formulaOrContract: 'L_t > H_{t-2} / H_t < L_{t-2}, Body_{t-1} >= k*ATR14, CE=(gapLow+gapHigh)/2, FRESH/MITIGATED/INVALIDATED.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (detectAndTrackFairValueGaps)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-06',
    name: 'Liquidity Pool & Stop Sweep Detector',
    formulaOrContract: 'Identifies EQH/EQL clusters and swing stop pools plus sweep-and-reclaim exhaustion signals.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (detectLiquidityPools)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-07',
    name: 'Order Blocks & Dealing Range Equilibrium',
    formulaOrContract: 'Tracks opposite displacement origin zones with 50% mean threshold & Premium/Discount/Equilibrium bias.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (detectOrderBlocksAndDealingRange)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-08',
    name: 'Multi-Timeframe & Session Context Aggregator',
    formulaOrContract: 'Synchronizes HTF trend alignment & session window metadata on closed bars.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (evaluatePpaieSnapshot)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-09',
    name: 'Setup Candidate Synthesizer',
    formulaOrContract: 'Emits immutable SetupCandidate schemaVersion 1.0.0 with CANDIDATE/VALIDATED/REJECTED_QUANT/INVALIDATED.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (SetupCandidate)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-10',
    name: 'Analytical vs Quantitative Edge Confidence Gate',
    formulaOrContract: 'Separates analyticalConfidence [0,1] from quantitativeEdge (95% Wilson CI, DSR, PBO); strictly null when N < 30.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (evaluateConfidenceAndQuantEdge)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-11',
    name: 'Objective Invalidation & Reversal Boundary Engine',
    formulaOrContract: 'Binds explicit protected-swing and ATR stop invalidation boundaries onto every candidate.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (evaluatePpaieSnapshot)',
    status: 'IMPLEMENTED',
  },
  {
    id: 'PPA-12',
    name: 'Read-Only Execution & Grant Isolation Contract',
    formulaOrContract: 'Enforces advisoryOnly: true, canSubmitOrders: false, canMintRiskGrant: false, canAccessBrokerVault: false.',
    mappedRepoPath: 'src/domain/ppaieEngine.ts (PpaieAuthorityLock)',
    status: 'IMPLEMENTED',
  },
];

