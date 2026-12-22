import express from 'express';
import { verifyAuditChain } from '../../domain/auditChain.ts';
import { computeIntermarketSignals, evaluateConceptRegistry } from '../../domain/adaptiveIntelligence.ts';
import { isGeminiConfigured } from '../../lib/aiProviderService.ts';
import { getUgandaPersonalBrokerStatuses } from '../../lib/ugandaBrokerConnectors.ts';
import {
  CANONICAL_PIPELINE_STAGES,
  defaultOrchestrator,
} from '../../../ATLAS/core/orchestrator/centralOrchestrator.ts';
import { buildKnowledgeGraphFromRuntime } from '../../../ATLAS/intelligence/knowledge_graph/knowledgeGraph.ts';
import { STRATEGY_LIFECYCLE_ORDER } from '../../../ATLAS/divisions/strategy_intelligence/strategyLifecycle.ts';
import type { AtlasDependencyContainer } from '../../bootstrap/dependencyContainer.ts';
import { runReadinessChecks } from '../../bootstrap/readinessChecks.ts';
import { atlasMetrics } from '../../observability/metrics.ts';
import { getRecentSpans } from '../../observability/tracing.ts';
import { asyncRoute } from '../middleware/asyncHandler.ts';
import type { AtlasRuntime, AuthedRequest } from '../state/atlasRuntime.ts';
import { computeAggregateIngestionStats } from '../services/marketEngineService.ts';
import { readKnowledgeGraphArchiveMeta } from '../services/cognitiveCalibrationService.ts';
import { evaluatePersistenceTopology } from '../../domain/persistenceTopology.ts';
import { inspectDurableStoreMetrics } from '../../lib/durableServerStore.ts';

function collectWorkerStats(container?: AtlasDependencyContainer) {
  const workers = container?.workers;
  if (!workers) return null;
  return {
    systemHealth: workers.systemHealthWorker.getStats(),
    outboxRelay: workers.outboxRelayWorker.getStats(),
    marketLoop: workers.marketLoopWorker?.getStats() ?? null,
    fundamentalPoll: workers.fundamentalPollWorker?.getStats() ?? null,
  };
}

