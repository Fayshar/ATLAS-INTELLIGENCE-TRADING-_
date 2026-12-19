import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { WebSocket } from 'ws';
import { INITIAL_ASSETS } from '../../data/mockMarketData.ts';
import type { Candle, MarketAsset, Order, OrderBookEntry, PlaneId, TradeTick } from '../../types/atlas.ts';
import {
  GENESIS_AUDIT_HASH,
  ChainedAuditRecord,
  createChainedAuditRecord,
} from '../../domain/auditChain.ts';
import {
  DEFAULT_PAPER_RISK_LIMITS,
  INITIAL_PAPER_CAPITAL_USD,
  PaperFillRecord,
  PaperRiskLimits,
  StoredPositionLot,
  applyFillToPositionLot,
  markPositionsAndComputeRisk,
} from '../../domain/paperTradingEngine.ts';
import {
  BrokerAdapterId,
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  ReconciliationItem,
  createInitialBrokerAdapters,
  resolveAdapterIdForSymbol,
  runBrokerReconciliationSweep,
} from '../../domain/brokerIntegration.ts';
import {
  type AuflcgeCorrectionKind,
  type AuflcgeLedgerEntry,
  type AuflcgeReconciliationReport,
  type BrokerStatementSnapshot,
  appendAuflcgeEntry,
  bootstrapAuflcgeEntriesFromLegacyState,
  computeOvernightSwapPosting,
  createCorrectionReversalEntry,
  reconcileAuflcgeThreeWay,
  summarizeAuflcgeLedger,
} from '../../domain/unifiedFinancialLedger.ts';
import {
  DataQualityEvent,
  INITIAL_VENUE_FEEDS,
  NormalizedTickRecord,
  VenueFeedConnector,
} from '../../domain/marketInfrastructure.ts';
import {
  AlphaModelRecord,
  DEFAULT_ENSEMBLE_WEIGHTS,
  EnsembleAlphaWeights,
  FeatureDriftMetric,
  INITIAL_ALPHA_MODELS,
  INITIAL_FEATURE_DRIFT,
} from '../../domain/quantAnalytics.ts';
import type { BacktestExperimentResult } from '../../domain/strategyBacktester.ts';
import type { ProvenanceRecord } from '../../domain/totalMarketIntelligence.ts';
import type { MarketRegime, MarketStateSnapshot } from '../../domain/arateEngine.ts';
import type { AdaptiveArbitrationDecision } from '../../domain/adaptiveIntelligence.ts';
import type { TradeCandidate } from '../../domain/strategyOrchestrator.ts';
import type { McdeDecompositionSnapshot } from '../../domain/mcdeEngine.ts';
import { runAnalyticalMcdePipeline } from '../../../ATLAS/divisions/analytical_intelligence/MathematicalCandleDecompositionEngine.ts';
import {
  createInitialCloudAutonomyState,
  isLiveAutonomyLevel,
  type CloudAutonomyDurableState,
  type L1CopilotProposal,
} from '../../domain/cloudAutonomyEngine.ts';
import { evaluateAutonomousApprovalDecision } from '../../domain/autonomousApprovalPolicy.ts';
import {
  createInitialSelfInterrogationState,
  type DurableSelfInterrogationState,
} from '../../domain/autonomousInterrogationEngine.ts';
import {
  createInitialGlobalIntelligenceState,
  type DurableGlobalIntelligenceState,
} from '../../domain/globalIntelligenceEngine.ts';
import {
  type RiskAuthorizationPipelineInput,
  type RiskRejectionRecord,
  type ShortLivedAuthorizationToken,
  evaluateRiskAuthorizationPipeline,
  revokeAuthorizationToken,
  verifyAndConsumeAuthorizationToken,
} from '../../domain/riskAuthorization.ts';
import {
  type KillSwitchFsmSnapshot,
  beginKillSwitchRecoveryFsm,
  completeKillSwitchRecoveryFsm,
  createInitialKillSwitchSnapshot,
  triggerKillSwitchFsm,
} from '../../domain/killSwitchFsm.ts';
import {
  type ExecutionOrderFsmRecord,
  type ExecutionOrderState12,
  createOrderFsmRecord,
  transitionOrderState,
} from '../../domain/orderLifecycleFsm.ts';
import type { AtlasEventEnvelope, AtlasEventType, MccEventOutcome, OutboxEventRecord } from '../../domain/eventOutboxCatalog.ts';
import {
  type AutopilotStatusSummary,
  buildMccEventEnvelope,
  type CashTransactionChannel,
  type CashTransactionCurrency,
  type CashTransactionRecord,
  type CashTransactionType,
  type ConfiguredMacroEvent,
  DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
  formatDualTimestamps,
  type MasterScreenObjectiveConfig,
  type MccCommandRecord,
  type MccOperatingMode,
  type MccSignedCheckpoint,
  validateAndComputeCashTransaction,
  validateEventAgainstRegistry,
} from '../../domain/mccTelemetry.ts';
import type { ChaosDrillResult } from '../../domain/productionValidation.ts';
import {
  type AtlasModuleId,
  type OmsExecutionEventBaseV1,
  type TradeDecisionV1,
  buildMarketSnapshotRef,
  canonicalPayloadDigest,
} from '../../domain/contracts.ts';
import {
  type AssetClassCapitalCapsUsd,
  DEFAULT_ASSET_CLASS_CAPS_USD,
  type ExtensibleInstrumentRecord,
  type ShadowPromotionProposal,
  type StatisticalValidationReport,
} from '../../domain/tradingIntelligence.ts';
import type { CieeDossier } from '../../domain/ciee/dossierBuilder.ts';
import type { StrategyMonitoringReport } from '../../domain/smsMonitor.ts';
import {
  createInitialMasGovernanceState,
  type MasGovernanceState,
} from '../../domain/masGovernance.ts';
import {
  createInitialPhase3DurableState,
  type Phase3DurableState,
} from '../../domain/phase3Readiness.ts';
import {
  type DurableCognitiveState,
  DurableAtlasState,
  StoredAuthUser,
  loadDurableAtlasState,
  saveDurableAtlasState,
} from '../../lib/durableServerStore.ts';
import {
  type BrokerConnectorCapabilitySpec,
  evaluateBrokerFourGateReadiness,
  evaluateExnessMt5Readiness,
  getBrokerCapabilityRegistry,
} from '../../domain/brokerCapabilityRegistry.ts';
import {
  type VaultedBrokerCredentialRecord,
  findVaultRecord,
  toPublicVaultMetadata,
  unsealBrokerCredentialsFromVault,
  verifyVaultEnvironmentIsolationSelfTest,
} from '../../lib/brokerCredentialVault.ts';
import {
  OperatorVerificationManager,
  type StoredOperatorVerificationRecord,
} from '../../lib/operatorVerificationStore.ts';
import type { DurableAaciState } from '../../domain/aaciContracts.ts';
import { brokerConfigManager } from '../../lib/brokerConfigUtility.ts';
import {
  ExecutionGatewayVerifier,
  RiskGuardianSigner,
  type SigningScope,
} from '../../lib/riskSigningAuthority.ts';
import {
  AuthenticatedPrincipal,
  AuthStateAccessors,
  createAuthMiddleware,
} from '../../lib/serverAuth.ts';
import {
  PersistedMarketBar,
  loadPersistedMarketHistory,
} from '../../lib/marketDataConnectors.ts';
import {
  PersistedHistoricalDataset,
  loadHistoricalDatasets,
} from '../../lib/historicalDataStore.ts';
import type { PipelineExecutionRun } from '../../../ATLAS/core/orchestrator/centralOrchestrator.ts';
import type { IntelligenceResult } from '../../../ATLAS/intelligence/contracts/intelligenceResult.ts';
import {
  DEFAULT_MICRO_PROFIT_CONFIG,
  createInitialLongTermState,
  evaluateDualLaneCoordinator,
} from '../../domain/dualLaneStrategies.ts';
import {
  type Forensic15ScenarioSuiteReport,
  runForensic15ScenarioSuite,
} from '../../domain/forensicBacktester.ts';
import type {
  GeminiResearchEnvelope,
  ResearchExperimentArmRecord,
} from '../../domain/intelligenceGatewayPort.ts';
import type {
  QrlExperimentRecord,
  QrlHedgingSuiteReport,
  QrlMaResearchReport,
  QrlMultiYearForecastReport,
  QrlNyBreakoutReport,
  TenStageLifecycleRecord,
} from '../../domain/qrlResearchEngine.ts';
import type { DurableDualLaneState } from '../../lib/durableServerStore.ts';
import { appendLedgerArchiveRecord } from '../services/ledgerArchiveService.ts';
import {
  createInitialFxProBridgeServiceState,
  type FxProBridgeServiceState,
} from '../../lib/fxproMt5BridgeService.ts';
import { createFundamentalVintageStore } from '../../lib/fundamentalStore.ts';
import {
  buildEventRiskWindowFromMacroEvent,
  evaluateEventRiskWindows,
} from '../../domain/fundamentalEvents.ts';
import { analyzeAssetFundamentals } from '../../domain/fundamentalAnalyzers.ts';
import type { FundamentalEventRiskWindowV1 } from '../../domain/contracts.ts';
import { createUnifiedSecurityFirewall } from '../../security/firewall/index.ts';

export type AuthedRequest = express.Request & { principal?: AuthenticatedPrincipal };

export const DEFAULT_SEEDED_FILLS: PaperFillRecord[] = [];

export const MAX_IDEMPOTENCY_ENTRIES = 500;
const MAX_AUDIT_LEDGER = 250;
const MAX_EVENT_LOG = 400;
const MAX_AUTH_HISTORY = 40;
const MAX_DECISIONS_HISTORY = 120;
const MAX_EXECUTION_EVENTS = 200;
const MAX_PROCESSED_EVENT_IDS = 1500;

export interface WsTicketRecord {
  ticket: string;
  principal: AuthenticatedPrincipal;
  expiresAtMs: number;
}

export interface AtlasRuntimeOptions {
  rootDir: string;
  stateFilePath?: string;
}

