import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { PaperFillRecord, PaperRiskLimits, StoredPositionLot } from '../domain/paperTradingEngine.ts';
import type {
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  ReconciliationItem,
} from '../domain/brokerIntegration.ts';
import type { BacktestExperimentResult } from '../domain/strategyBacktester.ts';
import type { ProvenanceRecord } from '../domain/totalMarketIntelligence.ts';
import type { ChainedAuditRecord } from '../domain/auditChain.ts';
import type { OperatorRole } from '../domain/authSecurity.ts';
import type { MarketStateSnapshot } from '../domain/arateEngine.ts';
import type { AdaptiveArbitrationDecision, ConceptOutcomeRecord, EmpiricalConceptPosterior } from '../domain/adaptiveIntelligence.ts';
import type { RiskRejectionRecord, ShortLivedAuthorizationToken } from '../domain/riskAuthorization.ts';
import type { AtlasEventEnvelope, OutboxEventRecord } from '../domain/eventOutboxCatalog.ts';
import type { DataQualityEvent, VenueFeedConnector } from '../domain/marketInfrastructure.ts';
import type { AlphaModelRecord, EnsembleAlphaWeights, FeatureDriftMetric, IsolatedCandidateModelRecord } from '../domain/quantAnalytics.ts';
import type { LearnedCalibrationProfile } from '../domain/accuracyCalibration.ts';
import type { KnowledgeGraphSnapshot } from '../../ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts';
import type { ChaosDrillResult } from '../domain/productionValidation.ts';
import type { OmsExecutionEventBaseV1, TradeDecisionV1 } from '../domain/contracts.ts';
import type { KillSwitchFsmSnapshot } from '../domain/killSwitchFsm.ts';
import type { ExecutionOrderFsmRecord } from '../domain/orderLifecycleFsm.ts';
import type {
  AssetClassCapitalCapsUsd,
  ExtensibleInstrumentRecord,
  ShadowPromotionProposal,
  StatisticalValidationReport,
} from '../domain/tradingIntelligence.ts';
import type { CieeDossier } from '../domain/ciee/dossierBuilder.ts';
import type { StrategyMonitoringReport } from '../domain/smsMonitor.ts';
import type { MasGovernanceState } from '../domain/masGovernance.ts';
import {
  createInitialPhase3DurableState,
  type Phase3DurableState,
} from '../domain/phase3Readiness.ts';
import {
  type EncryptedEnvelopePayload,
  decryptWithEnvelope,
  encryptWithEnvelope,
} from './cryptoEnvelope.ts';
import type {
  AutopilotStatusSummary,
  CashTransactionRecord,
  ConfiguredMacroEvent,
  MasterScreenObjectiveConfig,
  MccCommandRecord,
  MccSignedCheckpoint,
} from '../domain/mccTelemetry.ts';
import type { BrokerConnectorCapabilitySpec } from '../domain/brokerCapabilityRegistry.ts';
import type { VaultedBrokerCredentialRecord } from './brokerCredentialVault.ts';
import type { StoredOperatorVerificationRecord } from './operatorVerificationStore.ts';
import type { DurableAaciState } from '../domain/aaciContracts.ts';
import type {
  DualLaneEvaluationReport,
  LongTermHoldConfig,
  LongTermState,
  MicroProfitConfig,
  PositionSnapshot,
} from '../domain/dualLaneStrategies.ts';
import type { Forensic15ScenarioSuiteReport } from '../domain/forensicBacktester.ts';
import type {
  GeminiResearchEnvelope,
  ResearchExperimentArmRecord,
} from '../domain/intelligenceGatewayPort.ts';
import type {
  QrlExperimentRecord,
  QrlHedgingSuiteReport,
  QrlMaResearchReport,
  QrlMultiYearForecastReport,
  QrlNyBreakoutReport,
  TenStageLifecycleRecord,
} from '../domain/qrlResearchEngine.ts';
import {
  createInitialCloudAutonomyState,
  type CloudAutonomyDurableState,
  type L1CopilotProposal,
} from '../domain/cloudAutonomyEngine.ts';
import type {
  AuflcgeLedgerEntry,
  AuflcgeReconciliationReport,
  BrokerStatementSnapshot,
} from '../domain/unifiedFinancialLedger.ts';
import type { Order } from '../types/atlas.ts';
import {
  createInitialSelfInterrogationState,
  type DurableSelfInterrogationState,
} from '../domain/autonomousInterrogationEngine.ts';
import {
  createInitialGlobalIntelligenceState,
  type DurableGlobalIntelligenceState,
} from '../domain/globalIntelligenceEngine.ts';

export interface DurableDualLaneState {
  microConfig: MicroProfitConfig;
  microPositions: PositionSnapshot[];
  longTermStates: LongTermState[];
  longTermConfigsByPositionId: Record<string, LongTermHoldConfig>;
  cooldownsByKey: Record<string, number>;
  lastEvaluationReport?: DualLaneEvaluationReport;
}