async function probeFastApiEndpoint(pathSuffix: '/api/health' | '/api/ready') {
  const baseUrl = (process.env.FASTAPI_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  try {
    const response = await fetch(`${baseUrl}${pathSuffix}`, {
      signal: AbortSignal.timeout(1500),
    });
    const body = (await response.json()) as Record<string, unknown>;
    return {
      reachable: true,
      httpStatus: response.status,
      body,
    };
  } catch (err: unknown) {
    return {
      reachable: false,
      httpStatus: 503,
      error: err instanceof Error ? err.message : 'FastAPI sidecar unreachable',
      body: null as Record<string, unknown> | null,
    };
  }
}

export function registerSystemRoutes(app: express.Express, runtime: AtlasRuntime) {
  app.get(
    '/api/audit/ledger',
    runtime.requirePermission('AUDIT_READ') as express.RequestHandler,
    (_req, res) => {
      const verification = verifyAuditChain(runtime.auditLedger);
      return res.json({
        success: true,
        chainValid: verification.valid,
        verifiedCount: verification.checkedCount,
        brokenAtId: verification.brokenAtId ?? null,
        records: runtime.auditLedger,
      });
    }
  );

  app.get('/api/health', (_req, res) => {
    const auditCheck = verifyAuditChain(runtime.auditLedger);
    const outboxPendingCount = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;
    const hasExplicitFastApi = Boolean(process.env.FASTAPI_BASE_URL && process.env.FASTAPI_BASE_URL.trim());
    const hasPostgresUrl = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
    const isCloudStandalone =
      (Boolean(process.env.K_SERVICE) || process.env.ATLAS_CLOUD_STANDALONE === 'true') &&
      !hasExplicitFastApi;
    const storeMetrics = inspectDurableStoreMetrics(runtime.stateFilePath);
    const persistenceTopology = evaluatePersistenceTopology({
      cloudStandalone: isCloudStandalone,
      postgresConfigured: hasPostgresUrl,
      fastApiConfigured: hasExplicitFastApi,
      firebaseConfigured: runtime.firebaseConfigured,
      stateFileExists: storeMetrics.exists,
      stateFileBytes: storeMetrics.bytes,
      lastSavedIso: storeMetrics.lastModifiedIso,
    });
    return res.json({
      status: 'ok',
      service: 'atlas-command-centre',
      runtimeEngine: 'express-typescript',
      uptimeSec: Math.round((Date.now() - runtime.serverStartedAt) / 1000),
      firebaseConfigured: runtime.firebaseConfigured,
      geminiConfigured: isGeminiConfigured(),
      killSwitchActive: runtime.systemState.killSwitchActive,
      killSwitchState: runtime.getKillSwitchFsm().state,
      liveOrderSubmissionEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      durablePersistence: true,
      durableAcrossRestarts: persistenceTopology.durableAcrossContainerRestarts,
      persistenceTopology,
      storageMetrics: {
        exists: storeMetrics.exists,
        bytes: storeMetrics.bytes,
        lastModifiedIso: storeMetrics.lastModifiedIso,
      },
      restoredFromDisk: runtime.durableRestoredFromDisk,
      auditChainValid: auditCheck.valid,
      outboxPendingCount,
      timestamp: new Date().toISOString(),
    });
  });

  app.get(
    '/api/fastapi/health',
    asyncRoute(async (_req, res) => {
      const probe = await probeFastApiEndpoint('/api/health');
      if (!probe.reachable || !probe.body) {
        return res.status(503).json({
          success: false,
          status: 'unavailable',
          error: 'FASTAPI_UNREACHABLE',
          reason: probe.error ?? 'FastAPI service is not reachable.',
        });
      }
      return res.status(probe.httpStatus).json(probe.body);
    })
  );

  app.get(
    '/api/fastapi/ready',
    asyncRoute(async (_req, res) => {
      const probe = await probeFastApiEndpoint('/api/ready');
      if (!probe.reachable || !probe.body) {
        return res.status(503).json({
          success: false,
          status: 'not_ready',
          ready: false,
          error: 'FASTAPI_UNREACHABLE',
          reason: probe.error ?? 'FastAPI service is not reachable.',
        });
      }
      return res.status(probe.httpStatus).json(probe.body);
    })
  );

  app.get(
    '/api/ready',
    asyncRoute(async (_req, res) => {
      const auditCheck = verifyAuditChain(runtime.auditLedger);
      const hasExplicitFastApi = Boolean(process.env.FASTAPI_BASE_URL && process.env.FASTAPI_BASE_URL.trim());
      const isCloudStandalone =
        (Boolean(process.env.K_SERVICE) || process.env.ATLAS_CLOUD_STANDALONE === 'true') &&
        !hasExplicitFastApi;
      const [fastApiProbe, readinessProbes] = await Promise.all([
        isCloudStandalone
          ? Promise.resolve({
              reachable: false,
              httpStatus: 200,
              body: null as Record<string, unknown> | null,
            })
          : probeFastApiEndpoint('/api/ready'),
        runReadinessChecks(runtime),
      ]);
      const fastApiChecks =
        (fastApiProbe.body?.checks as Record<string, boolean> | undefined) ?? {};
      const fastApiDetails =
        (fastApiProbe.body?.details as Record<string, unknown> | undefined) ?? {};
      const requireInfraReady =
        process.env.VITEST !== 'true' &&
        process.env.ATLAS_SKIP_INFRA_READY_GATE !== 'true' &&
        !isCloudStandalone;

      const infrastructure = {
        cloudStandaloneMode: isCloudStandalone,
        fastapiReachable: fastApiProbe.reachable,
        fastapiReady: fastApiProbe.reachable && fastApiProbe.httpStatus === 200,
        postgresConnected: Boolean(fastApiChecks.postgresConnected),
        redisConnected: Boolean(fastApiChecks.redisConnected),
        alembicAtHead: Boolean(fastApiChecks.alembicAtHead),
        alembicRevision: (fastApiDetails.alembicRevision as string | null) ?? null,
      };

      const checks = {
        durableStoreInitialized: Boolean(runtime.durableStore),
        auditChainValid: auditCheck.valid,
        riskEngineReady: Boolean(runtime.paperTradingState?.limits),
        marketEngineReady:
          Array.isArray(runtime.marketInfraState?.assets) &&
          runtime.marketInfraState.assets.length > 0,
        liveOrderSubmissionDisabled: process.env.ATLAS_LIVE_TRADING_ENABLED !== 'true',
        cloudStandaloneMode: isCloudStandalone,
        fastapiReady: infrastructure.fastapiReady,
        postgresConnected: infrastructure.postgresConnected,
        redisConnected: infrastructure.redisConnected,
        alembicAtHead: infrastructure.alembicAtHead,
      };

      const coreReady =
        checks.durableStoreInitialized &&
        checks.auditChainValid &&
        checks.riskEngineReady &&
        checks.marketEngineReady;
      const infraReady =
        !requireInfraReady ||
        (checks.fastapiReady &&
          checks.postgresConnected &&
          checks.redisConnected &&
          checks.alembicAtHead);
      const isReady = coreReady && infraReady;

      return res.status(isReady ? 200 : 503).json({
        status: isReady ? 'ready' : 'not_ready',
        ready: isReady,
        service: 'atlas-command-centre',
        runtimeEngine: 'express-typescript',
        persistenceBackend: infrastructure.postgresConnected
          ? 'postgresql+redis+atomic-json-store'
          : isCloudStandalone && runtime.firebaseConfigured
          ? 'cloud-firestore+atomic-json-store'
          : runtime.firebaseConfigured
          ? 'atomic-json-store+firestore'
          : 'atomic-json-store',
        liveOrderSubmissionEnabled: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
        checks,
        infrastructure,
        probesHealthy: readinessProbes.overallHealthy,
        probes: readinessProbes.probes,
        workers: collectWorkerStats(app.locals.atlasContainer as AtlasDependencyContainer | undefined),
        uptimeSec: Math.round((Date.now() - runtime.serverStartedAt) / 1000),
        timestamp: new Date().toISOString(),
      });
    })
  );

  app.get('/api/metrics', (req, res) => {
    const outboxPending = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;
    const outboxPublished = runtime.outboxEvents.filter((e) => e.status === 'PUBLISHED').length;
    const outboxDeadLetter = runtime.outboxEvents.filter((e) => e.status === 'DEAD_LETTER').length;
    const mem = process.memoryUsage();
    const uptimeSec = Math.round((Date.now() - runtime.serverStartedAt) / 1000);
    const workers = collectWorkerStats(app.locals.atlasContainer as AtlasDependencyContainer | undefined);

    if (req.query.format === 'prometheus' || req.headers.accept?.includes('text/plain')) {
      const body = atlasMetrics.toPrometheusText({
        atlas_uptime_seconds: uptimeSec,
        atlas_process_memory_rss_bytes: mem.rss,
        atlas_process_heap_used_bytes: mem.heapUsed,
        atlas_rate_limit_tokens_remaining: runtime.systemState.rateLimitTokens,
        atlas_outbox_pending: outboxPending,
        atlas_outbox_dead_letter: outboxDeadLetter,
        atlas_kill_switch_active: runtime.systemState.killSwitchActive ? 1 : 0,
        atlas_working_orders_count: runtime.paperTradingState.workingOrders.length,
        atlas_ws_clients_connected: runtime.wsClients.size,
      });
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      return res.status(200).send(body);
    }

    return res.json({
      success: true,
      metrics: atlasMetrics.snapshot(),
      runtimeMetrics: runtime.metrics,
      outbox: {
        pending: outboxPending,
        published: outboxPublished,
        deadLetter: outboxDeadLetter,
      },
      rateLimit: {
        tokens: runtime.systemState.rateLimitTokens,
        capacity: runtime.systemState.rateLimitCapacity,
        throttledRequests: runtime.systemState.throttledRequests,
      },
      process: {
        uptimeSec,
        memoryRssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
      },
      workers,
      tracing: {
        recentSpansCount: getRecentSpans().length,
        spans: getRecentSpans().slice(0, 20),
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.post(
    '/api/ws/ticket',
    runtime.requireAuth as express.RequestHandler,
    (req: AuthedRequest, res) => {
      const principal = req.principal!;
      const issued = runtime.issueWsTicket(principal);
      return res.json({
        success: true,
        ticket: issued.ticket,
        expiresAtMs: issued.expiresAtMs,
      });
    }
  );

  app.get('/api/system/telemetry', (_req, res) => {
    const infraStats = computeAggregateIngestionStats(runtime);
    const mem = process.memoryUsage();
    const processMemoryRssMb = Number((mem.rss / (1024 * 1024)).toFixed(1));
    const processHeapUsedMb = Number((mem.heapUsed / (1024 * 1024)).toFixed(1));
    const outboxPending = runtime.outboxEvents.filter((e) => e.status === 'PENDING').length;
    const outboxPublished = runtime.outboxEvents.filter((e) => e.status === 'PUBLISHED').length;
    const outboxDeadLetter = runtime.outboxEvents.filter((e) => e.status === 'DEAD_LETTER').length;
    const sortedLat = [...runtime.apiLatencySamplesMs].sort((a, b) => a - b);
    const p95Idx = Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95));
    const observedP95Ms = sortedLat.length > 0 ? sortedLat[p95Idx] : 1.8;

    const liveAssets = runtime.marketInfraState.assets.filter(
      (a) => a.feedSource === 'LIVE_PUBLIC_API'
    );
    const personalProviders = getUgandaPersonalBrokerStatuses();
    const configuredProviders = personalProviders
      .filter((p) => p.configuredViaServerEnv)
      .map((p) => `${p.providerId}(${p.environmentMode})`);

    return res.json({
      telemetryMode: 'LOCAL_DURABLE_RUNTIME',
      processMemoryRssMb,
      processHeapUsedMb,
      outbox: {
        pending: outboxPending,
        published: outboxPublished,
        deadLetter: outboxDeadLetter,
      },
      planes: {
        P1_PRESENTATION: {
          status: 'OPTIMAL',
          activeDesks: 7,
          connectedUsers: Math.max(1, runtime.wsClients.size),
        },
        P2_CONTROL_PLANE: {
          status: 'NOMINAL',
          gateway: 'Express_TS_Modular_Runtime',
          eventBus: 'Durable_Transactional_Outbox',
          rateLimiterTokens: runtime.systemState.rateLimitTokens,
          activeSagas: outboxPending,
          auditLineageCount: runtime.auditLedger.length,
        },
        P3_INTELLIGENCE: {
          status: 'ONLINE',
          agents: ['MarketIntel', 'QuantEngine', 'PatternRecog', 'RiskGuardian'],
          modelRegistryVersions: runtime.quantIntelState.models.length,
          inferenceLatencyP95Ms: observedP95Ms,
        },
        P4_EXECUTION: {
          status: runtime.systemState.killSwitchActive ? 'TRIPPED' : 'ARMED',
          activeSessions: runtime.systemState.activeSessions,
          omsLatencyMs: observedP95Ms,
          fillsReconciledCount: runtime.paperTradingState.fills.length,
        },
        P5_DATA_PLANE: {
          status: infraStats.connectedVenues === infraStats.totalVenues ? 'STREAMING' : 'DEGRADED',
          ingestionRateMsgSec: infraStats.ingestionRateMsgSec,
          processMemoryRssMb,
          processHeapUsedMb,
          historicalDatasetsCount: Object.keys(runtime.strategyResearchState.datasets).length,
          dataQualityScore: infraStats.dataQualityScore,
        },
        P6_OBSERVABILITY: {
          status: 'MONITORING',
          otelTracesCount: runtime.auditLedger.length + runtime.eventBusLog.length,
          sloBudgetRemainingPct: runtime.metrics.http5xxCount === 0 ? 100 : 99.5,
          activeAlertsCount: runtime.systemState.killSwitchActive ? 1 : 0,
        },
        P7_EXTERNAL_EXCHANGES: {
          crypto: liveAssets.some((a) => a.category === 'Crypto')
            ? 'LIVE_PUBLIC_REST (Coinbase / Kraken / Binance)'
            : 'PUBLIC_POLLING_OR_SIM',
          fx: liveAssets.some((a) => a.category === 'Forex')
            ? 'LIVE_PUBLIC_REST (ECB / Frankfurter)'
            : 'SIMULATED_OR_PUBLIC (LMAX / OANDA)',
          equities: liveAssets.some((a) => a.category === 'Equities')
            ? 'LIVE_PUBLIC_REST (Yahoo Chart)'
            : 'SIMULATED_OR_PUBLIC (Nasdaq / Alpaca)',
          personalBrokerConnectors:
            configuredProviders.length > 0
              ? `CONFIGURED (${configuredProviders.join(', ')})`
              : 'PUBLIC_AND_PAPER_READY (Add server env keys for live/sandbox API)',
          lastExternalPollIso: runtime.marketInfraState.externalSyncStats.lastPollIso,
        },
      },
      metrics: atlasMetrics.snapshot(),
      recentSpans: getRecentSpans().slice(0, 20),
      workers: collectWorkerStats(app.locals.atlasContainer as AtlasDependencyContainer | undefined),
      systemState: runtime.systemState,
      killSwitchFsm: runtime.getKillSwitchFsm(),
    });
  });

  app.get('/api/architecture/blueprint', (_req, res) => {
    const auditCheck = verifyAuditChain(runtime.auditLedger);
    const feeds = runtime.marketInfraState.feeds ?? [];
    const unhealthyFeedsCount = feeds.filter((f) => f.status !== 'CONNECTED').length;
    const orderFsms = runtime.getOrderFsmRecords();
    const uncertainOrdersCount = orderFsms.filter(
      (f) => f.state === 'UNKNOWN' || f.state === 'RECONCILIATION_REQUIRED'
    ).length;
    const deadLetterOutboxCount = runtime.outboxEvents.filter(
      (e) => e.status === 'DEAD_LETTER'
    ).length;

    const rawKillState = runtime.getKillSwitchFsm().state;
    const mappedKillState: 'ARMED' | 'TRIGGERED' | 'RECOVERING' =
      rawKillState === 'RECOVERY_REQUIRED' ? 'RECOVERING' : rawKillState;

    const health = defaultOrchestrator.evaluateSystemHealth({
      killSwitchState: mappedKillState,
      unhealthyFeedsCount,
      totalFeedsCount: feeds.length,
      uncertainOrdersCount,
      deadLetterOutboxCount,
      auditChainValid: auditCheck.valid,
    });

    const invariants = defaultOrchestrator.validateArchitectureInvariants();
    const intermarket = computeIntermarketSignals(runtime.marketInfraState.assets);
    const primarySnap = Object.values(runtime.arateSnapshotsBySymbol)[0];
    const concepts = primarySnap
      ? evaluateConceptRegistry(primarySnap, runtime.cognitiveState.conceptPosteriors)
      : undefined;
    const kgSnapshot =
      runtime.cognitiveState.latestKnowledgeGraph ??
      buildKnowledgeGraphFromRuntime({
        instruments: runtime.marketInfraState.assets.map((a) => a.symbol),
        intermarketPairs: intermarket.pairs,
        concepts,
        decisions: runtime.decisionsHistory.slice(0, 10),
        authorizations: runtime.riskAuthorizationHistory.slice(0, 10),
        executionEvents: runtime.executionEvents.slice(0, 10),
        fills: runtime.paperTradingState.fills.slice(0, 10),
      });

    return res.json({
      success: true,
      architectureVersion: 'v1.0',
      health,
      invariants,
      pipelineStages: CANONICAL_PIPELINE_STAGES,
      strategyLifecycleStates: STRATEGY_LIFECYCLE_ORDER,
      divisions: defaultOrchestrator.getDivisionManifest(),
      recentPipelineRuns: runtime.orchestratorPipelineRuns.slice(0, 10),
      recentIntelligenceResults: runtime.intelligenceResults.slice(0, 12),
      knowledgeGraph: {
        graphId: kgSnapshot.graphId,
        generatedAtUtc: kgSnapshot.generatedAtUtc,
        nodeCount: kgSnapshot.nodeCount,
        edgeCount: kgSnapshot.edgeCount,
        activeRelationshipsCount: kgSnapshot.activeRelationshipsCount,
        historicalRelationshipsCount: kgSnapshot.historicalRelationshipsCount,
        sampleNodes: kgSnapshot.nodes.slice(0, 20),
        sampleEdges: kgSnapshot.edges.slice(0, 20),
        archiveMeta: readKnowledgeGraphArchiveMeta(runtime.stateFilePath),
      },
    });
  });
}
