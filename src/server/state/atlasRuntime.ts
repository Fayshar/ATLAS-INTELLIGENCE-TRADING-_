import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { WebSocket } from 'ws';
import { REFERENCE_INSTRUMENT_UNIVERSE as INITIAL_ASSETS } from '../../data/referenceCatalog.ts';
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
import {
  createInitialCloudAutonomyState,
  isLiveAutonomyLevel,
  type CloudAutonomyDurableState,
  type L1CopilotProposal,
} from '../../domain/cloudAutonomyEngine.ts';
import {
  createInitialSelfInterrogationState,
  type DurableSelfInterrogationState,
} from '../../domain/autonomousInterrogationEngine.ts';
import {
  createInitialGlobalIntelligenceState,
  type DurableGlobalIntelligenceState,
} from '../../domain/globalIntelligenceEngine.ts';
import {
  type RiskRejectionRecord,
  type ShortLivedAuthorizationToken,
} from '../../domain/riskAuthorization.ts';
import {
  type KillSwitchFsmSnapshot,
  createInitialKillSwitchSnapshot,
  triggerKillSwitchFsm,
} from '../../domain/killSwitchFsm.ts';
import type { ExecutionOrderFsmRecord } from '../../domain/orderLifecycleFsm.ts';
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

import {
  type AtlasRuntimeOptions,
  type AuthedRequest,
  DEFAULT_SEEDED_FILLS,
  MAX_AUDIT_LEDGER,
  MAX_AUTH_HISTORY,
  MAX_DECISIONS_HISTORY,
  MAX_EVENT_LOG,
  MAX_EXECUTION_EVENTS,
  MAX_IDEMPOTENCY_ENTRIES,
  MAX_PROCESSED_EVENT_IDS,
  type WsTicketRecord,
} from './atlasRuntimeConstants.ts';
import { createAuflcgeLedgerOps } from './auflcgeLedgerOps.ts';
import { createPaperFillOps } from './paperFillOps.ts';
import { createRiskAndKillSwitchOps } from './riskAndKillSwitchOps.ts';
import { createOrderFsmAndCashOps } from './orderFsmAndCashOps.ts';

export type { AtlasRuntimeOptions, AuthedRequest, WsTicketRecord };
export { DEFAULT_SEEDED_FILLS, MAX_IDEMPOTENCY_ENTRIES };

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
    candlesProvenanceByKey: new Map<
      string,
      'VENUE_OHLCV' | 'HISTORICAL_DATASET' | 'REBASED_SYNTHETIC' | 'SYNTHETIC_WARMUP'
    >(),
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
        learnedCalibrationProfiles: {
          ...(durableStore.cognitiveState.learnedCalibrationProfiles ?? {}),
        },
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

  const { recordPaperFill } = createPaperFillOps({
    stateFilePath: options.stateFilePath,
    paperTradingState,
    arateSnapshotsBySymbol,
    getAuflcgeEntries: () => auflcgeEntries,
    setAuflcgeEntries: (next) => {
      auflcgeEntries = next;
    },
    recordEventAndOutbox,
    getCurrentFxUsdUgxRate,
  });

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
  const {
    usf,
    authorizeRiskPipeline,
    verifyAndConsumeRiskToken,
    rotateRiskKey,
    triggerKillSwitchSafely,
    beginKillSwitchRecoverySafely,
    completeKillSwitchRecoverySafely,
  } = createRiskAndKillSwitchOps({
    authAccessors,
    runtimeDataDir,
    riskSigner,
    liveRiskSigner,
    executionVerifier,
    getKillSwitchFsm: () => killSwitchFsm,
    setKillSwitchFsm: (next) => {
      killSwitchFsm = next;
    },
    systemState,
    paperTradingState,
    marketInfraState,
    mcdeSnapshotsBySymbol,
    issuedAuthorizationsMap,
    configuredMacroEvents,
    fundamentalStore,
    wsClients,
    wsClientAuth,
    persistServerState,
    appendServerAudit,
    recordEventAndOutbox,
    syncPaperRiskToSystemState,
    getBrokerOverviewPayload,
  });
  syncPaperRiskToSystemState();

  const {
    initOrderFsm,
    advanceOrderFsm,
    isSymbolHaltedByUnknownOrder,
    executeCashTransaction,
  } = createOrderFsmAndCashOps({
    stateFilePath: options.stateFilePath,
    orderFsmMap,
    paperTradingState,
    marketInfraState,
    cashTransactions,
    getAuflcgeEntries: () => auflcgeEntries,
    setAuflcgeEntries: (next) => {
      auflcgeEntries = next;
    },
    appendServerAudit,
    recordEventAndOutbox,
    syncPaperRiskToSystemState,
    getPaperPortfolioPayload,
    broadcastMarketMessage,
  });

  const {
    getAuflcgeStatePayload,
    recordBrokerConfirmedExecution,
    recordFinancingSwapPosting,
    recordLedgerCorrectionReversal,
    runFullFinancialReconciliation,
    resetAuflcgeLedgerForPaperReset,
  } = createAuflcgeLedgerOps({
    stateFilePath: options.stateFilePath ?? resolvedStateFilePath,
    getAuflcgeEntries: () => auflcgeEntries,
    setAuflcgeEntries: (next) => {
      auflcgeEntries = next;
    },
    getLatestBrokerStatement: () => latestBrokerStatement,
    setLatestBrokerStatement: (next) => {
      latestBrokerStatement = next;
    },
    reconciliationReports,
    paperTradingState,
    brokerIntegrationState,
    marketInfraState,
    cashTransactions,
    appendServerAudit,
    recordEventAndOutbox,
    getCurrentFxUsdUgxRate,
    syncPaperRiskToSystemState,
    getPaperPortfolioPayload,
    getBrokerOverviewPayload,
    recordPaperFill,
    broadcastMarketMessage,
  });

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