export function createAtlasRuntime(options: AtlasRuntimeOptions) {
  const serverStartedAt = Date.now();
  const firebaseConfigured = fs.existsSync(path.resolve(options.rootDir, 'firebase-applet-config.json'));

  const nowBootDual = formatDualTimestamps(serverStartedAt);
  const bootDateUtc = nowBootDual.utcIso.slice(0, 10);
  const bootDateEat = nowBootDual.eatIso.slice(0, 10);

  const initialFeeds = INITIAL_VENUE_FEEDS.map((f) => ({ ...f })) as VenueFeedConnector[];
  const initialQualityEvents: DataQualityEvent[] = [];

  const {
    state: durableBootState,
    loadedFromDisk: durableRestoredFromDisk,
    filePath: resolvedStateFilePath,
  } = loadDurableAtlasState(
    {
      authUsers: {},
      revokedJtis: [],
      systemState: {
        killSwitchActive: false,
        circuitBreakerActive: false,
        circuitBreakerTriggeredAt: null,
        activeTradingMode: 'AUTO',
        ordersCount: 0,
      },
      paperTradingState: {
        initialCapitalUsd: INITIAL_PAPER_CAPITAL_USD,
        dailyBaselineEquityUsd: INITIAL_PAPER_CAPITAL_USD,
        dailyBaselineDateUtc: bootDateUtc,
        dailyBaselineDateEat: bootDateEat,
        limits: { ...DEFAULT_PAPER_RISK_LIMITS },
        lots: [],
        workingOrders: [],
        fills: [],
      },
      brokerIntegrationState: {
        adapters: createInitialBrokerAdapters(),
        reconciliations: [],
        dispatches: [],
      },
      idempotencyEntries: [],
      auditLedger: [
        createChainedAuditRecord(
          {
            id: 'AUD-GENESIS-01',
            timestamp: new Date().toLocaleTimeString(),
            actor: 'ATLAS_KERNEL',
            action: 'SYSTEM_INITIALIZED',
            details: 'Initialized SHA-256 tamper-evident audit chain and clean flat paper OMS durable ledger.',
            plane: 'P2_CONTROL_PLANE',
          },
          GENESIS_AUDIT_HASH
        ),
      ],
      strategyExperiments: [],
      intelligenceProvenanceLedger: [],
      arateSnapshotsBySymbol: {},
      previousArbitrationBySymbol: {},
      strategyCooldownUntilMs: {},
      riskAuthorizationHistory: [],
      riskRejectionHistory: [],
      issuedAuthorizations: [],
      eventBusLog: [],
      outboxEvents: [],
      eventSequenceCounter: 0,
      marketInfraConfig: {
        collarBps: 150,
        maxStaleMs: 500,
        totalTicksNormalized: 0,
        totalTicksQuarantined: 0,
        qualityEvents: initialQualityEvents,
        feeds: initialFeeds,
      },
      quantIntelConfig: {
        weights: { ...DEFAULT_ENSEMBLE_WEIGHTS },
        models: INITIAL_ALPHA_MODELS.map((m) => ({ ...m })),
        featureDrift: INITIAL_FEATURE_DRIFT.map((f) => ({ ...f })),
      },
      chaosDrills: [],
      decisionsHistory: [],
      executionEvents: [],
      customInstruments: [],
      assetClassCapsUsd: { ...DEFAULT_ASSET_CLASS_CAPS_USD },
      validationReports: [],
      shadowPromotionProposals: [],
      killSwitchFsm: createInitialKillSwitchSnapshot(),
      usedRiskNonces: [],
      orderFsmRecords: {},
      cieeDossiers: [],
      smsReports: [],
      masGovernanceState: createInitialMasGovernanceState(),
      phase3State: createInitialPhase3DurableState(),
      eventCheckpoints: [],
      processedEventIds: [],
      mccCommands: [],
      configuredMacroEvents: [],
      cashTransactions: [],
      autopilotState: {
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
        lastActionSummary: 'Full automation loop armed (cash transactions only human policy)',
      },
      brokerCredentialVault: [],
      cognitiveState: {
        conceptOutcomes: [],
        conceptPosteriors: {},
        candidateModels: [],
        learningCycles: [],
        latestKnowledgeGraph: null,
      },
      customBrokerConnectors: [],
      operatorVerifications: {},
      aaciState: {
        schemaVersion: '1.0.0',
        contextSnapshots: [],
        situations: [],
        predictiveAlerts: [],
        recommendations: [],
        agentTasks: [],
        commands: [],
        approvals: [],
        feedbackRecords: [],
        preferencesByUser: {},
      },
      dualLaneState: {
        microConfig: { ...DEFAULT_MICRO_PROFIT_CONFIG },
        microPositions: [],
        longTermStates: [],
        longTermConfigsByPositionId: {},
        cooldownsByKey: {},
      },
      forensicAuditReports: [],
      geminiResearchBriefs: [],
      researchArmRecords: [],
      researchTrialsCount: 0,
      masterScreenConfig: { ...DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG },
      auflcgeEntries: [],
      latestBrokerStatement: null,
      reconciliationReports: [],
    },
    options.stateFilePath
  );

  const durableStore: DurableAtlasState = durableBootState;
  const riskSigner = new RiskGuardianSigner(undefined, 'PAPER_RESEARCH');
  const liveRiskSigner = new RiskGuardianSigner(undefined, 'LIVE_PRODUCTION');
  const executionVerifier = new ExecutionGatewayVerifier(
    riskSigner.publicKeyPem,
    durableStore.usedRiskNonces ?? [],
    { keyId: riskSigner.getKeyId(), scope: 'PAPER_RESEARCH' }
  );
  executionVerifier.registerPublicKey({
    keyId: liveRiskSigner.getKeyId(),
    publicKeyPem: liveRiskSigner.publicKeyPem,
    scope: 'LIVE_PRODUCTION',
  });

  let killSwitchFsm: KillSwitchFsmSnapshot =
    durableStore.killSwitchFsm ?? createInitialKillSwitchSnapshot();
  if (durableStore.systemState.killSwitchActive && killSwitchFsm.state === 'ARMED') {
    killSwitchFsm = triggerKillSwitchFsm(killSwitchFsm, {
      actor: 'DURABLE_BOOT_RECOVERY',
      reason: 'Persisted killSwitchActive flag restored in TRIGGERED posture',
      nowIso: new Date().toISOString(),
      existingWorkingOrderIds: (durableStore.paperTradingState.workingOrders ?? []).map((o) => o.id),
      activeUnconsumedAuthIds: [],
    });
  }

  const orderFsmMap = new Map<string, ExecutionOrderFsmRecord>(
    Object.entries(durableStore.orderFsmRecords ?? {})
  );

  const systemState = {
    killSwitchActive: durableStore.systemState.killSwitchActive,
    circuitBreakerActive: durableStore.systemState.circuitBreakerActive,
    circuitBreakerTriggeredAt: durableStore.systemState.circuitBreakerTriggeredAt,
    activeTradingMode: durableStore.systemState.activeTradingMode,
    leverage: 0,
    maxAllowedLeverage: durableStore.paperTradingState.limits.maxGrossLeverage,
    dailyLossLimit: durableStore.paperTradingState.limits.dailyLossLimitUsd,
    currentDailyPnL: 0,
    var99: 0,
    varLimit: durableStore.paperTradingState.limits.var99LimitUsd,
    activeSessions: 1,
    ordersCount: durableStore.systemState.ordersCount,
    rateLimitTokens: 1000,
    rateLimitCapacity: 1000,
    throttledRequests: 0,
    kafkaLagMs: 1.4,
    otelTracesCount: 0,
    sloHealthy: true,
  };

  const paperTradingState = {
    initialCapitalUsd: durableStore.paperTradingState.initialCapitalUsd,
    dailyBaselineEquityUsd:
      typeof durableStore.paperTradingState.dailyBaselineEquityUsd === 'number'
        ? durableStore.paperTradingState.dailyBaselineEquityUsd
        : durableStore.paperTradingState.initialCapitalUsd,
    dailyBaselineDateUtc: durableStore.paperTradingState.dailyBaselineDateUtc ?? bootDateUtc,
    dailyBaselineDateEat: durableStore.paperTradingState.dailyBaselineDateEat ?? bootDateEat,
    limits: { ...durableStore.paperTradingState.limits } as PaperRiskLimits,
    lots: durableStore.paperTradingState.lots.map((l) => ({ ...l })) as StoredPositionLot[],
    workingOrders: durableStore.paperTradingState.workingOrders.map((o) => ({ ...o })) as Order[],
    fills: durableStore.paperTradingState.fills.map((f) => ({ ...f })) as PaperFillRecord[],
  };

  const defaultAdapters = createInitialBrokerAdapters();
  const persistedAdapterById = new Map(
    durableStore.brokerIntegrationState.adapters.map((a) => [a.adapterId, a])
  );
  const mergedAdapters: BrokerAdapterSession[] = [
    ...durableStore.brokerIntegrationState.adapters.map((a) => {
      const def = defaultAdapters.find((d) => d.adapterId === a.adapterId);
      return {
        ...def,
        ...a,
        assetClasses: Array.isArray(a.assetClasses) ? a.assetClasses : def?.assetClasses ?? [],
        uncertainSymbols: Array.isArray(a.uncertainSymbols) ? a.uncertainSymbols : [],
      };
    }),
    ...defaultAdapters.filter((def) => !persistedAdapterById.has(def.adapterId)),
  ];

  const brokerIntegrationState = {
    adapters: mergedAdapters,
    reconciliations: durableStore.brokerIntegrationState.reconciliations.map((r) => ({ ...r })) as ReconciliationItem[],
    dispatches: durableStore.brokerIntegrationState.dispatches.map((d) => ({ ...d })) as BrokerDispatchReceipt[],
  };

  const runtimeDataDir = path.dirname(resolvedStateFilePath);
  const historicalDatasetsFilePath = path.join(runtimeDataDir, 'historical-datasets.json');
  const marketHistoryFilePath = path.join(runtimeDataDir, 'market-history.json');

  const strategyResearchState = {
    experiments: [...durableStore.strategyExperiments] as BacktestExperimentResult[],
    datasets: loadHistoricalDatasets(historicalDatasetsFilePath) as Record<
      string,
      PersistedHistoricalDataset
    >,
  };

  const persistedHistory = loadPersistedMarketHistory(marketHistoryFilePath) as Record<
    string,
    PersistedMarketBar[]
  >;
  const rebasedAssets = INITIAL_ASSETS.map((a) => {
    const histBars = persistedHistory[a.symbol];
    const latestHist = histBars && histBars.length > 0 ? histBars[histBars.length - 1] : null;
    const dsBars = strategyResearchState.datasets[a.symbol]?.bars;
    const latestDs = dsBars && dsBars.length > 0 ? dsBars[dsBars.length - 1] : null;
    const seedPrice =
      latestHist && Number.isFinite(latestHist.close) && latestHist.close > 0
        ? Number(latestHist.close.toFixed(a.decimals))
        : latestDs && Number.isFinite(latestDs.close) && latestDs.close > 0
        ? Number(latestDs.close.toFixed(a.decimals))
        : a.price;
    return {
      ...a,
      price: seedPrice,
      high24h: Number(Math.max(seedPrice * 1.005, seedPrice).toFixed(a.decimals)),
      low24h: Number(Math.min(seedPrice * 0.995, seedPrice).toFixed(a.decimals)),
      feedSource: 'SIMULATED_RANDOM_WALK' as const,
    };
  }) as MarketAsset[];

  const hydratedInfra = durableStore.marketInfraConfig;
  const marketInfraState = {
    assets: rebasedAssets,
    feeds: (hydratedInfra?.feeds && hydratedInfra.feeds.length > 0
      ? hydratedInfra.feeds.map((f) => ({
          ...f,
          assetClasses: Array.isArray(f.assetClasses) ? f.assetClasses : [],
        }))
      : initialFeeds) as VenueFeedConnector[],
    externalOrderBooks: new Map<string, { bids: OrderBookEntry[]; asks: OrderBookEntry[]; venue: string; fetchedAtIso: string }>(),
    persistedHistory,
    externalSyncStats: {
      lastPollIso: null as string | null,
      liveCount: 0,
      failuresCount: 0,
    },
    collarBps: hydratedInfra?.collarBps ?? 150,
    maxStaleMs: hydratedInfra?.maxStaleMs ?? 500,
    totalTicksNormalized: hydratedInfra?.totalTicksNormalized ?? 0,
    totalTicksQuarantined: hydratedInfra?.totalTicksQuarantined ?? 0,
    qualityEvents: (hydratedInfra?.qualityEvents ?? []).map((e) => ({ ...e })) as DataQualityEvent[],
    tickRingBuffer: [] as NormalizedTickRecord[],
    recentTrades: [] as TradeTick[],
    candlesCache: new Map<string, Candle[]>(),
    candlesSourceByKey: new Map<string, 'LIVE' | 'HIST' | 'SYNTH'>(),
    lastSequenceBySymbol: new Map<string, number>(),
  };

  const hydratedQuant = durableStore.quantIntelConfig;
  const quantIntelState = {
    weights: (hydratedQuant?.weights ? { ...hydratedQuant.weights } : { ...DEFAULT_ENSEMBLE_WEIGHTS }) as EnsembleAlphaWeights,
    models: (hydratedQuant?.models && hydratedQuant.models.length > 0
      ? hydratedQuant.models.map((m) => ({ ...m }))
      : INITIAL_ALPHA_MODELS.map((m) => ({ ...m }))) as AlphaModelRecord[],
    featureDrift: (hydratedQuant?.featureDrift && hydratedQuant.featureDrift.length > 0
      ? hydratedQuant.featureDrift.map((f) => ({ ...f }))
      : INITIAL_FEATURE_DRIFT.map((f) => ({ ...f }))) as FeatureDriftMetric[],
    manualDriftSimulationActive: false,
    priceHistoryMap: Object.fromEntries(
      marketInfraState.assets.map((asset) => [asset.symbol, [asset.price]])
    ) as Record<string, number[]>,
  };

  const arateSnapshotsBySymbol: Record<string, MarketStateSnapshot> = {
    ...(durableStore.arateSnapshotsBySymbol ?? {}),
  };
  const previousArbitrationBySymbol: Record<string, AdaptiveArbitrationDecision> = {
    ...(durableStore.previousArbitrationBySymbol ?? {}),
  };
  const strategyCooldownUntilMs: Record<string, number> = {
    ...(durableStore.strategyCooldownUntilMs ?? {}),
  };
  const mcdeSnapshotsBySymbol: Record<string, McdeDecompositionSnapshot> = {};
  const fxproMt5State: FxProBridgeServiceState = createInitialFxProBridgeServiceState();
  const cloudAutonomyState: CloudAutonomyDurableState = durableStore.cloudAutonomyState
    ? {
        ...createInitialCloudAutonomyState(),
        ...durableStore.cloudAutonomyState,
        keepRunningWhenClientOffline:
          durableStore.cloudAutonomyState.keepRunningWhenClientOffline ?? true,
      }
    : createInitialCloudAutonomyState();
  let l1CopilotProposals: L1CopilotProposal[] = Array.isArray(durableStore.l1CopilotProposals)
    ? [...durableStore.l1CopilotProposals]
    : [];
  const cognitiveState: DurableCognitiveState = durableStore.cognitiveState
    ? {
        conceptOutcomes: [...(durableStore.cognitiveState.conceptOutcomes ?? [])],
        conceptPosteriors: { ...(durableStore.cognitiveState.conceptPosteriors ?? {}) },
        candidateModels: [...(durableStore.cognitiveState.candidateModels ?? [])],
        learningCycles: [...(durableStore.cognitiveState.learningCycles ?? [])],
        latestKnowledgeGraph: durableStore.cognitiveState.latestKnowledgeGraph ?? null,
      }
    : {
        conceptOutcomes: [],
        conceptPosteriors: {},
        candidateModels: [],
        learningCycles: [],
        latestKnowledgeGraph: null,
      };
  let latestTradeCandidates: TradeCandidate[] = [];

  const issuedAuthorizationsMap = new Map<string, ShortLivedAuthorizationToken>();
  for (const tok of durableStore.issuedAuthorizations ?? []) {
    if (tok && tok.authorizationId) {
      issuedAuthorizationsMap.set(tok.authorizationId, tok);
    }
  }
  const riskAuthorizationHistory: ShortLivedAuthorizationToken[] = [
    ...(durableStore.riskAuthorizationHistory ?? []),
  ];
  const riskRejectionHistory: RiskRejectionRecord[] = [
    ...(durableStore.riskRejectionHistory ?? []),
  ];
  const eventBusLog: AtlasEventEnvelope[] = [...(durableStore.eventBusLog ?? [])];
  const outboxEvents: OutboxEventRecord[] = [...(durableStore.outboxEvents ?? [])];
  let eventSequenceCounter = durableStore.eventSequenceCounter ?? 0;

  const idempotencyCache = new Map<string, Record<string, unknown>>(durableStore.idempotencyEntries);
  const auditLedger: ChainedAuditRecord[] = durableStore.auditLedger;
  const intelligenceProvenanceLedger: ProvenanceRecord[] = [...durableStore.intelligenceProvenanceLedger];
  const productionValidationState = {
    chaosDrills: [...(durableStore.chaosDrills ?? [])] as ChaosDrillResult[],
  };
  const decisionsHistory: TradeDecisionV1[] = [...(durableStore.decisionsHistory ?? [])];
  const executionEvents: OmsExecutionEventBaseV1[] = [...(durableStore.executionEvents ?? [])];
  const customInstruments: ExtensibleInstrumentRecord[] = [...(durableStore.customInstruments ?? [])];
  const assetClassCapsUsd: AssetClassCapitalCapsUsd = {
    ...DEFAULT_ASSET_CLASS_CAPS_USD,
    ...(durableStore.assetClassCapsUsd ?? {}),
  };
  const validationReports: StatisticalValidationReport[] = [...(durableStore.validationReports ?? [])];
  const shadowPromotionProposals: ShadowPromotionProposal[] = [
    ...(durableStore.shadowPromotionProposals ?? []),
  ];
  const cieeDossiers: CieeDossier[] = [...(durableStore.cieeDossiers ?? [])];
  const smsReports: StrategyMonitoringReport[] = [...(durableStore.smsReports ?? [])];
  const orchestratorPipelineRuns: PipelineExecutionRun[] = [];
  const intelligenceResults: IntelligenceResult[] = [];

  const recordOrchestratorRun = (run: PipelineExecutionRun) => {
    orchestratorPipelineRuns.unshift(run);
    if (orchestratorPipelineRuns.length > 25) orchestratorPipelineRuns.length = 25;
  };

  const recordIntelligenceResult = (result: IntelligenceResult) => {
    intelligenceResults.unshift(result);
    if (intelligenceResults.length > 30) intelligenceResults.length = 30;
  };
  let masGovernanceState: MasGovernanceState =
    durableStore.masGovernanceState ?? createInitialMasGovernanceState();
  const envLiveUnlock = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';
  if (isLiveAutonomyLevel(masGovernanceState.autonomyLevel) && !envLiveUnlock) {
    masGovernanceState = {
      ...masGovernanceState,
      autonomyLevel: 'L2_GUARDED_PAPER_AUTO',
      phaseCeiling: 'L2_GUARDED_PAPER_AUTO',
      liveTradingEnabled: false,
      liveLockReason:
        'ATLAS_LIVE_TRADING_ENABLED !== "true": Clamped L3+ live level to L2_GUARDED_PAPER_AUTO on boot.',
    };
    systemState.activeTradingMode = 'AUTO';
  }
  let phase3State: Phase3DurableState = durableStore.phase3State
    ? {
        ...createInitialPhase3DurableState(),
        ...durableStore.phase3State,
      }
    : createInitialPhase3DurableState();

  const eventCheckpoints: MccSignedCheckpoint[] = [...(durableStore.eventCheckpoints ?? [])];
  const processedEventIds: string[] = [...(durableStore.processedEventIds ?? [])];
  const processedEventSet = new Set<string>(processedEventIds);
  const mccCommands: MccCommandRecord[] = [...(durableStore.mccCommands ?? [])];
  const configuredMacroEvents: ConfiguredMacroEvent[] = [...(durableStore.configuredMacroEvents ?? [])];
  const fundamentalStore = createFundamentalVintageStore(resolvedStateFilePath);
  const cashTransactions: CashTransactionRecord[] = [...(durableStore.cashTransactions ?? [])];
  let auflcgeEntries: AuflcgeLedgerEntry[] =
    Array.isArray(durableStore.auflcgeEntries) && durableStore.auflcgeEntries.length > 0
      ? durableStore.auflcgeEntries.map((e) => ({
          ...e,
          postings: Array.isArray(e.postings) ? e.postings.map((p) => ({ ...p })) : [],
        }))
      : bootstrapAuflcgeEntriesFromLegacyState({
          initialCapitalUsd: paperTradingState.initialCapitalUsd,
          lots: paperTradingState.lots,
          fills: paperTradingState.fills,
          cashTransactions,
          fxUsdUgxRate: 3720,
          nowIso: nowBootDual.utcIso,
        });
  let latestBrokerStatement: BrokerStatementSnapshot | null = durableStore.latestBrokerStatement ?? null;
  const reconciliationReports: AuflcgeReconciliationReport[] = [
    ...(durableStore.reconciliationReports ?? []),
  ];
  let brokerCredentialVault: VaultedBrokerCredentialRecord[] = [
    ...(durableStore.brokerCredentialVault ?? []),
  ];
  const customBrokerConnectors: BrokerConnectorCapabilitySpec[] = [
    ...(durableStore.customBrokerConnectors ?? []),
  ];
  const operatorVerifications: Record<string, StoredOperatorVerificationRecord> = {
    ...(durableStore.operatorVerifications ?? {}),
  };
  const operatorVerificationManager = new OperatorVerificationManager();
  const aaciState: DurableAaciState = durableStore.aaciState
    ? {
        schemaVersion: '1.0.0',
        contextSnapshots: [...(durableStore.aaciState.contextSnapshots ?? [])].slice(0, 12),
        situations: [...(durableStore.aaciState.situations ?? [])].slice(0, 40),
        predictiveAlerts: [...(durableStore.aaciState.predictiveAlerts ?? [])].slice(0, 80),
        recommendations: [...(durableStore.aaciState.recommendations ?? [])].slice(0, 60),
        agentTasks: [...(durableStore.aaciState.agentTasks ?? [])].slice(0, 100),
        commands: [...(durableStore.aaciState.commands ?? [])].slice(0, 100),
        approvals: [...(durableStore.aaciState.approvals ?? [])].slice(0, 100),
        feedbackRecords: [...(durableStore.aaciState.feedbackRecords ?? [])].slice(0, 120),
        preferencesByUser: { ...(durableStore.aaciState.preferencesByUser ?? {}) },
      }
    : {
        schemaVersion: '1.0.0',
        contextSnapshots: [],
        situations: [],
        predictiveAlerts: [],
        recommendations: [],
        agentTasks: [],
        commands: [],
        approvals: [],
        feedbackRecords: [],
        preferencesByUser: {},
      };

  let selfInterrogationState: DurableSelfInterrogationState = durableStore.selfInterrogationState
    ? {
        ...createInitialSelfInterrogationState(),
        ...durableStore.selfInterrogationState,
        cycles: [...(durableStore.selfInterrogationState.cycles ?? [])].slice(0, 24),
        escalations: [...(durableStore.selfInterrogationState.escalations ?? [])].slice(0, 50),
      }
    : createInitialSelfInterrogationState();

  let globalIntelligenceState: DurableGlobalIntelligenceState = durableStore.globalIntelligenceState
    ? {
        ...createInitialGlobalIntelligenceState(),
        ...durableStore.globalIntelligenceState,
        centralBanks:
          durableStore.globalIntelligenceState.centralBanks?.length > 0
            ? [...durableStore.globalIntelligenceState.centralBanks]
            : createInitialGlobalIntelligenceState().centralBanks,
        macroEvents: [...(durableStore.globalIntelligenceState.macroEvents ?? [])].slice(0, 120),
        geopoliticalEvents: [...(durableStore.globalIntelligenceState.geopoliticalEvents ?? [])].slice(0, 120),
        exnessObservations: [...(durableStore.globalIntelligenceState.exnessObservations ?? [])].slice(0, 100),
        pipelineRuns: [...(durableStore.globalIntelligenceState.pipelineRuns ?? [])].slice(0, 80),
        processedDedupKeys: [...(durableStore.globalIntelligenceState.processedDedupKeys ?? [])].slice(-2000),
      }
    : createInitialGlobalIntelligenceState();

  const dualLaneState: DurableDualLaneState = durableStore.dualLaneState
    ? {
        microConfig: { ...DEFAULT_MICRO_PROFIT_CONFIG, ...(durableStore.dualLaneState.microConfig ?? {}) },
        microPositions: [...(durableStore.dualLaneState.microPositions ?? [])],
        longTermStates: [...(durableStore.dualLaneState.longTermStates ?? [])],
        longTermConfigsByPositionId: { ...(durableStore.dualLaneState.longTermConfigsByPositionId ?? {}) },
        cooldownsByKey: { ...(durableStore.dualLaneState.cooldownsByKey ?? {}) },
        lastEvaluationReport: durableStore.dualLaneState.lastEvaluationReport,
      }
    : {
        microConfig: { ...DEFAULT_MICRO_PROFIT_CONFIG },
        microPositions: [],
        longTermStates: [],
        longTermConfigsByPositionId: {},
        cooldownsByKey: {},
      };

  const forensicAuditReports: Forensic15ScenarioSuiteReport[] = [
    ...(durableStore.forensicAuditReports ?? []),
  ];
  const geminiResearchBriefs: GeminiResearchEnvelope<unknown>[] = [
    ...(durableStore.geminiResearchBriefs ?? []),
  ];
  const researchArmRecords: ResearchExperimentArmRecord[] = [
    ...(durableStore.researchArmRecords ?? []),
  ];
  let researchTrialsCount = durableStore.researchTrialsCount ?? 0;
  const qrlExperiments: QrlExperimentRecord[] = [...(durableStore.qrlExperiments ?? [])];
  const qrlTenStageRecords: TenStageLifecycleRecord[] = [
    ...(durableStore.qrlTenStageRecords ?? []),
  ];
  const qrlMaReports: QrlMaResearchReport[] = [...(durableStore.qrlMaReports ?? [])];
  const qrlHedgingSuites: QrlHedgingSuiteReport[] = [...(durableStore.qrlHedgingSuites ?? [])];
  const qrlNyBreakoutReports: QrlNyBreakoutReport[] = [
    ...(durableStore.qrlNyBreakoutReports ?? []),
  ];
  const qrlHistoricalForecasts: QrlMultiYearForecastReport[] = [
    ...(durableStore.qrlHistoricalForecasts ?? []),
  ];
  const persistedMsc = durableStore.masterScreenConfig as Partial<MasterScreenObjectiveConfig> | undefined;
  const isLegacyUnmigratedDefault =
    persistedMsc &&
    persistedMsc.minTargetUsdPerMinute === undefined &&
    persistedMsc.minAnnualTargetUsd === 5 &&
    persistedMsc.stretchAnnualTargetUsd === 10;
  const masterScreenConfig: MasterScreenObjectiveConfig = isLegacyUnmigratedDefault
    ? {
        ...DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
        trailMode: persistedMsc.trailMode ?? DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.trailMode,
        confirmationBufferSeconds:
          persistedMsc.confirmationBufferSeconds ??
          DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.confirmationBufferSeconds,
        researchComparisonMode:
          persistedMsc.researchComparisonMode ??
          DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG.researchComparisonMode,
      }
    : {
        ...DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG,
        ...(persistedMsc ?? {}),
      };

  function evaluateAndPersistDualLanes(markOverridesBySymbol?: Record<string, number>) {
    const entries = [
      ...dualLaneState.microPositions.map((mp) => {
        const assetMatch = marketInfraState.assets.find((a) => a.symbol === mp.symbol);
        const mark = markOverridesBySymbol?.[mp.symbol] ?? assetMatch?.price ?? mp.markPrice;
        const delta = mp.side === 'LONG' ? mark - mp.entryPrice : mp.entryPrice - mark;
        const updatedGross = Number((delta * mp.qty).toFixed(4));
        return {
          snapshot: {
            ...mp,
            markPrice: mark,
            grossPnl: updatedGross,
          },
          microConfig: dualLaneState.microConfig,
        };
      }),
      ...dualLaneState.longTermStates.map((lt) => {
        const assetMatch = marketInfraState.assets.find((a) => a.symbol === lt.symbol);
        const mark = markOverridesBySymbol?.[lt.symbol] ?? assetMatch?.price ?? lt.extremeFavorablePrice;
        const cfg = dualLaneState.longTermConfigsByPositionId[lt.positionId] ?? {
          initialStopPrice: lt.activeStopPrice,
          trailDistancePrice: Math.max(0.005, lt.entryPrice * 0.025),
          lockBreakevenAtGainPrice: Math.max(0.006, lt.entryPrice * 0.03),
        };
        const delta = lt.side === 'LONG' ? mark - lt.entryPrice : lt.entryPrice - mark;
        return {
          snapshot: {
            positionId: lt.positionId,
            symbol: lt.symbol,
            strategyId: 'long_term_hold' as const,
            side: lt.side,
            qty: lt.qty,
            entryPrice: lt.entryPrice,
            markPrice: mark,
            grossPnl: Number((delta * lt.qty).toFixed(4)),
            estimatedRoundTripCostQuote: lt.estimatedRoundTripCostQuote,
            openDurationMs: Date.now() - (lt.openedAtMs ?? Date.now() - 86_400_000),
          },
          longTermConfig: cfg,
          longTermState: lt,
        };
      }),
    ];

    const report = evaluateDualLaneCoordinator({
      entries,
      accountEquityQuote: paperTradingState.initialCapitalUsd,
      leverage: systemState.maxAllowedLeverage,
      maxMarginUtilizationPct: 80,
      dailyLossLimitQuote: systemState.dailyLossLimit,
      dailyRealizedPnlQuote: systemState.currentDailyPnL,
    });

    // Persist monotonic System B trailing stop & extreme favorable price ratchets across restarts
    dualLaneState.longTermStates = report.longTermUpdates.map((u) => u.nextState);
    dualLaneState.lastEvaluationReport = report;
    persistServerState();
    return report;
  }

  function runAndPersistForensicAudit(): Forensic15ScenarioSuiteReport {
    const report = runForensic15ScenarioSuite();
    forensicAuditReports.unshift(report);
    if (forensicAuditReports.length > 20) forensicAuditReports.length = 20;
    persistServerState();
    return report;
  }

  brokerConfigManager.registerVaultCredentialLookup((providerId) => {
    const lookupIds = providerId === 'METAAPI_MT5' ? ['METAAPI_MT5', 'EXNESS'] : [providerId];
    for (const cid of lookupIds) {
      try {
        const unsealed = unsealBrokerCredentialsFromVault({
          records: brokerCredentialVault,
          connectorId: cid,
          environment: 'SANDBOX_PAPER',
        });
        if (unsealed.found && unsealed.maskedHint) {
          return {
            connectorId: unsealed.connectorId,
            environment: 'SANDBOX_PAPER',
            fields: unsealed.fields,
            maskedHint: unsealed.maskedHint,
          };
        }
      } catch {
        // Ignore decryption failure during fallback lookup
      }
    }
    return null;
  });

  const autopilotState: AutopilotStatusSummary = durableStore.autopilotState
    ? {
        ...durableStore.autopilotState,
        interventionPolicy: 'CASH_TRANSACTIONS_ONLY',
      }
    : {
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
        lastActionSummary: 'Full automation loop armed (cash transactions only human policy)',
      };
  const mccMetrics = {
    eventToProjectionSamplesMs: [] as number[],
    wsBroadcastSamplesMs: [] as number[],
    droppedEventsCount: 0,
    delayedEventsCount: 0,
    errorEventsCount: 0,
    lastConsumerLagMs: 0,
    lastReplayThroughputEventsPerSec: 0,
    duplicateSuppressionTested: false,
  };

  const wsClients = new Set<WebSocket>();
  const wsClientAuth = new WeakMap<WebSocket, AuthenticatedPrincipal>();
  const wsTickets = new Map<string, WsTicketRecord>();
  const apiLatencySamplesMs: number[] = [1.1, 1.4, 1.6, 1.8, 2.1];
  const metrics = {
    http5xxCount: 0,
    lastTokenRefillMs: Date.now(),
    tokenRefillPerSec: 200,
    externalSyncInFlight: false,
    outboxDispatchedCount: 0,
    outboxDeadLetterCount: 0,
  };

  function persistServerState() {
    durableStore.systemState = {
      killSwitchActive: systemState.killSwitchActive,
      circuitBreakerActive: systemState.circuitBreakerActive,
      circuitBreakerTriggeredAt: systemState.circuitBreakerTriggeredAt,
      activeTradingMode: systemState.activeTradingMode,
      ordersCount: systemState.ordersCount,
    };
    durableStore.paperTradingState = {
      initialCapitalUsd: paperTradingState.initialCapitalUsd,
      dailyBaselineEquityUsd: paperTradingState.dailyBaselineEquityUsd,
      dailyBaselineDateUtc: paperTradingState.dailyBaselineDateUtc,
      dailyBaselineDateEat: paperTradingState.dailyBaselineDateEat,
      limits: paperTradingState.limits,
      lots: paperTradingState.lots,
      workingOrders: paperTradingState.workingOrders,
      fills: paperTradingState.fills,
    };
    durableStore.brokerIntegrationState = {
      adapters: brokerIntegrationState.adapters,
      reconciliations: brokerIntegrationState.reconciliations,
      dispatches: brokerIntegrationState.dispatches,
    };
    durableStore.idempotencyEntries = Array.from(idempotencyCache.entries());
    durableStore.auditLedger = auditLedger;
    durableStore.strategyExperiments = strategyResearchState.experiments;
    durableStore.intelligenceProvenanceLedger = intelligenceProvenanceLedger;
    durableStore.arateSnapshotsBySymbol = arateSnapshotsBySymbol;
    durableStore.previousArbitrationBySymbol = previousArbitrationBySymbol;
    durableStore.strategyCooldownUntilMs = strategyCooldownUntilMs;
    durableStore.riskAuthorizationHistory = riskAuthorizationHistory.slice(0, MAX_AUTH_HISTORY);
    durableStore.riskRejectionHistory = riskRejectionHistory.slice(0, MAX_AUTH_HISTORY);
    durableStore.issuedAuthorizations = Array.from(issuedAuthorizationsMap.values()).filter(
      (t) => !t.consumed && t.expiresAtMs > Date.now()
    );
    durableStore.eventBusLog = eventBusLog.slice(0, MAX_EVENT_LOG);
    durableStore.outboxEvents = outboxEvents.slice(0, MAX_EVENT_LOG);
    durableStore.eventSequenceCounter = eventSequenceCounter;
    durableStore.marketInfraConfig = {
      collarBps: marketInfraState.collarBps,
      maxStaleMs: marketInfraState.maxStaleMs,
      totalTicksNormalized: marketInfraState.totalTicksNormalized,
      totalTicksQuarantined: marketInfraState.totalTicksQuarantined,
      qualityEvents: marketInfraState.qualityEvents,
      feeds: marketInfraState.feeds,
    };
    durableStore.quantIntelConfig = {
      weights: quantIntelState.weights,
      models: quantIntelState.models,
      featureDrift: quantIntelState.featureDrift,
    };
    durableStore.chaosDrills = productionValidationState.chaosDrills;
    durableStore.decisionsHistory = decisionsHistory.slice(0, MAX_DECISIONS_HISTORY);
    durableStore.executionEvents = executionEvents.slice(0, MAX_EXECUTION_EVENTS);
    durableStore.customInstruments = customInstruments;
    durableStore.assetClassCapsUsd = { ...assetClassCapsUsd };
    durableStore.validationReports = validationReports.slice(0, 60);
    durableStore.shadowPromotionProposals = shadowPromotionProposals.slice(0, 80);
    durableStore.killSwitchFsm = killSwitchFsm;
    durableStore.usedRiskNonces = executionVerifier.exportUsedNonces().slice(-2000);
    const recentOrderFsmEntries = Array.from(orderFsmMap.entries()).slice(-200);
    durableStore.orderFsmRecords = Object.fromEntries(recentOrderFsmEntries);
    durableStore.cieeDossiers = cieeDossiers.slice(0, 60);
    durableStore.smsReports = smsReports.slice(0, 80);
    durableStore.masGovernanceState = masGovernanceState;
    durableStore.phase3State = phase3State;
    durableStore.eventCheckpoints = eventCheckpoints.slice(0, 100);
    durableStore.processedEventIds = processedEventIds.slice(-MAX_PROCESSED_EVENT_IDS);
    durableStore.mccCommands = mccCommands.slice(0, 100);
    durableStore.configuredMacroEvents = configuredMacroEvents;
    durableStore.cashTransactions = cashTransactions.slice(0, 200);
    durableStore.autopilotState = autopilotState;
    durableStore.brokerCredentialVault = brokerCredentialVault;
    durableStore.customBrokerConnectors = customBrokerConnectors;
    durableStore.operatorVerifications = operatorVerifications;
    durableStore.aaciState = {
      schemaVersion: '1.0.0',
      contextSnapshots: aaciState.contextSnapshots.slice(0, 12),
      situations: aaciState.situations.slice(0, 40),
      predictiveAlerts: aaciState.predictiveAlerts.slice(0, 80),
      recommendations: aaciState.recommendations.slice(0, 60),
      agentTasks: aaciState.agentTasks.slice(0, 100),
      commands: aaciState.commands.slice(0, 100),
      approvals: aaciState.approvals.slice(0, 100),
      feedbackRecords: aaciState.feedbackRecords.slice(0, 120),
      preferencesByUser: aaciState.preferencesByUser,
    };
    durableStore.dualLaneState = dualLaneState;
    durableStore.forensicAuditReports = forensicAuditReports.slice(0, 20);
    durableStore.geminiResearchBriefs = geminiResearchBriefs.slice(0, 40);
    durableStore.researchArmRecords = researchArmRecords.slice(0, 60);
    durableStore.researchTrialsCount = researchTrialsCount;
    durableStore.qrlExperiments = qrlExperiments.slice(0, 60);
    durableStore.qrlTenStageRecords = qrlTenStageRecords.slice(0, 80);
    durableStore.qrlMaReports = qrlMaReports.slice(0, 20);
    durableStore.qrlHedgingSuites = qrlHedgingSuites.slice(0, 20);
    durableStore.qrlNyBreakoutReports = qrlNyBreakoutReports.slice(0, 20);
    durableStore.qrlHistoricalForecasts = qrlHistoricalForecasts.slice(0, 20);
    durableStore.masterScreenConfig = { ...masterScreenConfig };
    durableStore.cloudAutonomyState = { ...cloudAutonomyState };
    durableStore.auflcgeEntries = auflcgeEntries;
    durableStore.latestBrokerStatement = latestBrokerStatement;
    durableStore.reconciliationReports = reconciliationReports.slice(0, 30);
    durableStore.l1CopilotProposals = l1CopilotProposals.slice(0, 60);
    durableStore.cognitiveState = {
      conceptOutcomes: cognitiveState.conceptOutcomes.slice(-400),
      conceptPosteriors: cognitiveState.conceptPosteriors,
      candidateModels: cognitiveState.candidateModels.slice(0, 50),
      learningCycles: cognitiveState.learningCycles.slice(0, 40),
      latestKnowledgeGraph: cognitiveState.latestKnowledgeGraph,
    };
    durableStore.selfInterrogationState = {
      ...selfInterrogationState,
      cycles: selfInterrogationState.cycles.slice(0, 24),
      escalations: selfInterrogationState.escalations.slice(0, 50),
    };
    durableStore.globalIntelligenceState = {
      ...globalIntelligenceState,
      macroEvents: globalIntelligenceState.macroEvents.slice(0, 120),
      geopoliticalEvents: globalIntelligenceState.geopoliticalEvents.slice(0, 120),
      exnessObservations: globalIntelligenceState.exnessObservations.slice(0, 100),
      pipelineRuns: globalIntelligenceState.pipelineRuns.slice(0, 80),
      processedDedupKeys: globalIntelligenceState.processedDedupKeys.slice(-2000),
    };
    saveDurableAtlasState(durableStore, options.stateFilePath);
  }

  function appendServerAudit(input: {
    actor: string;
    action: string;
    details: string;
    plane: PlaneId;
  }): ChainedAuditRecord {
    const prevHash = auditLedger[0]?.hash ?? GENESIS_AUDIT_HASH;
    const now = new Date();
    const record = createChainedAuditRecord(
      {
        id: `AUD-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`,
        timestamp: now.toLocaleTimeString(),
        occurredAtIso: now.toISOString(),
        actor: brokerConfigManager.redactSecretsFromText(input.actor),
        action: input.action,
        details: brokerConfigManager.redactSecretsFromText(input.details),
        plane: input.plane,
      },
      prevHash
    );
    auditLedger.unshift(record);
    if (auditLedger.length > MAX_AUDIT_LEDGER) {
      auditLedger.length = MAX_AUDIT_LEDGER;
    }
    persistServerState();
    return record;
  }

  function getActiveMccOperatingMode(): MccOperatingMode {
    const m = systemState.activeTradingMode;
    if (m === 'ASSISTED') return 'ASSISTED';
    return 'PAPER';
  }

  function signCheckpointDigest(digest: string): string {
    return crypto
      .createHmac('sha256', durableStore.authSigningSecret)
      .update(digest)
      .digest('hex');
  }

  function verifyCheckpointSignature(checkpoint: MccSignedCheckpoint): boolean {
    const expected = signCheckpointDigest(checkpoint.checkpointDigest);
    return expected === checkpoint.signatureHmacSha256;
  }

  function createEventCheckpoint(envelope: AtlasEventEnvelope): MccSignedCheckpoint {
    const prevCpHash = eventCheckpoints[0]?.checkpointDigest ?? GENESIS_AUDIT_HASH;
    const seq = envelope.sequenceNumber ?? envelope.sequence;
    const evHash = envelope.eventHash ?? envelope.payloadDigest ?? GENESIS_AUDIT_HASH;
    const checkpointDigest = crypto
      .createHash('sha256')
      .update(`${seq}|${envelope.eventId}|${evHash}|${prevCpHash}`)
      .digest('hex');
    const cp: MccSignedCheckpoint = {
      checkpointId: `CHK-${seq}-${checkpointDigest.slice(0, 8).toUpperCase()}`,
      sequenceNumber: seq,
      eventId: envelope.eventId,
      eventHash: evHash,
      previousCheckpointHash: prevCpHash,
      checkpointDigest,
      signatureHmacSha256: signCheckpointDigest(checkpointDigest),
      keyId: riskSigner.getKeyId(),
      signedAtUtc: new Date().toISOString(),
      verified: true,
    };
    eventCheckpoints.unshift(cp);
    if (eventCheckpoints.length > 100) eventCheckpoints.length = 100;
    return cp;
  }

  function recordEventAndOutbox(
    eventType: AtlasEventType,
    aggregateType: string,
    aggregateId: string,
    payload: Record<string, unknown>,
    meta?: {
      sourceModule?: AtlasModuleId;
      producerComponent?: string;
      correlationId?: string;
      causationId?: string;
      actorId?: string;
      instrumentId?: string;
      accountId?: string;
      canonicalSymbol?: string;
      operatingMode?: MccOperatingMode;
      severity?: 'INFO' | 'WARNING' | 'CRITICAL';
      outcome?: MccEventOutcome;
      explicitEventId?: string;
      datasetManifestId?: string;
      modelVersion?: string;
    }
  ): { envelope: AtlasEventEnvelope; outbox: OutboxEventRecord; duplicateSuppressed: boolean } {
    const safePayload = brokerConfigManager.redactSensitivePayload(payload);
    const correlationId =
      meta?.correlationId ??
      (typeof safePayload.correlationId === 'string' && safePayload.correlationId
        ? safePayload.correlationId
        : `CORR-${aggregateType}-${aggregateId}`);

    // Idempotent duplicate check when an explicit eventId is provided by an external/replay producer
    if (meta?.explicitEventId && processedEventSet.has(meta.explicitEventId)) {
      mccMetrics.duplicateSuppressionTested = true;
      eventSequenceCounter += 1;
      const latestHash = eventBusLog[0]?.eventHash ?? GENESIS_AUDIT_HASH;
      const dupEnvelope = buildMccEventEnvelope({
        eventId: `${meta.explicitEventId}-DUP-${eventSequenceCounter}`,
        eventType,
        sequenceNumber: eventSequenceCounter,
        producerModule: meta?.sourceModule ?? 'OMS',
        producerComponent: meta?.producerComponent ?? 'IdempotencyGuard',
        aggregateType,
        aggregateId,
        correlationId,
        causationId: meta?.explicitEventId,
        actorId: meta?.actorId,
        instrumentId: meta?.instrumentId,
        accountId: meta?.accountId,
        canonicalSymbol:
          meta?.canonicalSymbol ?? (typeof safePayload.symbol === 'string' ? safePayload.symbol : undefined),
        operatingMode: meta?.operatingMode ?? getActiveMccOperatingMode(),
        severity: 'WARNING',
        outcome: 'DUPLICATE_SUPPRESSED',
        previousEventHash: latestHash,
        signedCheckpointRef: eventCheckpoints[0]?.checkpointId ?? null,
        payload: {
          ...safePayload,
          suppressedDuplicateOf: meta.explicitEventId,
        },
      });
      eventBusLog.unshift(dupEnvelope);
      if (eventBusLog.length > MAX_EVENT_LOG) eventBusLog.length = MAX_EVENT_LOG;
      const syntheticOutbox: OutboxEventRecord = {
        schemaVersion: '1.0',
        outboxId: `OUT-DUP-${eventSequenceCounter}`,
        eventId: dupEnvelope.eventId,
        correlationId,
        idempotencyKey: `${meta.explicitEventId}:DUP`,
        eventType,
        aggregateType,
        aggregateId,
        status: 'PUBLISHED',
        attempts: 1,
        createdAtIso: dupEnvelope.occurredAtIso,
        publishedAtIso: dupEnvelope.occurredAtIso,
        envelope: dupEnvelope,
      };
      return { envelope: dupEnvelope, outbox: syntheticOutbox, duplicateSuppressed: true };
    }

    eventSequenceCounter += 1;
    const eventId =
      meta?.explicitEventId ??
      `EVT-${Date.now().toString(36).toUpperCase()}-${eventSequenceCounter}`;
    const outboxId = `OUT-${Date.now().toString(36).toUpperCase()}-${eventSequenceCounter}`;
    const latestHash = eventBusLog[0]?.eventHash ?? GENESIS_AUDIT_HASH;

    const schemaCheck = validateEventAgainstRegistry(eventType, safePayload);
    const inferredSeverity: 'INFO' | 'WARNING' | 'CRITICAL' =
      meta?.severity ??
      (eventType === 'KILL_SWITCH_TRIGGERED' ||
      eventType === 'KillSwitchTriggered' ||
      eventType === 'MARKET_DATA_QUARANTINED' ||
      eventType === 'VolatilityShockDetected' ||
      eventType === 'OrderStateUnknown'
        ? 'CRITICAL'
        : eventType === 'RISK_REJECTED' ||
          eventType === 'RiskGateRejected' ||
          eventType === 'ORDER_REJECTED' ||
          eventType === 'OrderRejected' ||
          eventType === 'CalibrationDriftAlert' ||
          eventType === 'FinancialDataQualityWarning'
        ? 'WARNING'
        : 'INFO');

    const inferredOutcome: MccEventOutcome =
      meta?.outcome ??
      (eventType === 'RISK_REJECTED' ||
      eventType === 'RiskGateRejected' ||
      eventType === 'ORDER_REJECTED' ||
      eventType === 'OrderRejected' ||
      eventType === 'CandidateRejected'
        ? 'REJECTED'
        : !schemaCheck.valid
        ? 'FAILED'
        : 'DELIVERED');

    if (inferredOutcome === 'FAILED' || inferredOutcome === 'DEAD_LETTERED') {
      mccMetrics.errorEventsCount += 1;
    }

    const latestCheckpointId = eventCheckpoints[0]?.checkpointId ?? null;
    const envelope = buildMccEventEnvelope({
      eventId,
      eventType,
      sequenceNumber: eventSequenceCounter,
      producerModule: meta?.sourceModule ?? 'OMS',
      producerComponent: meta?.producerComponent ?? meta?.sourceModule ?? 'AtlasRuntime',
      aggregateType,
      aggregateId,
      correlationId,
      causationId: meta?.causationId,
      actorId: meta?.actorId,
      instrumentId: meta?.instrumentId,
      accountId: meta?.accountId ?? 'PAPER-CORE-01',
      canonicalSymbol:
        meta?.canonicalSymbol ?? (typeof safePayload.symbol === 'string' ? safePayload.symbol : undefined),
      operatingMode: meta?.operatingMode ?? getActiveMccOperatingMode(),
      severity: inferredSeverity,
      outcome: inferredOutcome,
      previousEventHash: latestHash,
      signedCheckpointRef: latestCheckpointId,
      provenance: {
        modelVersion: meta?.modelVersion ?? 'atlas-mcc-v1.0',
        datasetManifestId: meta?.datasetManifestId ?? 'MANIFEST-RUNTIME-LIVE',
      },
      payload: safePayload,
    });

    if (
      eventCheckpoints.length === 0 ||
      eventSequenceCounter % 10 === 0 ||
      inferredSeverity === 'CRITICAL'
    ) {
      const cp = createEventCheckpoint(envelope);
      envelope.signedCheckpointRef = cp.checkpointId;
    }

    processedEventSet.add(eventId);
    processedEventIds.push(eventId);
    if (processedEventIds.length > MAX_PROCESSED_EVENT_IDS) {
      const dropped = processedEventIds.shift();
      if (dropped) processedEventSet.delete(dropped);
    }

    eventBusLog.unshift(envelope);
    if (eventBusLog.length > MAX_EVENT_LOG) {
      const evicted = eventBusLog.slice(MAX_EVENT_LOG);
      eventBusLog.length = MAX_EVENT_LOG;
      const dualEvict = formatDualTimestamps(Date.now());
      for (const oldEvt of evicted) {
        appendLedgerArchiveRecord(
          {
            kind: 'EVENT',
            recordedAtUtc: dualEvict.utcIso,
            recordedAtEat: dualEvict.eatIso,
            payload: { ...oldEvt },
          },
          options.stateFilePath
        );
      }
    }

    const outbox: OutboxEventRecord = {
      schemaVersion: '1.0',
      outboxId,
      eventId,
      correlationId,
      idempotencyKey: `${eventType}:${aggregateId}:${eventSequenceCounter}`,
      eventType,
      aggregateType,
      aggregateId,
      status: 'PENDING',
      attempts: 0,
      createdAtIso: envelope.occurredAtIso,
      envelope,
    };
    outboxEvents.unshift(outbox);
    if (outboxEvents.length > MAX_EVENT_LOG) outboxEvents.length = MAX_EVENT_LOG;
    return { envelope, outbox, duplicateSuppressed: false };
  }

  function recordTradeDecision(decision: TradeDecisionV1): TradeDecisionV1 {
    decisionsHistory.unshift(decision);
    if (decisionsHistory.length > MAX_DECISIONS_HISTORY) {
      decisionsHistory.length = MAX_DECISIONS_HISTORY;
    }
    recordEventAndOutbox(
      'DECISION_RECORDED',
      'DECISION',
      decision.decisionId,
      {
        decisionId: decision.decisionId,
        correlationId: decision.correlationId,
        symbol: decision.canonicalSymbol,
        direction: decision.direction,
        strategyId: decision.selectedStrategyId,
        expectedNetReturnBps: decision.economics.expectedNetReturnBps,
        regime: decision.detectedRegime,
      },
      {
        sourceModule: 'STRATEGY_ORCHESTRATOR',
        correlationId: decision.correlationId,
        instrumentId: decision.instrumentId,
        canonicalSymbol: decision.canonicalSymbol,
      }
    );
    const dualTs = formatDualTimestamps(Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'DECISION',
        recordedAtUtc: dualTs.utcIso,
        recordedAtEat: dualTs.eatIso,
        payload: { ...decision },
      },
      options.stateFilePath
    );
    return decision;
  }

  function recordOmsExecutionEvent(event: OmsExecutionEventBaseV1): OmsExecutionEventBaseV1 {
    executionEvents.unshift(event);
    if (executionEvents.length > MAX_EXECUTION_EVENTS) {
      executionEvents.length = MAX_EXECUTION_EVENTS;
    }
    return event;
  }

  function getCurrentFxUsdUgxRate(): number {
    const ugxAsset = marketInfraState.assets.find((a) => a.symbol === 'USD/UGX');
    return ugxAsset && ugxAsset.price > 100 ? ugxAsset.price : 3720;
  }

  function syncPaperRiskToSystemState() {
    const dualNow = formatDualTimestamps(Date.now());
    const todayUtc = dualNow.utcIso.slice(0, 10);
    const todayEat = dualNow.eatIso.slice(0, 10);
    const auflcgeTotals = summarizeAuflcgeLedger({
      entries: auflcgeEntries,
      fxUsdUgxRate: getCurrentFxUsdUgxRate(),
    });
    const adjustments = {
      totalFinancingUsd: auflcgeTotals.netFinancingUsd,
      totalCorrectionsUsd: auflcgeTotals.totalCorrectionsUsd,
    };

    let marked = markPositionsAndComputeRisk(
      paperTradingState.lots,
      marketInfraState.assets,
      paperTradingState.limits,
      paperTradingState.initialCapitalUsd,
      paperTradingState.dailyBaselineEquityUsd,
      adjustments
    );

    if (paperTradingState.dailyBaselineDateUtc !== todayUtc) {
      appendLedgerArchiveRecord(
        {
          kind: 'DAILY_EQUITY_SNAPSHOT',
          recordedAtUtc: dualNow.utcIso,
          recordedAtEat: dualNow.eatIso,
          payload: {
            closedDateUtc: paperTradingState.dailyBaselineDateUtc,
            closedDateEat: paperTradingState.dailyBaselineDateEat,
            previousBaselineEquityUsd: paperTradingState.dailyBaselineEquityUsd,
            closingEquityUsd: marked.snapshot.equityUsd,
            closingDailyPnlUsd: marked.snapshot.dailyPnlUsd,
            openLotsCount: paperTradingState.lots.filter((l) => Math.abs(l.quantity) > 1e-10).length,
          },
        },
        options.stateFilePath
      );
      paperTradingState.dailyBaselineDateUtc = todayUtc;
      paperTradingState.dailyBaselineDateEat = todayEat;
      paperTradingState.dailyBaselineEquityUsd = marked.snapshot.equityUsd;
      marked = markPositionsAndComputeRisk(
        paperTradingState.lots,
        marketInfraState.assets,
        paperTradingState.limits,
        paperTradingState.initialCapitalUsd,
        paperTradingState.dailyBaselineEquityUsd,
        adjustments
      );
    }

    const { positions, snapshot } = marked;
    systemState.var99 = Math.round(snapshot.var99Usd);
    systemState.varLimit = paperTradingState.limits.var99LimitUsd;
    systemState.leverage = snapshot.grossLeverage;
    systemState.maxAllowedLeverage = paperTradingState.limits.maxGrossLeverage;
    systemState.dailyLossLimit = paperTradingState.limits.dailyLossLimitUsd;
    systemState.currentDailyPnL = snapshot.dailyPnlUsd;
    return { positions, snapshot };
  }

  function getPaperPortfolioPayload() {
    const { positions, snapshot } = syncPaperRiskToSystemState();
    return {
      positions,
      workingOrders: paperTradingState.workingOrders,
      fills: paperTradingState.fills,
      snapshot,
      limits: paperTradingState.limits,
      killSwitchActive: systemState.killSwitchActive,
    };
  }

  function getBrokerOverviewPayload() {
    if (brokerIntegrationState.reconciliations.length === 0) {
      const { positions } = syncPaperRiskToSystemState();
      const sweep = runBrokerReconciliationSweep(
        positions,
        brokerIntegrationState.adapters,
        [],
        undefined,
        latestBrokerStatement
      );
      brokerIntegrationState.adapters = sweep.reconciledAdapters;
      brokerIntegrationState.reconciliations = sweep.items;
    }

    const adapters = brokerIntegrationState.adapters;
    const reconciliations = brokerIntegrationState.reconciliations;
    const dispatches = brokerIntegrationState.dispatches;

    return {
      adapters,
      reconciliations,
      dispatches,
      summary: {
        connectedCount: adapters.filter((a) => a.enabled && a.sessionStatus === 'CONNECTED').length,
        throttledCount: adapters.filter((a) => a.sessionStatus === 'THROTTLED').length,
        reconcilingCount: adapters.filter((a) => a.sessionStatus === 'RECONCILING').length,
        disconnectedCount: adapters.filter((a) => !a.enabled || a.sessionStatus === 'DISCONNECTED').length,
        uncertainSymbolsCount: adapters.reduce((sum, a) => sum + a.uncertainSymbols.length, 0),
        openDriftCount: reconciliations.filter((r) => r.status === 'OPEN').length,
        guardedLiveArmedCount: adapters.filter(
          (a) => a.routingTier === 'GUARDED_LIVE_GATED' && a.mfaArmed
        ).length,
        totalAcks: adapters.reduce((sum, a) => sum + a.acksCount, 0),
        totalRejects: adapters.reduce((sum, a) => sum + a.rejectsCount, 0),
        totalTimeouts: adapters.reduce((sum, a) => sum + a.timeoutsCount, 0),
      },
    };
  }

  function getBrokerArchitectureOverview() {
    const liveTradingEnabled = process.env.ATLAS_LIVE_TRADING_ENABLED === 'true';
    const isolationSelfTest = verifyVaultEnvironmentIsolationSelfTest();
    const specs = getBrokerCapabilityRegistry(customBrokerConnectors);
    const publicConfigs = brokerConfigManager.getPublicConfigs();
    const configByProvider = new Map(publicConfigs.map((c) => [c.providerId, c]));
    const killSwitchArmed = killSwitchFsm.state === 'ARMED' && !systemState.killSwitchActive;

    const connectors = specs.map((spec) => {
      const sandboxRec = findVaultRecord(
        brokerCredentialVault,
        spec.connectorId,
        'SANDBOX_PAPER',
        false
      );
      const liveRec = findVaultRecord(
        brokerCredentialVault,
        spec.connectorId,
        'LIVE_PRODUCTION',
        false
      );
      const mappedConfig = configByProvider.get(spec.mappedExecutionProviderId as never);
      const sandboxEnvConfigured = Boolean(
        mappedConfig?.configured && mappedConfig?.environmentMode === 'PAPER_SANDBOX'
      );
      const readiness = evaluateBrokerFourGateReadiness({
        spec,
        sandboxVaultSealed: Boolean(sandboxRec),
        sandboxEnvConfigured,
        sandboxKeyVersion: sandboxRec?.keyVersion ?? null,
        liveVaultSealed: Boolean(liveRec),
        environmentIsolationVerified: isolationSelfTest.passed,
        liveTradingEnabled,
        killSwitchArmed,
        ecdsaSigningReady: Boolean(riskSigner.publicKeyPem),
      });

      return {
        spec,
        readiness,
        sandboxVault: sandboxRec ? toPublicVaultMetadata(sandboxRec) : null,
        liveVault: liveRec ? toPublicVaultMetadata(liveRec) : null,
        mappedProviderStatus: mappedConfig ?? null,
      };
    });

    const exnessEntry = connectors.find((c) => c.spec.connectorId === 'EXNESS');
    const exnessVaultRec = findVaultRecord(
      brokerCredentialVault,
      'EXNESS',
      'SANDBOX_PAPER',
      false
    );
    const exnessPortfolio = getPaperPortfolioPayload();
    const exnessReadiness = evaluateExnessMt5Readiness({
      serverName:
        (exnessEntry?.mappedProviderStatus?.endpointHost?.includes('london')
          ? 'Exness-MT5Real'
          : process.env.EXNESS_MT5_SERVER || 'Exness-MT5Trial'),
      configured: Boolean(exnessEntry?.readiness.gates.credentialVault.passed || exnessVaultRec),
      tradeAllowed: false,
      nettingHedgingMode: 'HEDGING',
      leverage: exnessEntry?.spec.riskGuardianPolicy.maxDefaultLeverage ?? 5,
      equityUsd: exnessPortfolio.snapshot.equityUsd,
      marginUsedUsd: exnessPortfolio.snapshot.marginUsedUsd,
      freeMarginUsd: exnessPortfolio.snapshot.freeMarginUsd,
      liveTradingEnabled,
    });

    return {
      architectureVersion: 'ATLAS-BROKER-ARCH-V1',
      liveTradingEnabled,
      liveCredentialsGenerationBlocked: !liveTradingEnabled,
      exnessReadiness,
      acquisitionOrder: specs.map((s) => ({
        order: s.integrationOrder,
        connectorId: s.connectorId,
        role: s.integrationRole,
        displayName: s.displayName,
      })),
      isolationSelfTest,
      connectors,
      vaultEntries: brokerCredentialVault.map(toPublicVaultMetadata),
      summary: {
        totalConnectors: specs.length,
        corePriorityCount: specs.filter((s) => s.integrationOrder <= 4).length,
        extensibleCount: specs.filter((s) => s.integrationOrder > 4).length,
        sandboxSealedCount: connectors.filter(
          (c) => c.readiness.gates.credentialVault.sandboxSealed
        ).length,
        sandboxReadyCount: connectors.filter((c) => c.readiness.overallReadyForSandbox).length,
        liveSealedCount: connectors.filter(
          (c) => c.readiness.gates.credentialVault.liveSealed
        ).length,
        liveLockedCount: connectors.filter((c) => !c.readiness.overallReadyForLive).length,
      },
    };
  }

  function recordPaperFill(params: {
    orderId: string;
    asset: MarketAsset;
    side: 'BUY' | 'SELL';
    type: Order['type'];
    quantity: number;
    executedPrice: number;
    feeBps: number;
    feeUsd: number;
    slippageBps: number;
    venue: string;
    executionMode: Order['executionMode'];
    decisionId?: string;
    authorizationId?: string;
    correlationId?: string;
    strategyId?: string;
    regime?: string;
    stopPrice?: number;
    takeProfitPrice?: number;
    exitReason?: PaperFillRecord['exitReason'];
    realizedR?: number;
    otherFeesUsd?: number;
    brokerExecutionId?: string;
    brokerOrderId?: string;
    provenance?: 'PAPER_SIM' | 'BROKER_CONFIRMED';
    isPartialFill?: boolean;
    leavesQty?: number;
    actorId?: string;
    idempotencyKey?: string;
    occurredAtMs?: number;
  }): PaperFillRecord {
    const existingIdx = paperTradingState.lots.findIndex((l) => l.symbol === params.asset.symbol);
    const existingLot = existingIdx >= 0 ? paperTradingState.lots[existingIdx] : undefined;
    const occurredMs =
      typeof params.occurredAtMs === 'number' && Number.isFinite(params.occurredAtMs)
        ? params.occurredAtMs
        : Date.now();
    const now = new Date(occurredMs);
    const nowIso = now.toISOString();
    const otherFeesUsd =
      typeof params.otherFeesUsd === 'number' && Number.isFinite(params.otherFeesUsd)
        ? Number(params.otherFeesUsd.toFixed(2))
        : 0;
    const totalLotFeeUsd = Number((params.feeUsd + otherFeesUsd).toFixed(2));

    const activeSnapshot = arateSnapshotsBySymbol[params.asset.symbol];
    const effectiveRegime = params.regime ?? activeSnapshot?.regime.current ?? existingLot?.regime;
    const effectiveStrategy = params.strategyId ?? existingLot?.strategyId;

    const { nextLot, realizedPnlDeltaUsd } = applyFillToPositionLot(existingLot, {
      symbol: params.asset.symbol,
      category: params.asset.category,
      side: params.side,
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      feeUsd: totalLotFeeUsd,
      strategyId: effectiveStrategy,
      regime: effectiveRegime,
      stopPrice: params.stopPrice,
      takeProfitPrice: params.takeProfitPrice,
      occurredAtIso: nowIso,
    });

    if (existingIdx >= 0) {
      paperTradingState.lots[existingIdx] = nextLot;
    } else {
      paperTradingState.lots.push(nextLot);
    }

    let computedRealizedR = params.realizedR;
    if (
      computedRealizedR === undefined &&
      existingLot &&
      Math.abs(existingLot.quantity) > 1e-10 &&
      Math.abs(realizedPnlDeltaUsd) > 0 &&
      typeof existingLot.stopPrice === 'number' &&
      Math.abs(existingLot.avgEntryPrice - existingLot.stopPrice) > 1e-9
    ) {
      const unitSign = existingLot.quantity > 0 ? 1 : -1;
      const riskPerUnit = Math.abs(existingLot.avgEntryPrice - existingLot.stopPrice);
      computedRealizedR = Number(
        (((params.executedPrice - existingLot.avgEntryPrice) * unitSign) / riskPerUnit).toFixed(3)
      );
    }

    const notionalUsd = Number((params.quantity * params.executedPrice).toFixed(2));
    const fillRecord: PaperFillRecord = {
      fillId: `FILL-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 89 + 10)}`,
      orderId: params.orderId,
      symbol: params.asset.symbol,
      side: params.side,
      type: params.type,
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      notionalUsd,
      feeBps: params.feeBps,
      feeUsd: params.feeUsd,
      slippageBps: params.slippageBps,
      realizedPnlDeltaUsd,
      venue: params.venue,
      executionMode: params.executionMode,
      timestamp: now.toLocaleTimeString(),
      occurredAtIso: nowIso,
      decisionId: params.decisionId,
      authorizationId: params.authorizationId,
      correlationId: params.correlationId,
      strategyId: effectiveStrategy,
      regime: effectiveRegime,
      stopPrice: params.stopPrice ?? existingLot?.stopPrice,
      takeProfitPrice: params.takeProfitPrice ?? existingLot?.takeProfitPrice,
      exitReason: params.exitReason,
      realizedR: computedRealizedR,
    };

    paperTradingState.fills = [fillRecord, ...paperTradingState.fills.slice(0, 49)];

    const fxRate = getCurrentFxUsdUgxRate();
    const slippageMemoUsd = Number(((notionalUsd * (params.slippageBps ?? 0)) / 10_000).toFixed(2));
    const auflcgeResult = appendAuflcgeEntry(auflcgeEntries, {
      idempotencyKey: params.idempotencyKey ?? `AUF-FILL-${fillRecord.fillId}`,
      correlationId: params.correlationId ?? `CORR-${params.orderId}`,
      accountId: 'PAPER-CORE-01',
      entryType:
        params.provenance === 'BROKER_CONFIRMED'
          ? 'BROKER_CONFIRMED_FILL'
          : 'PAPER_EXECUTION_FILL',
      provenance: params.provenance ?? 'PAPER_SIM',
      symbol: params.asset.symbol,
      venue: params.venue,
      orderId: params.orderId,
      fillId: fillRecord.fillId,
      brokerExecutionId: params.brokerExecutionId,
      brokerOrderId: params.brokerOrderId,
      side: params.side,
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      notionalUsd,
      isPartialFill: params.isPartialFill,
      leavesQty: params.leavesQty,
      grossRealizedPnlUsd: realizedPnlDeltaUsd,
      commissionUsd: params.feeUsd,
      otherFeesUsd,
      slippageMemoUsd,
      fxUsdUgxRate: fxRate,
      description: `${params.provenance === 'BROKER_CONFIRMED' ? 'Broker-confirmed' : 'Paper'} ${params.isPartialFill ? 'partial ' : ''}fill ${params.side} ${params.quantity} ${params.asset.symbol} @ ${params.executedPrice}`,
      actorId: params.actorId ?? (params.provenance === 'BROKER_CONFIRMED' ? params.venue : 'PAPER_OMS'),
      occurredAtMs: occurredMs,
    });
    auflcgeEntries = auflcgeResult.entries;

    recordEventAndOutbox(
      'FILL_RECORDED',
      'FILL',
      fillRecord.fillId,
      {
        orderId: params.orderId,
        symbol: params.asset.symbol,
        side: params.side,
        quantity: params.quantity,
        executedPrice: params.executedPrice,
        realizedPnlDeltaUsd,
        feeUsd: params.feeUsd,
        otherFeesUsd,
        brokerExecutionId: params.brokerExecutionId,
        isPartialFill: params.isPartialFill,
        auflcgeEntryId: auflcgeResult.entry.entryId,
        strategyId: effectiveStrategy,
        regime: effectiveRegime,
        exitReason: params.exitReason,
        authorizationId: params.authorizationId,
        decisionId: params.decisionId,
      },
      {
        sourceModule: 'OMS',
        correlationId: params.correlationId,
        canonicalSymbol: params.asset.symbol,
      }
    );
    const dualFill = formatDualTimestamps(occurredMs);
    appendLedgerArchiveRecord(
      {
        kind: 'FILL',
        recordedAtUtc: dualFill.utcIso,
        recordedAtEat: dualFill.eatIso,
        payload: { ...fillRecord, otherFeesUsd, brokerExecutionId: params.brokerExecutionId },
      },
      options.stateFilePath
    );
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dualFill.utcIso,
        recordedAtEat: dualFill.eatIso,
        payload: { ...auflcgeResult.entry },
      },
      options.stateFilePath
    );
    return fillRecord;
  }

  function broadcastMarketMessage(
    payload: Record<string, unknown>,
    scope: 'PUBLIC' | 'AUTHENTICATED_PRIVATE' = 'PUBLIC'
  ) {
    if (wsClients.size === 0) return;
    const serialized = JSON.stringify(payload);
    for (const client of wsClients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (scope === 'AUTHENTICATED_PRIVATE' && !wsClientAuth.has(client)) continue;
      client.send(serialized);
    }
  }

  function issueWsTicket(principal: AuthenticatedPrincipal): WsTicketRecord {
    const nowMs = Date.now();
    for (const [k, rec] of wsTickets.entries()) {
      if (rec.expiresAtMs <= nowMs) wsTickets.delete(k);
    }
    const ticket = `wst_${crypto.randomBytes(24).toString('hex')}`;
    const record: WsTicketRecord = {
      ticket,
      principal,
      expiresAtMs: nowMs + 30_000,
    };
    wsTickets.set(ticket, record);
    return record;
  }

  function consumeWsTicket(ticket: string): AuthenticatedPrincipal | null {
    const rec = wsTickets.get(ticket);
    if (!rec) return null;
    wsTickets.delete(ticket);
    if (rec.expiresAtMs <= Date.now()) return null;
    return rec.principal;
  }

  const authAccessors: AuthStateAccessors = {
    getSigningSecret: () => durableStore.authSigningSecret,
    getUsers: () => durableStore.authUsers,
    setUser: (u: StoredAuthUser) => {
      durableStore.authUsers[u.email] = u;
    },
    getRevokedJtis: () => durableStore.revokedJtis,
    revokeJti: (jti: string, exp: number) => {
      durableStore.revokedJtis.push({ jti, exp });
    },
    persist: () => persistServerState(),
  };

  const { requireAuth, requirePermission } = createAuthMiddleware(authAccessors);
  const usf = createUnifiedSecurityFirewall({
    authAccessors,
    auditSink: (entry) => appendServerAudit(entry),
    storageBaseDir: runtimeDataDir,
    onRevokeActorSessions: (actorEmail) => {
      for (const sock of Array.from(wsClients)) {
        const p = wsClientAuth.get(sock);
        if (p && p.email.toLowerCase() === actorEmail.toLowerCase()) {
          try {
            sock.close(4001, 'SESSION_QUARANTINED');
          } catch {
            // Ignore socket close error
          }
          wsClients.delete(sock);
          wsClientAuth.delete(sock);
        }
      }
    },
  });
  syncPaperRiskToSystemState();

  function authorizeRiskPipeline(
    input: Omit<RiskAuthorizationPipelineInput, 'signer' | 'nonce' | 'killSwitchActive'> & {
      killSwitchActive?: boolean;
    }
  ) {
    let resolvedMcdeEnvelope = input.mcdeEnvelope;
    if (resolvedMcdeEnvelope === undefined) {
      const tf = input.timeframe ?? '15M';
      const cachedCandles =
        marketInfraState.candlesCache.get(`${input.symbol}::${tf}`) ??
        marketInfraState.candlesCache.get(`${input.symbol}::15M`) ??
        marketInfraState.candlesCache.get(`${input.symbol}::1H`);
      if (cachedCandles && cachedCandles.length >= 3) {
        const mcdeReport = runAnalyticalMcdePipeline(cachedCandles, {
          symbol: input.symbol,
          timeframe: tf,
        });
        mcdeSnapshotsBySymbol[input.symbol] = mcdeReport.baseSnapshot;
        resolvedMcdeEnvelope = mcdeReport.riskGuardianEnvelope;
      } else if (mcdeSnapshotsBySymbol[input.symbol]) {
        resolvedMcdeEnvelope = mcdeSnapshotsBySymbol[input.symbol].riskGuardianEnvelope;
      }
    }

    const combinedEventWindows: FundamentalEventRiskWindowV1[] =
      input.activeEventWindows !== undefined
        ? [...input.activeEventWindows]
        : [
            ...fundamentalStore.getEventWindows(),
            ...configuredMacroEvents.map((ev) => buildEventRiskWindowFromMacroEvent(ev)),
          ];

    const livePaperState = syncPaperRiskToSystemState();

    return evaluateRiskAuthorizationPipeline({
      ...input,
      openPositions: input.openPositions ?? livePaperState.positions,
      maxFactorClusterPct: input.maxFactorClusterPct ?? 55,
      maxDrawdownPct: input.maxDrawdownPct ?? 4.5,
      mcdeEnvelope: resolvedMcdeEnvelope,
      activeEventWindows: combinedEventWindows,
      liveTradingEnabled:
        input.liveTradingEnabled ?? process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      killSwitchActive:
        input.killSwitchActive ??
        (killSwitchFsm.state !== 'ARMED' || systemState.killSwitchActive),
      nonce:
        input.targetEnvironment === 'LIVE_PRODUCTION'
          ? liveRiskSigner.issueNonce()
          : riskSigner.issueNonce(),
      signer: (fields) =>
        input.targetEnvironment === 'LIVE_PRODUCTION'
          ? liveRiskSigner.sign(fields)
          : riskSigner.sign(fields),
    });
  }

  function verifyAndConsumeRiskToken(params: {
    token: ShortLivedAuthorizationToken;
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    actorId?: string;
    price?: number;
    maxPriceDriftPct?: number;
    killSwitchActive?: boolean;
    nowMs?: number;
    requireAsymmetricSig?: boolean;
    expectedScope?: SigningScope;
  }) {
    return verifyAndConsumeAuthorizationToken({
      ...params,
      killSwitchActive:
        params.killSwitchActive ??
        (killSwitchFsm.state !== 'ARMED' || systemState.killSwitchActive),
      requireAsymmetricSig: params.requireAsymmetricSig ?? true,
      verifier: (fields, sig) =>
        executionVerifier.verifySignature(fields, sig, {
          keyId: params.token.keyId,
          expectedScope: params.expectedScope ?? 'PAPER_RESEARCH',
        }),
      isNonceUsed: (nonce) => executionVerifier.isNonceUsed(nonce),
      onConsumeNonce: (nonce) => {
        executionVerifier.consumeNonce(nonce);
      },
    });
  }

  function rotateRiskKey(scope: SigningScope) {
    const signer = scope === 'LIVE_PRODUCTION' ? liveRiskSigner : riskSigner;
    const rotated = signer.rotateKey();
    executionVerifier.registerPublicKey({
      keyId: rotated.keyId,
      publicKeyPem: rotated.publicKeyPem,
      scope,
      retirePriorActiveInScope: true,
    });
    return rotated;
  }

  function triggerKillSwitchSafely(params: {
    actor: string;
    reason: string;
    nowIso?: string;
  }) {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const preservedWorkingOrderIds = paperTradingState.workingOrders.map((o) => o.id);
    const revokedAuthorizationIds: string[] = [];

    for (const token of issuedAuthorizationsMap.values()) {
      if (token.grantState === 'GRANTED' && revokeAuthorizationToken(token, params.reason, nowIso)) {
        revokedAuthorizationIds.push(token.authorizationId);
      }
    }

    killSwitchFsm = triggerKillSwitchFsm(killSwitchFsm, {
      actor: params.actor,
      reason: params.reason,
      nowIso,
      existingWorkingOrderIds: preservedWorkingOrderIds,
      activeUnconsumedAuthIds: revokedAuthorizationIds,
    });

    systemState.killSwitchActive = true;
    systemState.circuitBreakerActive = true;
    systemState.circuitBreakerTriggeredAt = killSwitchFsm.triggeredAtIso ?? nowIso;

    recordEventAndOutbox('KILL_SWITCH_TRIGGERED', 'RISK_CONTROL', 'GLOBAL', {
      actor: params.actor,
      reason: params.reason,
      preservedWorkingOrderCount: preservedWorkingOrderIds.length,
      revokedAuthorizationsCount: revokedAuthorizationIds.length,
      killSwitchState: killSwitchFsm.state,
    });

    persistServerState();
    return {
      killSwitchFsm,
      preservedWorkingOrderIds,
      revokedAuthorizationIds,
    };
  }

  function beginKillSwitchRecoverySafely(params: {
    actor: string;
    reason: string;
    nowIso?: string;
  }) {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const brokers = getBrokerOverviewPayload();
    const reconciliationVerified =
      brokers.summary.openDriftCount === 0 && brokers.summary.uncertainSymbolsCount === 0;
    const transition = beginKillSwitchRecoveryFsm(killSwitchFsm, {
      actor: params.actor,
      reason: params.reason,
      reconciliationVerified,
      nowIso,
    });
    if (transition.ok) {
      killSwitchFsm = transition.snapshot;
      persistServerState();
    }
    return {
      ...transition,
      reconciliationSummary: {
        openDriftCount: brokers.summary.openDriftCount,
        uncertainSymbolsCount: brokers.summary.uncertainSymbolsCount,
        reconciliationVerified,
      },
    };
  }

  function completeKillSwitchRecoverySafely(params: {
    actor: string;
    reason: string;
    mfaVerified: boolean;
    nowIso?: string;
  }) {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const brokers = getBrokerOverviewPayload();
    const reconciliationVerified =
      brokers.summary.openDriftCount === 0 && brokers.summary.uncertainSymbolsCount === 0;
    const transition = completeKillSwitchRecoveryFsm(killSwitchFsm, {
      actor: params.actor,
      reason: params.reason,
      mfaVerified: params.mfaVerified,
      reconciliationVerified,
      openDriftCount: brokers.summary.openDriftCount,
      uncertainSymbolsCount: brokers.summary.uncertainSymbolsCount,
      nowIso,
    });
    if (transition.ok) {
      killSwitchFsm = transition.snapshot;
      systemState.killSwitchActive = false;
      systemState.circuitBreakerActive = false;
      systemState.circuitBreakerTriggeredAt = null;
      recordEventAndOutbox('KILL_SWITCH_RESET', 'RISK_CONTROL', 'GLOBAL', {
        actor: params.actor,
        reason: params.reason,
        killSwitchState: killSwitchFsm.state,
      });
      persistServerState();
    }
    return transition;
  }

  function initOrderFsm(params: {
    orderId: string;
    symbol: string;
    orderedQty: number;
    nowIso?: string;
  }): ExecutionOrderFsmRecord {
    const record = createOrderFsmRecord({
      orderId: params.orderId,
      symbol: params.symbol,
      orderedQty: params.orderedQty,
      nowIso: params.nowIso ?? new Date().toISOString(),
    });
    orderFsmMap.set(params.orderId, record);
    return record;
  }

  function advanceOrderFsm(
    orderId: string,
    nextState: ExecutionOrderState12,
    params: {
      reason: string;
      nowIso?: string;
      filledQty?: number;
      reconciledByVenueQuery?: boolean;
    }
  ) {
    const current = orderFsmMap.get(orderId);
    if (!current) {
      return {
        ok: false,
        record: undefined,
        errorCode: 'ORDER_FSM_NOT_FOUND' as const,
        error: `Order ${orderId} not registered in 12-state Order FSM.`,
      };
    }
    const res = transitionOrderState(current, nextState, {
      reason: params.reason,
      nowIso: params.nowIso ?? new Date().toISOString(),
      filledQty: params.filledQty,
      reconciledByVenueQuery: params.reconciledByVenueQuery,
    });
    if (res.ok) {
      orderFsmMap.set(orderId, res.record);
    }
    return res;
  }

  function isSymbolHaltedByUnknownOrder(symbol: string): boolean {
    for (const rec of orderFsmMap.values()) {
      if (rec.symbol === symbol && rec.haltNewOrdersForSymbol) {
        return true;
      }
    }
    return false;
  }

  function executeCashTransaction(params: {
    type: CashTransactionType;
    currency: CashTransactionCurrency;
    amount: number;
    channel?: CashTransactionChannel;
    actorId: string;
    actorRole: string;
    referenceNote?: string;
    idempotencyKey?: string;
    autonomousApproval?: boolean;
    requestOrigin?: string;
  }) {
    const cashFirewall = evaluateAutonomousApprovalDecision({
      actionDomain: params.type === 'DEPOSIT' ? 'CASH_DEPOSIT' : 'CASH_WITHDRAWAL',
      actorId: params.actorId,
      actorRole: params.actorRole,
      requestOrigin: params.requestOrigin,
      autonomousApproval: params.autonomousApproval,
    });
    if (!cashFirewall.allowed) {
      appendServerAudit({
        actor: `${params.actorRole} (${params.actorId})`,
        action: 'CASH_AUTONOMOUS_BLOCKED',
        details: `${cashFirewall.errorCode}: ${cashFirewall.reason}`,
        plane: 'P5_DATA_PLANE',
      });
      return {
        ok: false as const,
        statusCode: 403 as const,
        errorCode: cashFirewall.errorCode ?? 'CASH_TRANSACTION_REQUIRES_HUMAN_APPROVAL',
        reason: cashFirewall.reason,
        withdrawableUsd: undefined,
      };
    }

    const idempotencyKey =
      (params.idempotencyKey ?? '').trim() ||
      `CASH-${params.type}-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;

    const existing = cashTransactions.find((tx) => tx.idempotencyKey === idempotencyKey);
    if (existing) {
      return {
        ok: true as const,
        deduplicated: true,
        transaction: existing,
        paperPortfolio: getPaperPortfolioPayload(),
      };
    }

    const ugxAsset = marketInfraState.assets.find((a) => a.symbol === 'USD/UGX');
    const fxUsdUgxRate = ugxAsset && ugxAsset.price > 100 ? ugxAsset.price : 3720;
    const { snapshot } = syncPaperRiskToSystemState();

    const validation = validateAndComputeCashTransaction({
      type: params.type,
      currency: params.currency,
      amount: params.amount,
      fxUsdUgxRate,
      initialCapitalUsd: paperTradingState.initialCapitalUsd,
      snapshot,
    });

    if (!validation.ok) {
      appendServerAudit({
        actor: `${params.actorRole} (${params.actorId})`,
        action: `CASH_${params.type}_REJECTED`,
        details: `${validation.errorCode}: ${validation.reason}`,
        plane: 'P5_DATA_PLANE',
      });
      return {
        ok: false as const,
        errorCode: validation.errorCode,
        reason: validation.reason,
        withdrawableUsd: validation.withdrawableUsd,
      };
    }

    const nowCashMs = Date.now();
    const dualNow = formatDualTimestamps(nowCashMs);
    const txId = `CASH-${params.type === 'DEPOSIT' ? 'DEP' : 'WDR'}-${nowCashMs.toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;

    paperTradingState.initialCapitalUsd = validation.nextInitialCapitalUsd;
    paperTradingState.dailyBaselineEquityUsd +=
      params.type === 'DEPOSIT' ? validation.amountUsd : -validation.amountUsd;

    const record: CashTransactionRecord = {
      transactionId: txId,
      idempotencyKey,
      type: params.type,
      currency: params.currency,
      requestedAmount: params.amount,
      amountUsd: validation.amountUsd,
      amountUgx: validation.amountUgx,
      fxUsdUgxRate,
      channel: params.channel ?? 'BANK_WIRE',
      actorId: params.actorId,
      actorRole: params.actorRole,
      referenceNote:
        (params.referenceNote ?? '').trim() ||
        (params.type === 'DEPOSIT' ? 'Treasury cash deposit' : 'Treasury cash withdrawal'),
      balanceBeforeUsd: validation.balanceBeforeUsd,
      balanceAfterUsd: validation.balanceAfterUsd,
      withdrawableBeforeUsd: validation.withdrawableBeforeUsd,
      status: 'SETTLED',
      createdAtUtc: dualNow.utcIso,
      createdAtEat: dualNow.eatIso,
    };

    const corrId = `CORR-${txId}`;
    const cashAuflcge = appendAuflcgeEntry(auflcgeEntries, {
      idempotencyKey: `AUF-CASH-${txId}`,
      correlationId: corrId,
      accountId: 'PAPER-CORE-01',
      entryType: params.type === 'DEPOSIT' ? 'DEPOSIT' : 'WITHDRAWAL',
      provenance: 'TREASURY',
      transactionId: txId,
      cashFlowUsd: params.type === 'DEPOSIT' ? validation.amountUsd : -validation.amountUsd,
      fxUsdUgxRate,
      description: `${params.type} $${validation.amountUsd.toFixed(2)} (${params.currency}) via ${record.channel}`,
      actorId: params.actorId,
      occurredAtMs: nowCashMs,
    });
    auflcgeEntries = cashAuflcge.entries;
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dualNow.utcIso,
        recordedAtEat: dualNow.eatIso,
        payload: { ...cashAuflcge.entry },
      },
      options.stateFilePath
    );

    const postPortfolio = getPaperPortfolioPayload();

    cashTransactions.unshift(record);
    if (cashTransactions.length > 200) {
      cashTransactions.length = 200;
    }

    recordEventAndOutbox(
      'BalanceUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        accountId: 'PAPER-CORE-01',
        transactionId: txId,
        transactionType: params.type,
        currency: params.currency,
        amountUsd: validation.amountUsd,
        amountUgx: validation.amountUgx,
        balanceUsd: validation.balanceAfterUsd,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        producerComponent: 'CashTreasuryController',
        correlationId: corrId,
        actorId: params.actorId,
        accountId: 'PAPER-CORE-01',
      }
    );

    recordEventAndOutbox(
      'FinancialSnapshotUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        equityUsd: postPortfolio.snapshot.equityUsd,
        equityUgx: Math.round(postPortfolio.snapshot.equityUsd * fxUsdUgxRate),
        transactionId: txId,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        producerComponent: 'CashTreasuryController',
        correlationId: corrId,
        actorId: params.actorId,
        accountId: 'PAPER-CORE-01',
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: params.type === 'DEPOSIT' ? 'CASH_DEPOSIT_SETTLED' : 'CASH_WITHDRAWAL_SETTLED',
      details: `${txId} ${params.type} $${validation.amountUsd.toFixed(2)} (UGX ${validation.amountUgx.toLocaleString()}) via ${record.channel} · Balance $${validation.balanceBeforeUsd.toFixed(2)} -> $${validation.balanceAfterUsd.toFixed(2)}`,
      plane: 'P5_DATA_PLANE',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
        cashTransaction: record,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      transaction: record,
      auflcgeEntry: cashAuflcge.entry,
      paperPortfolio: postPortfolio,
    };
  }

  function getAuflcgeStatePayload() {
    const { positions, snapshot } = syncPaperRiskToSystemState();
    const fx = getCurrentFxUsdUgxRate();
    const summary = summarizeAuflcgeLedger({
      entries: auflcgeEntries,
      unrealizedMtmUsd: snapshot.unrealizedPnlUsd,
      fxUsdUgxRate: fx,
    });
    const reconciliation = reconcileAuflcgeThreeWay({
      entries: auflcgeEntries,
      lots: paperTradingState.lots,
      positions,
      snapshot,
      externalStatement: latestBrokerStatement,
    });
    return {
      summary,
      reconciliation,
      entries: [...auflcgeEntries].reverse(),
      latestStatement: latestBrokerStatement,
      recentReports: reconciliationReports.slice(0, 10),
    };
  }

  function recordBrokerConfirmedExecution(params: {
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    executedPrice: number;
    adapterId?: BrokerAdapterId;
    brokerExecutionId: string;
    brokerOrderId?: string;
    orderId?: string;
    feeUsd: number;
    otherFeesUsd?: number;
    slippageBps?: number;
    isPartialFill?: boolean;
    leavesQty?: number;
    strategyId?: string;
    actorId: string;
    actorRole: string;
    idempotencyKey?: string;
    occurredAtMs?: number;
  }) {
    const idemp =
      (params.idempotencyKey ?? '').trim() || `BRK-EXEC-${params.brokerExecutionId}`;
    const existingByKey = auflcgeEntries.find(
      (e) =>
        e.idempotencyKey === `AUF-EXEC-${idemp}` ||
        e.brokerExecutionId === params.brokerExecutionId
    );
    if (existingByKey) {
      return {
        ok: true as const,
        deduplicated: true,
        entry: existingByKey,
        fill: paperTradingState.fills.find((f) => f.fillId === existingByKey.fillId) ?? null,
        portfolio: getPaperPortfolioPayload(),
      };
    }

    const asset = marketInfraState.assets.find(
      (a) => a.symbol.toUpperCase() === params.symbol.trim().toUpperCase()
    );
    if (!asset) {
      return {
        ok: false as const,
        statusCode: 404 as const,
        errorCode: 'ASSET_NOT_FOUND',
        reason: `Instrument ${params.symbol} not registered in canonical market infrastructure.`,
      };
    }

    const adapterId = params.adapterId ?? resolveAdapterIdForSymbol(asset.symbol);
    const orderId = params.orderId?.trim() || params.brokerOrderId?.trim() || `BRK-ORD-${params.brokerExecutionId}`;
    const notionalUsd = Number((params.quantity * params.executedPrice).toFixed(2));
    const feeBps = notionalUsd > 0 ? Number(((params.feeUsd / notionalUsd) * 10_000).toFixed(4)) : 0;
    const corrId = `CORR-${params.brokerExecutionId}`;

    const fill = recordPaperFill({
      orderId,
      asset,
      side: params.side,
      type: 'LIMIT',
      quantity: params.quantity,
      executedPrice: params.executedPrice,
      feeBps,
      feeUsd: Number(params.feeUsd.toFixed(2)),
      otherFeesUsd: params.otherFeesUsd ?? 0,
      slippageBps: params.slippageBps ?? 0,
      venue: adapterId,
      executionMode: 'ASSISTED',
      correlationId: corrId,
      strategyId: params.strategyId ?? 'BROKER_EXECUTION_CONFIRMED',
      brokerExecutionId: params.brokerExecutionId,
      brokerOrderId: params.brokerOrderId ?? orderId,
      provenance: 'BROKER_CONFIRMED',
      isPartialFill: params.isPartialFill,
      leavesQty: params.leavesQty,
      actorId: params.actorId,
      idempotencyKey: `AUF-EXEC-${idemp}`,
      occurredAtMs: params.occurredAtMs,
    });

    const entry = auflcgeEntries[auflcgeEntries.length - 1];
    const postPortfolio = getPaperPortfolioPayload();

    recordEventAndOutbox(
      params.isPartialFill ? 'OrderPartiallyFilled' : 'OrderFilled',
      'ORDER',
      orderId,
      {
        orderId,
        brokerExecutionId: params.brokerExecutionId,
        symbol: asset.symbol,
        executedPrice: params.executedPrice,
        filledQuantity: params.quantity,
        leavesQty: params.leavesQty ?? 0,
      },
      {
        sourceModule: 'EXECUTION_GATEWAY',
        producerComponent: 'BrokerExecutionIngestor',
        correlationId: corrId,
        actorId: params.actorId,
        canonicalSymbol: asset.symbol,
      }
    );

    if (Math.abs(fill.realizedPnlDeltaUsd) > 1e-6) {
      recordEventAndOutbox(
        'RealizedPnlUpdated',
        'TREASURY_ACCOUNT',
        'PAPER-CORE-01',
        {
          realizedPnlUsd: postPortfolio.snapshot.realizedPnlUsd,
          deltaUsd: fill.realizedPnlDeltaUsd,
          symbol: asset.symbol,
        },
        {
          sourceModule: 'PERFORMANCE_ATTRIBUTION',
          correlationId: corrId,
          canonicalSymbol: asset.symbol,
        }
      );
    }

    recordEventAndOutbox(
      'TradingCostRecorded',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        feeUsd: Number((params.feeUsd + (params.otherFeesUsd ?? 0)).toFixed(2)),
        slippageUsd: entry.slippageMemoUsd,
        symbol: asset.symbol,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: corrId,
        canonicalSymbol: asset.symbol,
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'BROKER_EXECUTION_CONFIRMED',
      details: `${entry.entryId} ${params.brokerExecutionId}: ${params.side} ${params.quantity} ${asset.symbol} @ $${params.executedPrice} (${adapterId}, fees=$${(params.feeUsd + (params.otherFeesUsd ?? 0)).toFixed(2)}, realized=$${fill.realizedPnlDeltaUsd.toFixed(2)})`,
      plane: 'P4_EXECUTION',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      entry,
      fill,
      portfolio: postPortfolio,
    };
  }

  function recordFinancingSwapPosting(params: {
    symbol: string;
    financingUsd?: number;
    annualFinancingRatePct?: number;
    daysHeld?: number;
    forceTripleSwap?: boolean;
    venue?: string;
    description?: string;
    actorId: string;
    actorRole: string;
    idempotencyKey?: string;
    occurredAtMs?: number;
  }) {
    const idemp =
      (params.idempotencyKey ?? '').trim() ||
      `FIN-${params.symbol.replace(/[^A-Z0-9]/gi, '')}-${Date.now().toString(36).toUpperCase()}`;
    const existing = auflcgeEntries.find((e) => e.idempotencyKey === `AUF-FIN-${idemp}`);
    if (existing) {
      return {
        ok: true as const,
        deduplicated: true,
        entry: existing,
        swapCalculation: null,
        portfolio: getPaperPortfolioPayload(),
      };
    }

    const asset = marketInfraState.assets.find(
      (a) => a.symbol.toUpperCase() === params.symbol.trim().toUpperCase()
    );
    const { positions } = syncPaperRiskToSystemState();
    const pos = positions.find((p) => p.symbol.toUpperCase() === params.symbol.trim().toUpperCase());
    const tsMs =
      typeof params.occurredAtMs === 'number' && Number.isFinite(params.occurredAtMs)
        ? params.occurredAtMs
        : Date.now();
    const dual = formatDualTimestamps(tsMs);

    let financingUsd =
      typeof params.financingUsd === 'number' && Number.isFinite(params.financingUsd)
        ? Number(params.financingUsd.toFixed(2))
        : 0;
    let swapCalculation: ReturnType<typeof computeOvernightSwapPosting> | null = null;

    if (typeof params.annualFinancingRatePct === 'number' && Number.isFinite(params.annualFinancingRatePct)) {
      const qty = pos ? Math.abs(pos.quantity) : 1;
      const markPrice = pos?.markPrice ?? asset?.price ?? 1;
      swapCalculation = computeOvernightSwapPosting({
        symbol: asset?.symbol ?? params.symbol,
        assetClass: asset?.category ?? pos?.category ?? 'FOREX',
        quantity: qty,
        markPrice,
        annualFinancingRatePct: params.annualFinancingRatePct,
        daysHeld: params.daysHeld ?? 1,
        utcMs: tsMs,
        forceTripleSwap: params.forceTripleSwap,
      });
      if (params.financingUsd === undefined) {
        financingUsd = swapCalculation.financingUsd;
      }
    }

    const fxRate = getCurrentFxUsdUgxRate();
    const corrId = `CORR-${idemp}`;
    const appended = appendAuflcgeEntry(auflcgeEntries, {
      idempotencyKey: `AUF-FIN-${idemp}`,
      correlationId: corrId,
      accountId: 'PAPER-CORE-01',
      entryType: 'FINANCING_SWAP',
      provenance: 'FINANCING_ENGINE',
      symbol: asset?.symbol ?? params.symbol,
      venue: params.venue ?? resolveAdapterIdForSymbol(asset?.symbol ?? params.symbol),
      notionalUsd: swapCalculation?.notionalUsd,
      financingUsd,
      fxUsdUgxRate: fxRate,
      swapMultiplier: swapCalculation?.multiplier,
      swapRateBps: swapCalculation?.dailyRateBps,
      description:
        (params.description ?? '').trim() ||
        `Overnight swap/carry ${asset?.symbol ?? params.symbol} (x${swapCalculation?.multiplier ?? 1}): $${financingUsd.toFixed(2)}`,
      actorId: params.actorId,
      occurredAtMs: tsMs,
    });
    auflcgeEntries = appended.entries;

    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { ...appended.entry },
      },
      options.stateFilePath
    );

    const postPortfolio = getPaperPortfolioPayload();
    recordEventAndOutbox(
      'TradingCostRecorded',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        feeUsd: 0,
        slippageUsd: 0,
        fundingUsd: Number((-financingUsd).toFixed(2)),
        financingUsd,
        symbol: asset?.symbol ?? params.symbol,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: corrId,
        actorId: params.actorId,
        canonicalSymbol: asset?.symbol ?? params.symbol,
      }
    );
    recordEventAndOutbox(
      'BalanceUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        accountId: 'PAPER-CORE-01',
        balanceUsd: postPortfolio.snapshot.cashBalanceUsd,
        financingUsd,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: corrId,
        actorId: params.actorId,
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'FINANCING_SWAP_POSTED',
      details: `${appended.entry.entryId} ${asset?.symbol ?? params.symbol}: financing=$${financingUsd.toFixed(2)} (multiplier=${swapCalculation?.multiplier ?? 1})`,
      plane: 'P5_DATA_PLANE',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      entry: appended.entry,
      swapCalculation,
      portfolio: postPortfolio,
    };
  }

  function recordLedgerCorrectionReversal(params: {
    supersedesEntryId: string;
    correctionKind: AuflcgeCorrectionKind;
    reason: string;
    actorId: string;
    actorRole: string;
    idempotencyKey: string;
    grossRealizedPnlDeltaUsd?: number;
    commissionDeltaUsd?: number;
    otherFeesDeltaUsd?: number;
    financingDeltaUsd?: number;
    correctionDeltaUsd?: number;
    occurredAtMs?: number;
  }) {
    const fx = getCurrentFxUsdUgxRate();
    const res = createCorrectionReversalEntry(auflcgeEntries, {
      supersedesEntryId: params.supersedesEntryId,
      correctionKind: params.correctionKind,
      reason: params.reason,
      actorId: params.actorId,
      idempotencyKey: params.idempotencyKey,
      grossRealizedPnlDeltaUsd: params.grossRealizedPnlDeltaUsd,
      commissionDeltaUsd: params.commissionDeltaUsd,
      otherFeesDeltaUsd: params.otherFeesDeltaUsd,
      financingDeltaUsd: params.financingDeltaUsd,
      correctionDeltaUsd: params.correctionDeltaUsd,
      fxUsdUgxRate: fx,
      occurredAtMs: params.occurredAtMs,
    });

    if (!res.ok) {
      return {
        ok: false as const,
        statusCode: res.error === 'TARGET_ENTRY_NOT_FOUND' ? (404 as const) : (400 as const),
        errorCode: res.error,
        reason: res.reason,
      };
    }

    if (res.deduplicated) {
      return {
        ok: true as const,
        deduplicated: true,
        entry: res.entry,
        portfolio: getPaperPortfolioPayload(),
      };
    }

    auflcgeEntries = res.entries;
    // Conserve lot-to-journal alignment if realized P&L or fees were reversed/amended
    const feeDelta = Number((res.entry.commissionUsd + res.entry.otherFeesUsd).toFixed(2));
    const realizedDelta = Number(res.entry.grossRealizedPnlUsd.toFixed(2));
    if (Math.abs(feeDelta) > 0 || Math.abs(realizedDelta) > 0) {
      const sym = res.entry.symbol ?? 'PORTFOLIO';
      const lotIdx = paperTradingState.lots.findIndex(
        (l) => l.symbol.toUpperCase() === sym.toUpperCase()
      );
      if (lotIdx >= 0) {
        paperTradingState.lots[lotIdx] = {
          ...paperTradingState.lots[lotIdx],
          realizedPnlUsd: Number(
            (paperTradingState.lots[lotIdx].realizedPnlUsd + realizedDelta).toFixed(2)
          ),
          totalFeesUsd: Number(
            (paperTradingState.lots[lotIdx].totalFeesUsd + feeDelta).toFixed(2)
          ),
        };
      } else {
        const assetMatch = marketInfraState.assets.find(
          (a) => a.symbol.toUpperCase() === sym.toUpperCase()
        );
        paperTradingState.lots.push({
          symbol: sym,
          category: assetMatch?.category ?? 'Forex',
          quantity: 0,
          avgEntryPrice: 0,
          realizedPnlUsd: realizedDelta,
          totalFeesUsd: feeDelta,
        });
      }
    }

    const dual = formatDualTimestamps(Date.parse(res.entry.occurredAtUtc) || Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { ...res.entry },
      },
      options.stateFilePath
    );

    const postPortfolio = getPaperPortfolioPayload();
    recordEventAndOutbox(
      'BalanceUpdated',
      'TREASURY_ACCOUNT',
      'PAPER-CORE-01',
      {
        accountId: 'PAPER-CORE-01',
        balanceUsd: postPortfolio.snapshot.cashBalanceUsd,
        correctionEntryId: res.entry.entryId,
        supersedesEntryId: res.entry.supersedesEntryId,
      },
      {
        sourceModule: 'PERFORMANCE_ATTRIBUTION',
        correlationId: res.entry.correlationId,
        actorId: params.actorId,
        canonicalSymbol: res.entry.symbol,
      }
    );

    appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'AUFLCGE_CORRECTION_REVERSAL_POSTED',
      details: `${res.entry.entryId} [${params.correctionKind}] supersedes ${params.supersedesEntryId} (${params.reason}) -> netCashImpact=$${res.entry.netCashImpactUsd.toFixed(2)}`,
      plane: 'P5_DATA_PLANE',
    });

    broadcastMarketMessage(
      {
        type: 'PAPER_PORTFOLIO_UPDATE',
        ...postPortfolio,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      ok: true as const,
      deduplicated: false,
      entry: res.entry,
      portfolio: postPortfolio,
    };
  }

  function runFullFinancialReconciliation(params: {
    externalStatement?: BrokerStatementSnapshot | null;
    actorId: string;
    actorRole: string;
  }) {
    if (params.externalStatement !== undefined) {
      latestBrokerStatement = params.externalStatement;
    }
    const { positions, snapshot } = syncPaperRiskToSystemState();
    const nowIso = new Date().toISOString();
    const sweep = runBrokerReconciliationSweep(
      positions,
      brokerIntegrationState.adapters,
      brokerIntegrationState.reconciliations,
      nowIso,
      latestBrokerStatement
    );
    brokerIntegrationState.adapters = sweep.reconciledAdapters;
    brokerIntegrationState.reconciliations = sweep.items;

    const report = reconcileAuflcgeThreeWay({
      entries: auflcgeEntries,
      lots: paperTradingState.lots,
      positions,
      snapshot,
      externalStatement: latestBrokerStatement,
    });
    reconciliationReports.unshift(report);
    if (reconciliationReports.length > 30) {
      reconciliationReports.length = 30;
    }

    const dual = formatDualTimestamps(Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'RECONCILIATION_SNAPSHOT',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { ...report },
      },
      options.stateFilePath
    );

    recordEventAndOutbox('RECONCILIATION_COMPLETED', 'BROKER_RECONCILIATION', report.reconciliationId, {
      reconciliationId: report.reconciliationId,
      overallStatus: report.overallStatus,
      openDriftCount: report.openDriftCount,
      completenessPct: report.completenessPct,
      actor: params.actorId,
    });
    recordEventAndOutbox('ReconciliationCompleted', 'FINANCIAL_LEDGER', report.reconciliationId, {
      openDriftCount: report.openDriftCount,
      completenessPct: report.completenessPct,
      overallStatus: report.overallStatus,
    });
    if (report.overallStatus === 'VARIANCE_OPEN') {
      recordEventAndOutbox(
        'FinancialDataQualityWarning',
        'FINANCIAL_LEDGER',
        report.reconciliationId,
        {
          warning: `AUFLCGE 3-way reconciliation variance open (${report.openDriftCount} failed check/position drift item(s))`,
          openDriftCount: report.openDriftCount,
        },
        { severity: 'WARNING' }
      );
    }

    const auditRecord = appendServerAudit({
      actor: `${params.actorRole} (${params.actorId})`,
      action: 'AUFLCGE_THREE_WAY_RECONCILIATION',
      details: `${report.reconciliationId}: status=${report.overallStatus}, completeness=${report.completenessPct}%, openDrift=${report.openDriftCount}${report.statementId ? `, stmt=${report.statementId}` : ''}`,
      plane: 'P4_EXECUTION',
    });

    const brokers = getBrokerOverviewPayload();
    broadcastMarketMessage(
      {
        type: 'BROKER_STATE_UPDATE',
        ...brokers,
      },
      'AUTHENTICATED_PRIVATE'
    );

    return {
      report,
      sweep,
      brokers,
      auditRecord,
    };
  }

  function resetAuflcgeLedgerForPaperReset(actorId: string) {
    latestBrokerStatement = null;
    reconciliationReports.length = 0;
    auflcgeEntries = bootstrapAuflcgeEntriesFromLegacyState({
      initialCapitalUsd: paperTradingState.initialCapitalUsd,
      lots: paperTradingState.lots,
      fills: paperTradingState.fills,
      cashTransactions: [],
      fxUsdUgxRate: getCurrentFxUsdUgxRate(),
    });
    const dual = formatDualTimestamps(Date.now());
    appendLedgerArchiveRecord(
      {
        kind: 'AUFLCGE_JOURNAL',
        recordedAtUtc: dual.utcIso,
        recordedAtEat: dual.eatIso,
        payload: { event: 'PAPER_RESET_BASELINE', actorId, entriesCount: auflcgeEntries.length },
      },
      options.stateFilePath
    );
  }

  function getFundamentalOverviewPayload(params?: {
    symbol?: string;
    asOfUtc?: string;
    redistributeOnly?: boolean;
  }) {
    const nowIso = new Date().toISOString();
    const sources = fundamentalStore.getSources();
    const observations = params?.asOfUtc
      ? fundamentalStore.queryAsOfUtc(params.asOfUtc, {
          canonicalSymbol: params.symbol,
          redistributeOnly: params.redistributeOnly,
        })
      : fundamentalStore.getObservations({
          canonicalSymbol: params?.symbol,
          includeQuarantined: !params?.redistributeOnly,
          redistributeOnly: params?.redistributeOnly,
        });
    const consensus = fundamentalStore.getConsensusSnapshots({
      canonicalSymbol: params?.symbol,
    });
    const surprises = fundamentalStore.evaluateSurprises({
      canonicalSymbol: params?.symbol,
    });
    const eventWindows: FundamentalEventRiskWindowV1[] = [
      ...fundamentalStore.getEventWindows({ includeResolvedOrCanceled: true }),
      ...configuredMacroEvents
        .filter((ev) => !fundamentalStore.getEventWindows({ includeResolvedOrCanceled: true }).some((w) => w.eventId === ev.eventId))
        .map((ev) => buildEventRiskWindowFromMacroEvent(ev)),
    ];

    const symTarget = params?.symbol?.trim() || marketInfraState.assets[0]?.symbol || 'BTC/USD';
    const asset =
      marketInfraState.assets.find((a) => a.symbol.toUpperCase() === symTarget.toUpperCase()) ??
      marketInfraState.assets[0];
    const eventEvaluation = evaluateEventRiskWindows({
      windows: eventWindows,
      symbol: asset.symbol,
      assetClass: asset.category,
      nowIso: params?.asOfUtc || nowIso,
    });
    const regime: MarketRegime =
      arateSnapshotsBySymbol[asset.symbol]?.regime?.current ?? 'TRENDING_UP';
    const assembly = analyzeAssetFundamentals({
      asset,
      observations: fundamentalStore.getObservations({ includeQuarantined: false }),
      regime,
      eventWindows: fundamentalStore.getEventWindows(),
      configuredMacroEvents,
      snapshotRef: buildMarketSnapshotRef({
        instrumentId: asset.symbol.replace('/', '-'),
        canonicalSymbol: asset.symbol,
        arateSequence: fundamentalStore.getDiagnostics().observationCount,
        capturedAtIso: params?.asOfUtc || nowIso,
      }),
      nowIso: params?.asOfUtc || nowIso,
      registry: sources,
    });

    return {
      symbol: asset.symbol,
      asOfUtc: params?.asOfUtc ?? null,
      sources,
      observations,
      consensus,
      surprises,
      eventWindows,
      eventEvaluation,
      fundamentalSection: assembly.section,
      diagnostics: fundamentalStore.getDiagnostics(),
    };
  }

  return {
    serverStartedAt,
    firebaseConfigured,
    durableRestoredFromDisk,
    durableStore,
    systemState,
    paperTradingState,
    brokerIntegrationState,
    strategyResearchState,
    marketInfraState,
    quantIntelState,
    arateSnapshotsBySymbol,
    previousArbitrationBySymbol,
    strategyCooldownUntilMs,
    getLatestTradeCandidates: () => latestTradeCandidates,
    setLatestTradeCandidates: (candidates: TradeCandidate[]) => {
      latestTradeCandidates = candidates;
    },
    issuedAuthorizationsMap,
    riskAuthorizationHistory,
    riskRejectionHistory,
    eventBusLog,
    outboxEvents,
    idempotencyCache,
    auditLedger,
    intelligenceProvenanceLedger,
    productionValidationState,
    decisionsHistory,
    executionEvents,
    customInstruments,
    assetClassCapsUsd,
    validationReports,
    shadowPromotionProposals,
    cieeDossiers,
    smsReports,
    orchestratorPipelineRuns,
    intelligenceResults,
    recordOrchestratorRun,
    recordIntelligenceResult,
    getMasGovernanceState: () => masGovernanceState,
    setMasGovernanceState: (next: MasGovernanceState) => {
      masGovernanceState = next;
    },
    getPhase3State: () => phase3State,
    setPhase3State: (next: Phase3DurableState) => {
      phase3State = next;
    },
    wsClients,
    wsClientAuth,
    apiLatencySamplesMs,
    metrics,
    mccMetrics,
    eventCheckpoints,
    processedEventIds,
    mccCommands,
    configuredMacroEvents,
    cashTransactions,
    autopilotState,
    cloudAutonomyState,
    getL1CopilotProposals: () => l1CopilotProposals,
    setL1CopilotProposals: (next: L1CopilotProposal[]) => {
      l1CopilotProposals = next.slice(0, 60);
    },
    cognitiveState,
    mcdeSnapshotsBySymbol,
    fxproMt5State,
    getBrokerCredentialVault: () => brokerCredentialVault,
    setBrokerCredentialVault: (next: VaultedBrokerCredentialRecord[]) => {
      brokerCredentialVault = next;
    },
    customBrokerConnectors,
    operatorVerifications,
    operatorVerificationManager,
    aaciState,
    getSelfInterrogationState: () => selfInterrogationState,
    setSelfInterrogationState: (next: DurableSelfInterrogationState) => {
      selfInterrogationState = next;
    },
    getGlobalIntelligenceState: () => globalIntelligenceState,
    setGlobalIntelligenceState: (next: DurableGlobalIntelligenceState) => {
      globalIntelligenceState = next;
    },
    dualLaneState,
    forensicAuditReports,
    geminiResearchBriefs,
    researchArmRecords,
    qrlExperiments,
    qrlTenStageRecords,
    qrlMaReports,
    qrlHedgingSuites,
    qrlNyBreakoutReports,
    qrlHistoricalForecasts,
    masterScreenConfig,
    getResearchTrialsCount: () => researchTrialsCount,
    setResearchTrialsCount: (n: number) => {
      if (!Number.isFinite(n)) return;
      researchTrialsCount = Math.max(0, Math.round(n));
    },
    evaluateAndPersistDualLanes,
    runAndPersistForensicAudit,
    getBrokerArchitectureOverview,
    executeCashTransaction,
    verifyCheckpointSignature,
    authAccessors,
    requireAuth,
    requirePermission,
    riskSigner,
    liveRiskSigner,
    riskSignerPublicKeyPem: riskSigner.publicKeyPem,
    executionVerifier,
    rotateRiskKey,
    getKillSwitchFsm: () => killSwitchFsm,
    getOrderFsmRecords: () => Array.from(orderFsmMap.values()),
    authorizeRiskPipeline,
    verifyAndConsumeRiskToken,
    triggerKillSwitchSafely,
    beginKillSwitchRecoverySafely,
    completeKillSwitchRecoverySafely,
    initOrderFsm,
    advanceOrderFsm,
    isSymbolHaltedByUnknownOrder,
    stateFilePath: options.stateFilePath,
    runtimeDataDir,
    historicalDatasetsFilePath,
    marketHistoryFilePath,
    persistServerState,
    appendServerAudit,
    recordEventAndOutbox,
    recordTradeDecision,
    recordOmsExecutionEvent,
    syncPaperRiskToSystemState,
    getPaperPortfolioPayload,
    getBrokerOverviewPayload,
    recordPaperFill,
    getAuflcgeEntries: () => [...auflcgeEntries],
    getLatestBrokerStatement: () => latestBrokerStatement,
    getAuflcgeStatePayload,
    recordBrokerConfirmedExecution,
    recordFinancingSwapPosting,
    recordLedgerCorrectionReversal,
    runFullFinancialReconciliation,
    resetAuflcgeLedgerForPaperReset,
    broadcastMarketMessage,
    issueWsTicket,
    consumeWsTicket,
    fundamentalStore,
    getFundamentalOverviewPayload,
    usf,
  };
}

export type AtlasRuntime = ReturnType<typeof createAtlasRuntime>;