export interface StoredAuthUser {
  uid: string;
  orgId?: string;
  email: string;
  displayName: string;
  role: OperatorRole;
  passwordHash: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  mfaSecret: string | null;
  mfaPendingSecret: string | null;
  mfaBackupCodeHashes: string[];
  createdAtIso: string;
  lastLoginIso: string | null;
}

export interface RevokedTokenEntry {
  jti: string;
  exp: number;
}

export interface DurableMarketInfraConfig {
  collarBps: number;
  maxStaleMs: number;
  totalTicksNormalized: number;
  totalTicksQuarantined: number;
  qualityEvents: DataQualityEvent[];
  feeds: VenueFeedConnector[];
}

export interface LearningCycleRecord {
  cycleId: string;
  symbol: string;
  outcomesProcessed: number;
  updatedConceptCount: number;
  ece: number | null;
  brierScore: number | null;
  driftAlertCount: number;
  knowledgeGraphId: string | null;
  executedAtIso: string;
}

export interface DurableCognitiveState {
  conceptOutcomes: ConceptOutcomeRecord[];
  conceptPosteriors: Record<string, EmpiricalConceptPosterior>;
  candidateModels: IsolatedCandidateModelRecord[];
  learningCycles: LearningCycleRecord[];
  latestKnowledgeGraph: KnowledgeGraphSnapshot | null;
  learnedCalibrationProfiles?: Record<string, LearnedCalibrationProfile>;
}

export interface DurableQuantIntelConfig {
  weights: EnsembleAlphaWeights;
  models: AlphaModelRecord[];
  featureDrift: FeatureDriftMetric[];
}

export interface DurableAtlasState {
  version: 1;
  savedAtIso: string;
  authSigningSecret: string;
  authUsers: Record<string, StoredAuthUser>;
  revokedJtis: RevokedTokenEntry[];
  systemState: {
    killSwitchActive: boolean;
    circuitBreakerActive: boolean;
    circuitBreakerTriggeredAt: string | null;
    activeTradingMode: 'MANUAL' | 'ASSISTED' | 'AUTO';
    ordersCount: number;
  };
  paperTradingState: {
    initialCapitalUsd: number;
    dailyBaselineEquityUsd?: number;
    dailyBaselineDateUtc?: string;
    dailyBaselineDateEat?: string;
    limits: PaperRiskLimits;
    lots: StoredPositionLot[];
    workingOrders: Order[];
    fills: PaperFillRecord[];
  };
  brokerIntegrationState: {
    adapters: BrokerAdapterSession[];
    reconciliations: ReconciliationItem[];
    dispatches: BrokerDispatchReceipt[];
  };
  idempotencyEntries: Array<[string, Record<string, unknown>]>;
  auditLedger: ChainedAuditRecord[];
  strategyExperiments: BacktestExperimentResult[];
  intelligenceProvenanceLedger: ProvenanceRecord[];
  // Extended Phase 2 durable state slices (optional for backward compatibility)
  arateSnapshotsBySymbol?: Record<string, MarketStateSnapshot>;
  previousArbitrationBySymbol?: Record<string, AdaptiveArbitrationDecision>;
  strategyCooldownUntilMs?: Record<string, number>;
  riskAuthorizationHistory?: ShortLivedAuthorizationToken[];
  riskRejectionHistory?: RiskRejectionRecord[];
  issuedAuthorizations?: ShortLivedAuthorizationToken[];
  eventBusLog?: AtlasEventEnvelope[];
  outboxEvents?: OutboxEventRecord[];
  eventSequenceCounter?: number;
  marketInfraConfig?: DurableMarketInfraConfig;
  quantIntelConfig?: DurableQuantIntelConfig;
  chaosDrills?: ChaosDrillResult[];
  decisionsHistory?: TradeDecisionV1[];
  executionEvents?: OmsExecutionEventBaseV1[];
  // 7-Pillar ATLAS Trading Intelligence durable slices
  customInstruments?: ExtensibleInstrumentRecord[];
  assetClassCapsUsd?: Partial<AssetClassCapitalCapsUsd>;
  validationReports?: StatisticalValidationReport[];
  shadowPromotionProposals?: ShadowPromotionProposal[];
  // Phase 1 V1 Spec Security & FSM slices
  killSwitchFsm?: KillSwitchFsmSnapshot;
  usedRiskNonces?: string[];
  orderFsmRecords?: Record<string, ExecutionOrderFsmRecord>;
  // Phase 2 CIEE, SMS & MAS Governance slices
  cieeDossiers?: CieeDossier[];
  smsReports?: StrategyMonitoringReport[];
  masGovernanceState?: MasGovernanceState;
  // Phase 3 Release Gates, Compliance, DR & Earned Autonomy Ledger
  phase3State?: Phase3DurableState;
  // ATLAS-MCC-EDT-001 Event Checkpoints, Idempotent Event IDs, Command Bus & Dynamic Macro Schedule
  eventCheckpoints?: MccSignedCheckpoint[];
  processedEventIds?: string[];
  mccCommands?: MccCommandRecord[];
  configuredMacroEvents?: ConfiguredMacroEvent[];
  cashTransactions?: CashTransactionRecord[];
  autopilotState?: AutopilotStatusSummary;
  brokerCredentialVault?: VaultedBrokerCredentialRecord[];
  customBrokerConnectors?: BrokerConnectorCapabilitySpec[];
  operatorVerifications?: Record<string, StoredOperatorVerificationRecord>;
  aaciState?: DurableAaciState;
  dualLaneState?: DurableDualLaneState;
  forensicAuditReports?: Forensic15ScenarioSuiteReport[];
  geminiResearchBriefs?: GeminiResearchEnvelope<unknown>[];
  researchArmRecords?: ResearchExperimentArmRecord[];
  researchTrialsCount?: number;
  qrlExperiments?: QrlExperimentRecord[];
  qrlTenStageRecords?: TenStageLifecycleRecord[];
  qrlMaReports?: QrlMaResearchReport[];
  qrlHedgingSuites?: QrlHedgingSuiteReport[];
  qrlNyBreakoutReports?: QrlNyBreakoutReport[];
  qrlHistoricalForecasts?: QrlMultiYearForecastReport[];
  masterScreenConfig?: MasterScreenObjectiveConfig;
  cloudAutonomyState?: CloudAutonomyDurableState;
  auflcgeEntries?: AuflcgeLedgerEntry[];
  latestBrokerStatement?: BrokerStatementSnapshot | null;
  reconciliationReports?: AuflcgeReconciliationReport[];
  l1CopilotProposals?: L1CopilotProposal[];
  cognitiveState?: DurableCognitiveState;
  selfInterrogationState?: DurableSelfInterrogationState;
  globalIntelligenceState?: DurableGlobalIntelligenceState;
}

export function resolveStateFilePath(customPath?: string): string {
  if (customPath) return customPath;
  if (process.env.ATLAS_STATE_PATH && process.env.ATLAS_STATE_PATH.trim()) {
    return path.resolve(process.env.ATLAS_STATE_PATH.trim());
  }
  return path.resolve(process.cwd(), '.atlas-data', 'atlas-state.json');
}

export function loadDurableAtlasState(
  defaults: Omit<DurableAtlasState, 'version' | 'savedAtIso' | 'authSigningSecret'>,
  customPath?: string
): { state: DurableAtlasState; loadedFromDisk: boolean; filePath: string } {
  const filePath = resolveStateFilePath(customPath);
  const envSecret = process.env.ATLAS_AUTH_SECRET?.trim();

  if (fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DurableAtlasState>;
      if (parsed && parsed.version === 1) {
        const nowSec = Math.floor(Date.now() / 1000);
        const nowMs = Date.now();
        const state: DurableAtlasState = {
          version: 1,
          savedAtIso: parsed.savedAtIso || new Date().toISOString(),
          authSigningSecret:
            envSecret ||
            (typeof parsed.authSigningSecret === 'string' && parsed.authSigningSecret.length >= 32
              ? parsed.authSigningSecret
              : crypto.randomBytes(32).toString('hex')),
          authUsers: parsed.authUsers && typeof parsed.authUsers === 'object' ? parsed.authUsers : {},
          revokedJtis: Array.isArray(parsed.revokedJtis)
            ? parsed.revokedJtis.filter((r) => r && typeof r.jti === 'string' && r.exp > nowSec)
            : [],
          systemState: {
            ...defaults.systemState,
            ...(parsed.systemState ?? {}),
          },
          paperTradingState: {
            initialCapitalUsd:
              typeof parsed.paperTradingState?.initialCapitalUsd === 'number'
                ? parsed.paperTradingState.initialCapitalUsd
                : defaults.paperTradingState.initialCapitalUsd,
            dailyBaselineEquityUsd:
              typeof parsed.paperTradingState?.dailyBaselineEquityUsd === 'number'
                ? parsed.paperTradingState.dailyBaselineEquityUsd
                : defaults.paperTradingState.dailyBaselineEquityUsd,
            dailyBaselineDateUtc:
              typeof parsed.paperTradingState?.dailyBaselineDateUtc === 'string'
                ? parsed.paperTradingState.dailyBaselineDateUtc
                : defaults.paperTradingState.dailyBaselineDateUtc,
            dailyBaselineDateEat:
              typeof parsed.paperTradingState?.dailyBaselineDateEat === 'string'
                ? parsed.paperTradingState.dailyBaselineDateEat
                : defaults.paperTradingState.dailyBaselineDateEat,
            limits: {
              ...defaults.paperTradingState.limits,
              ...(parsed.paperTradingState?.limits ?? {}),
            },
            lots: Array.isArray(parsed.paperTradingState?.lots)
              ? parsed.paperTradingState.lots
              : defaults.paperTradingState.lots,
            workingOrders: Array.isArray(parsed.paperTradingState?.workingOrders)
              ? parsed.paperTradingState.workingOrders
              : defaults.paperTradingState.workingOrders,
            fills: Array.isArray(parsed.paperTradingState?.fills)
              ? parsed.paperTradingState.fills
              : defaults.paperTradingState.fills,
          },
          brokerIntegrationState: {
            adapters: Array.isArray(parsed.brokerIntegrationState?.adapters)
              ? parsed.brokerIntegrationState.adapters
              : defaults.brokerIntegrationState.adapters,
            reconciliations: Array.isArray(parsed.brokerIntegrationState?.reconciliations)
              ? parsed.brokerIntegrationState.reconciliations
              : defaults.brokerIntegrationState.reconciliations,
            dispatches: Array.isArray(parsed.brokerIntegrationState?.dispatches)
              ? parsed.brokerIntegrationState.dispatches
              : defaults.brokerIntegrationState.dispatches,
          },
          idempotencyEntries: Array.isArray(parsed.idempotencyEntries)
            ? parsed.idempotencyEntries
            : defaults.idempotencyEntries,
          auditLedger: Array.isArray(parsed.auditLedger)
            ? parsed.auditLedger
            : defaults.auditLedger,
          strategyExperiments: Array.isArray(parsed.strategyExperiments)
            ? parsed.strategyExperiments
            : defaults.strategyExperiments,
          intelligenceProvenanceLedger: Array.isArray(parsed.intelligenceProvenanceLedger)
            ? parsed.intelligenceProvenanceLedger
            : defaults.intelligenceProvenanceLedger,
          arateSnapshotsBySymbol:
            parsed.arateSnapshotsBySymbol && typeof parsed.arateSnapshotsBySymbol === 'object'
              ? parsed.arateSnapshotsBySymbol
              : defaults.arateSnapshotsBySymbol ?? {},
          previousArbitrationBySymbol:
            parsed.previousArbitrationBySymbol && typeof parsed.previousArbitrationBySymbol === 'object'
              ? parsed.previousArbitrationBySymbol
              : defaults.previousArbitrationBySymbol ?? {},
          strategyCooldownUntilMs:
            parsed.strategyCooldownUntilMs && typeof parsed.strategyCooldownUntilMs === 'object'
              ? parsed.strategyCooldownUntilMs
              : defaults.strategyCooldownUntilMs ?? {},
          riskAuthorizationHistory: Array.isArray(parsed.riskAuthorizationHistory)
            ? parsed.riskAuthorizationHistory
            : defaults.riskAuthorizationHistory ?? [],
          riskRejectionHistory: Array.isArray(parsed.riskRejectionHistory)
            ? parsed.riskRejectionHistory
            : defaults.riskRejectionHistory ?? [],
          issuedAuthorizations: Array.isArray(parsed.issuedAuthorizations)
            ? parsed.issuedAuthorizations.filter((t) => t && !t.consumed && t.expiresAtMs > nowMs)
            : defaults.issuedAuthorizations ?? [],
          eventBusLog: Array.isArray(parsed.eventBusLog)
            ? parsed.eventBusLog
            : defaults.eventBusLog ?? [],
          outboxEvents: Array.isArray(parsed.outboxEvents)
            ? parsed.outboxEvents
            : defaults.outboxEvents ?? [],
          eventSequenceCounter:
            typeof parsed.eventSequenceCounter === 'number'
              ? parsed.eventSequenceCounter
              : defaults.eventSequenceCounter ?? 0,
          marketInfraConfig: parsed.marketInfraConfig
            ? {
                ...(defaults.marketInfraConfig ?? {
                  collarBps: 150,
                  maxStaleMs: 500,
                  totalTicksNormalized: 0,
                  totalTicksQuarantined: 0,
                  qualityEvents: [],
                  feeds: [],
                }),
                ...parsed.marketInfraConfig,
              }
            : defaults.marketInfraConfig,
          quantIntelConfig: parsed.quantIntelConfig
            ? {
                ...(defaults.quantIntelConfig ?? {
                  weights: { statArb: 35, microstructureMm: 30, macroTrend: 20, volSurfaceArb: 15 },
                  models: [],
                  featureDrift: [],
                }),
                ...parsed.quantIntelConfig,
              }
            : defaults.quantIntelConfig,
          chaosDrills: Array.isArray(parsed.chaosDrills)
            ? parsed.chaosDrills
            : defaults.chaosDrills ?? [],
          decisionsHistory: Array.isArray(parsed.decisionsHistory)
            ? parsed.decisionsHistory
            : defaults.decisionsHistory ?? [],
          executionEvents: Array.isArray(parsed.executionEvents)
            ? parsed.executionEvents
            : defaults.executionEvents ?? [],
          customInstruments: Array.isArray(parsed.customInstruments)
            ? parsed.customInstruments
            : defaults.customInstruments ?? [],
          assetClassCapsUsd:
            parsed.assetClassCapsUsd && typeof parsed.assetClassCapsUsd === 'object'
              ? parsed.assetClassCapsUsd
              : defaults.assetClassCapsUsd ?? {},
          validationReports: Array.isArray(parsed.validationReports)
            ? parsed.validationReports
            : defaults.validationReports ?? [],
          shadowPromotionProposals: Array.isArray(parsed.shadowPromotionProposals)
            ? parsed.shadowPromotionProposals
            : defaults.shadowPromotionProposals ?? [],
          killSwitchFsm:
            parsed.killSwitchFsm && typeof parsed.killSwitchFsm === 'object'
              ? parsed.killSwitchFsm
              : defaults.killSwitchFsm,
          usedRiskNonces: Array.isArray(parsed.usedRiskNonces)
            ? parsed.usedRiskNonces.slice(-2000)
            : defaults.usedRiskNonces ?? [],
          orderFsmRecords:
            parsed.orderFsmRecords && typeof parsed.orderFsmRecords === 'object'
              ? parsed.orderFsmRecords
              : defaults.orderFsmRecords ?? {},
          cieeDossiers: Array.isArray(parsed.cieeDossiers)
            ? parsed.cieeDossiers
            : defaults.cieeDossiers ?? [],
          smsReports: Array.isArray(parsed.smsReports)
            ? parsed.smsReports
            : defaults.smsReports ?? [],
          masGovernanceState:
            parsed.masGovernanceState && typeof parsed.masGovernanceState === 'object'
              ? parsed.masGovernanceState
              : defaults.masGovernanceState,
          phase3State:
            parsed.phase3State && typeof parsed.phase3State === 'object'
              ? {
                  ...createInitialPhase3DurableState(),
                  ...parsed.phase3State,
                  compliance: {
                    ...createInitialPhase3DurableState().compliance,
                    ...(parsed.phase3State.compliance ?? {}),
                    uraAccountantSignoff: {
                      ...createInitialPhase3DurableState().compliance.uraAccountantSignoff,
                      ...(parsed.phase3State.compliance?.uraAccountantSignoff ?? {}),
                    },
                  },
                  verifiedRunbooks: parsed.phase3State.verifiedRunbooks ?? {},
                  adrPromotionRecords: Array.isArray(parsed.phase3State.adrPromotionRecords)
                    ? parsed.phase3State.adrPromotionRecords
                    : [],
                }
              : defaults.phase3State,
          eventCheckpoints: Array.isArray(parsed.eventCheckpoints)
            ? parsed.eventCheckpoints.slice(0, 100)
            : defaults.eventCheckpoints ?? [],
          processedEventIds: Array.isArray(parsed.processedEventIds)
            ? parsed.processedEventIds.slice(-1500)
            : defaults.processedEventIds ?? [],
          mccCommands: Array.isArray(parsed.mccCommands)
            ? parsed.mccCommands.slice(0, 100)
            : defaults.mccCommands ?? [],
          configuredMacroEvents: Array.isArray(parsed.configuredMacroEvents)
            ? parsed.configuredMacroEvents
            : defaults.configuredMacroEvents ?? [],
          cashTransactions: Array.isArray(parsed.cashTransactions)
            ? parsed.cashTransactions.slice(0, 200)
            : defaults.cashTransactions ?? [],
          autopilotState:
            parsed.autopilotState && typeof parsed.autopilotState === 'object'
              ? {
                  ...(defaults.autopilotState ?? {
                    enabled: true,
                    interventionPolicy: 'CASH_TRANSACTIONS_ONLY',
                    executionScope: 'PAPER_AND_SHADOW_AUTO',
                    cycleCount: 0,
                    autoOrdersSubmitted: 0,
                    autoOrdersSkippedOrVetoed: 0,
                    autoReconciliationsRun: 0,
                    autoMaintenanceRuns: 0,
                    lastCycleAtUtc: null,
                    lastCycleAtEat: null,
                    lastActionSummary: 'Initialized autonomous loop',
                  }),
                  ...parsed.autopilotState,
                  interventionPolicy: 'CASH_TRANSACTIONS_ONLY',
                }
              : defaults.autopilotState,
          brokerCredentialVault: Array.isArray(parsed.brokerCredentialVault)
            ? parsed.brokerCredentialVault
            : defaults.brokerCredentialVault ?? [],
          customBrokerConnectors: Array.isArray(parsed.customBrokerConnectors)
            ? parsed.customBrokerConnectors
            : defaults.customBrokerConnectors ?? [],
          operatorVerifications:
            parsed.operatorVerifications && typeof parsed.operatorVerifications === 'object'
              ? parsed.operatorVerifications
              : defaults.operatorVerifications ?? {},
          aaciState:
            parsed.aaciState && typeof parsed.aaciState === 'object'
              ? {
                  schemaVersion: '1.0.0',
                  contextSnapshots: Array.isArray(parsed.aaciState.contextSnapshots)
                    ? parsed.aaciState.contextSnapshots.slice(0, 12)
                    : [],
                  situations: Array.isArray(parsed.aaciState.situations)
                    ? parsed.aaciState.situations.slice(0, 40)
                    : [],
                  predictiveAlerts: Array.isArray(parsed.aaciState.predictiveAlerts)
                    ? parsed.aaciState.predictiveAlerts.slice(0, 80)
                    : [],
                  recommendations: Array.isArray(parsed.aaciState.recommendations)
                    ? parsed.aaciState.recommendations.slice(0, 60)
                    : [],
                  agentTasks: Array.isArray(parsed.aaciState.agentTasks)
                    ? parsed.aaciState.agentTasks.slice(0, 100)
                    : [],
                  commands: Array.isArray(parsed.aaciState.commands)
                    ? parsed.aaciState.commands.slice(0, 100)
                    : [],
                  approvals: Array.isArray(parsed.aaciState.approvals)
                    ? parsed.aaciState.approvals.slice(0, 100)
                    : [],
                  feedbackRecords: Array.isArray(parsed.aaciState.feedbackRecords)
                    ? parsed.aaciState.feedbackRecords.slice(0, 120)
                    : [],
                  preferencesByUser:
                    parsed.aaciState.preferencesByUser && typeof parsed.aaciState.preferencesByUser === 'object'
                      ? parsed.aaciState.preferencesByUser
                      : {},
                }
              : defaults.aaciState,
          dualLaneState:
            parsed.dualLaneState && typeof parsed.dualLaneState === 'object'
              ? parsed.dualLaneState
              : defaults.dualLaneState,
          forensicAuditReports: Array.isArray(parsed.forensicAuditReports)
            ? parsed.forensicAuditReports.slice(0, 20)
            : defaults.forensicAuditReports ?? [],
          geminiResearchBriefs: Array.isArray(parsed.geminiResearchBriefs)
            ? parsed.geminiResearchBriefs.slice(0, 40)
            : defaults.geminiResearchBriefs ?? [],
          researchArmRecords: Array.isArray(parsed.researchArmRecords)
            ? parsed.researchArmRecords.slice(0, 60)
            : defaults.researchArmRecords ?? [],
          researchTrialsCount:
            typeof parsed.researchTrialsCount === 'number'
              ? parsed.researchTrialsCount
              : defaults.researchTrialsCount ?? 0,
          qrlExperiments: Array.isArray(parsed.qrlExperiments)
            ? parsed.qrlExperiments.slice(0, 60)
            : defaults.qrlExperiments ?? [],
          qrlTenStageRecords: Array.isArray(parsed.qrlTenStageRecords)
            ? parsed.qrlTenStageRecords.slice(0, 80)
            : defaults.qrlTenStageRecords ?? [],
          qrlMaReports: Array.isArray(parsed.qrlMaReports)
            ? parsed.qrlMaReports.slice(0, 20)
            : defaults.qrlMaReports ?? [],
          qrlHedgingSuites: Array.isArray(parsed.qrlHedgingSuites)
            ? parsed.qrlHedgingSuites.slice(0, 20)
            : defaults.qrlHedgingSuites ?? [],
          qrlNyBreakoutReports: Array.isArray(parsed.qrlNyBreakoutReports)
            ? parsed.qrlNyBreakoutReports.slice(0, 20)
            : defaults.qrlNyBreakoutReports ?? [],
          qrlHistoricalForecasts: Array.isArray(parsed.qrlHistoricalForecasts)
            ? parsed.qrlHistoricalForecasts.slice(0, 20)
            : defaults.qrlHistoricalForecasts ?? [],
          masterScreenConfig:
            parsed.masterScreenConfig && typeof parsed.masterScreenConfig === 'object'
              ? { ...(defaults.masterScreenConfig ?? {}), ...parsed.masterScreenConfig }
              : defaults.masterScreenConfig,
          cloudAutonomyState:
            parsed.cloudAutonomyState && typeof parsed.cloudAutonomyState === 'object'
              ? {
                  ...createInitialCloudAutonomyState(),
                  ...parsed.cloudAutonomyState,
                }
              : defaults.cloudAutonomyState ?? createInitialCloudAutonomyState(),
          auflcgeEntries: Array.isArray(parsed.auflcgeEntries)
            ? parsed.auflcgeEntries
            : defaults.auflcgeEntries ?? [],
          latestBrokerStatement:
            parsed.latestBrokerStatement && typeof parsed.latestBrokerStatement === 'object'
              ? parsed.latestBrokerStatement
              : defaults.latestBrokerStatement ?? null,
          reconciliationReports: Array.isArray(parsed.reconciliationReports)
            ? parsed.reconciliationReports.slice(0, 30)
            : defaults.reconciliationReports ?? [],
          l1CopilotProposals: Array.isArray(parsed.l1CopilotProposals)
            ? parsed.l1CopilotProposals.slice(0, 60)
            : defaults.l1CopilotProposals ?? [],
          cognitiveState:
            parsed.cognitiveState && typeof parsed.cognitiveState === 'object'
              ? {
                  conceptOutcomes: Array.isArray(parsed.cognitiveState.conceptOutcomes)
                    ? parsed.cognitiveState.conceptOutcomes.slice(-400)
                    : [],
                  conceptPosteriors:
                    parsed.cognitiveState.conceptPosteriors &&
                    typeof parsed.cognitiveState.conceptPosteriors === 'object'
                      ? parsed.cognitiveState.conceptPosteriors
                      : {},
                  candidateModels: Array.isArray(parsed.cognitiveState.candidateModels)
                    ? parsed.cognitiveState.candidateModels.slice(0, 50)
                    : [],
                  learningCycles: Array.isArray(parsed.cognitiveState.learningCycles)
                    ? parsed.cognitiveState.learningCycles.slice(0, 40)
                    : [],
                  latestKnowledgeGraph:
                    parsed.cognitiveState.latestKnowledgeGraph &&
                    typeof parsed.cognitiveState.latestKnowledgeGraph === 'object'
                      ? parsed.cognitiveState.latestKnowledgeGraph
                      : null,
                }
              : defaults.cognitiveState ?? {
                  conceptOutcomes: [],
                  conceptPosteriors: {},
                  candidateModels: [],
                  learningCycles: [],
                  latestKnowledgeGraph: null,
                },
          selfInterrogationState:
            parsed.selfInterrogationState && typeof parsed.selfInterrogationState === 'object'
              ? {
                  ...createInitialSelfInterrogationState(),
                  ...parsed.selfInterrogationState,
                  cycles: Array.isArray(parsed.selfInterrogationState.cycles)
                    ? parsed.selfInterrogationState.cycles.slice(0, 24)
                    : [],
                  escalations: Array.isArray(parsed.selfInterrogationState.escalations)
                    ? parsed.selfInterrogationState.escalations.slice(0, 50)
                    : [],
                }
              : defaults.selfInterrogationState ?? createInitialSelfInterrogationState(),
          globalIntelligenceState:
            parsed.globalIntelligenceState && typeof parsed.globalIntelligenceState === 'object'
              ? {
                  ...createInitialGlobalIntelligenceState(),
                  ...parsed.globalIntelligenceState,
                  centralBanks: Array.isArray(parsed.globalIntelligenceState.centralBanks) &&
                    parsed.globalIntelligenceState.centralBanks.length > 0
                    ? parsed.globalIntelligenceState.centralBanks
                    : createInitialGlobalIntelligenceState().centralBanks,
                  macroEvents: Array.isArray(parsed.globalIntelligenceState.macroEvents)
                    ? parsed.globalIntelligenceState.macroEvents.slice(0, 120)
                    : [],
                  geopoliticalEvents: Array.isArray(parsed.globalIntelligenceState.geopoliticalEvents)
                    ? parsed.globalIntelligenceState.geopoliticalEvents.slice(0, 120)
                    : [],
                  exnessObservations: Array.isArray(parsed.globalIntelligenceState.exnessObservations)
                    ? parsed.globalIntelligenceState.exnessObservations.slice(0, 100)
                    : [],
                  pipelineRuns: Array.isArray(parsed.globalIntelligenceState.pipelineRuns)
                    ? parsed.globalIntelligenceState.pipelineRuns.slice(0, 80)
                    : [],
                  processedDedupKeys: Array.isArray(parsed.globalIntelligenceState.processedDedupKeys)
                    ? parsed.globalIntelligenceState.processedDedupKeys.slice(-2000)
                    : [],
                }
              : defaults.globalIntelligenceState ?? createInitialGlobalIntelligenceState(),
        };
        return { state, loadedFromDisk: true, filePath };
      }
    } catch (err) {
      console.warn(`Corrupt durable state at ${filePath}, backing up and resetting:`, err);
      try {
        fs.renameSync(filePath, `${filePath}.corrupt.${Date.now()}`);
      } catch {
        // Ignore backup rename failure
      }
    }
  }

  const fresh: DurableAtlasState = {
    version: 1,
    savedAtIso: new Date().toISOString(),
    authSigningSecret: envSecret || crypto.randomBytes(32).toString('hex'),
    ...defaults,
  };
  saveDurableAtlasState(fresh, filePath);
  return { state: fresh, loadedFromDisk: false, filePath };
}

export function saveDurableAtlasState(state: DurableAtlasState, customPath?: string): void {
  const filePath = resolveStateFilePath(customPath);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const nowMs = Date.now();
  const cleanState: DurableAtlasState = {
    ...state,
    version: 1,
    savedAtIso: new Date().toISOString(),
    revokedJtis: state.revokedJtis.filter((r) => r.exp > nowSec),
    issuedAuthorizations: Array.isArray(state.issuedAuthorizations)
      ? state.issuedAuthorizations.filter((t) => t && !t.consumed && t.expiresAtMs > nowMs)
      : state.issuedAuthorizations,
  };

  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cleanState, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function inspectDurableStoreMetrics(customPath?: string): {
  filePath: string;
  exists: boolean;
  bytes: number;
  lastModifiedIso: string | null;
} {
  const filePath = resolveStateFilePath(customPath);
  try {
    const stat = fs.statSync(filePath);
    return {
      filePath,
      exists: stat.isFile(),
      bytes: stat.size,
      lastModifiedIso: stat.mtime.toISOString(),
    };
  } catch {
    return {
      filePath,
      exists: false,
      bytes: 0,
      lastModifiedIso: null,
    };
  }
}

export interface EncryptedStateBackupBundle {
  backupId: string;
  orgId: string;
  keyVersion: string;
  scope: 'LIVE_PRODUCTION';
  checksumSha256: string;
  payloadBytes: number;
  createdAtIso: string;
  envelope: EncryptedEnvelopePayload;
}

export function exportEncryptedStateBackup(
  state: DurableAtlasState,
  options: {
    orgId?: string;
    keyVersion?: string;
    masterKekHex?: string;
    nowIso?: string;
  } = {}
): EncryptedStateBackupBundle {
  const orgId = (options.orgId ?? 'ORG-ATLAS-DEFAULT').trim();
  const keyVersion = (options.keyVersion ?? 'dr-v1').trim();
  const nowIso = options.nowIso ?? new Date().toISOString();
  const plaintext = JSON.stringify(state);
  const checksumSha256 = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  const payloadBytes = Buffer.byteLength(plaintext, 'utf8');

  const envelope = encryptWithEnvelope(
    plaintext,
    {
      orgId,
      providerId: 'ATLAS_DURABLE_BACKUP',
      keyVersion,
      scope: 'LIVE_PRODUCTION',
    },
    { masterKekHex: options.masterKekHex, nowIso }
  );

  return {
    backupId: `BKP-${checksumSha256.slice(0, 8).toUpperCase()}`,
    orgId,
    keyVersion,
    scope: 'LIVE_PRODUCTION',
    checksumSha256,
    payloadBytes,
    createdAtIso: nowIso,
    envelope,
  };
}

export function verifyAndRestoreEncryptedBackup(
  bundle: EncryptedStateBackupBundle,
  options: {
    expectedOrgId?: string;
    expectKeyVersion?: string;
    masterKekHex?: string;
  } = {}
): { state: DurableAtlasState; restoredBytes: number; checksumSha256: string } {
  const expectedOrgId = (options.expectedOrgId ?? bundle.orgId).trim();
  const expectKeyVersion = (options.expectKeyVersion ?? bundle.keyVersion).trim();

  const plaintext = decryptWithEnvelope(
    bundle.envelope,
    {
      orgId: expectedOrgId,
      providerId: 'ATLAS_DURABLE_BACKUP',
      keyVersion: expectKeyVersion,
      scope: 'LIVE_PRODUCTION',
    },
    { masterKekHex: options.masterKekHex }
  );

  const actualDigest = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  if (actualDigest !== bundle.checksumSha256) {
    throw new Error('BACKUP_CHECKSUM_MISMATCH: Restored digest does not match manifest SHA-256.');
  }

  const parsed = JSON.parse(plaintext) as Partial<DurableAtlasState>;
  if (!parsed || parsed.version !== 1 || !parsed.systemState || !Array.isArray(parsed.auditLedger)) {
    throw new Error('BACKUP_SCHEMA_INVALID: Decrypted state bundle failed structural validation.');
  }

  return {
    state: parsed as DurableAtlasState,
    restoredBytes: Buffer.byteLength(plaintext, 'utf8'),
    checksumSha256: actualDigest,
  };
}

