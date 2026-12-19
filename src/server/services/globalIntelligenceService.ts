// Server Application Layer — Global Intelligence Acquisition Orchestrator,
// Entity Resolution, Normalization, Evidence Custody & Read-Only Exness Monitor.
// Functions deterministically even if external AI services are unavailable.

import {
  GLOBAL_INTELLIGENCE_HARD_LOCKS,
  PIPELINE_STAGES_11,
  SIX_LAYER_CLEAN_ARCHITECTURE,
  computeCentralBankDivergenceMatrix,
  createGeopoliticalRiskRecord,
  createGlobalMacroEvent,
  evaluateCrossAssetIntelligence,
  evaluateExnessBrokerIntelligence,
  runControlledIntelligencePipeline,
  type BrokerExecutionQualityObservation,
  type CentralBankCode,
  type ControlledPipelineEventInput,
  type ControlledPipelineRunRecord,
  type EventImportance,
  type GeopoliticalDomain,
  type GeopoliticalVerificationTier,
  type MacroIndicatorCategory,
  type MacroVerificationStatus,
} from '../../domain/globalIntelligenceEngine.ts';
import type { AtlasRuntime } from '../state/atlasRuntime.ts';

function pickAssetChangePct(runtime: AtlasRuntime, matcher: (symbol: string) => boolean): number {
  const asset = runtime.marketInfraState.assets.find((a) => matcher(a.symbol.toUpperCase()));
  return asset && typeof asset.change24h === 'number' && Number.isFinite(asset.change24h)
    ? asset.change24h
    : 0;
}

export function buildGlobalIntelligenceOverview(runtime: AtlasRuntime) {
  const state = runtime.getGlobalIntelligenceState();
  const nowIso = new Date().toISOString();

  const assets = runtime.marketInfraState.assets;
  const avgSpreadBps =
    assets.length > 0
      ? assets.reduce((acc, a) => acc + (Number(a.spreadBps) || 2), 0) / assets.length
      : 3.2;
  const arateVols = Object.values(runtime.arateSnapshotsBySymbol)
    .map((s) => s?.garchAnnualizedVolPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgVolPct =
    arateVols.length > 0 ? arateVols.reduce((a, b) => a + b, 0) / arateVols.length : 18.5;

  const crossAsset = evaluateCrossAssetIntelligence({
    eurUsdChangePct: pickAssetChangePct(runtime, (s) => s.includes('EUR/USD') || s === 'EURUSD'),
    usdJpyChangePct: pickAssetChangePct(runtime, (s) => s.includes('USD/JPY') || s === 'USDJPY'),
    goldChangePct: pickAssetChangePct(runtime, (s) => s.includes('XAU') || s.includes('GOLD')),
    oilChangePct: pickAssetChangePct(runtime, (s) => s.includes('OIL') || s.includes('WTI') || s.includes('BRENT')),
    equitiesChangePct: pickAssetChangePct(runtime, (s) => s.includes('SPY') || s.includes('SPX') || s.includes('NVDA')),
    cryptoChangePct: pickAssetChangePct(runtime, (s) => s.includes('BTC')),
    avgSpreadBps,
    avgVolPct,
    nowIso,
  });

  const divergence = computeCentralBankDivergenceMatrix(state.centralBanks);

  const exnessAdapter = runtime.brokerIntegrationState.adapters.find((a) =>
    a.adapterId.toUpperCase().includes('METAAPI') || a.venueName.toUpperCase().includes('EXNESS')
  );
  const exnessIntel = evaluateExnessBrokerIntelligence({
    observations: state.exnessObservations,
    platformUptimePct: exnessAdapter && exnessAdapter.sessionStatus === 'DISCONNECTED' ? 92.0 : 99.85,
    apiChangeDetected: false,
    nowIso,
  });

  const externalAiAvailable = Boolean(
    process.env.GEMINI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim()
  );

  return {
    architecture: SIX_LAYER_CLEAN_ARCHITECTURE,
    pipelineStages: PIPELINE_STAGES_11,
    centralBanks: state.centralBanks,
    macroEvents: state.macroEvents.slice(0, 40),
    divergence,
    crossAsset,
    geopoliticalEvents: state.geopoliticalEvents.slice(0, 40),
    exnessIntelligence: exnessIntel,
    recentPipelineRuns: state.pipelineRuns.slice(0, 20),
    dataInfrastructure: {
      totalPersistedEvidenceCount:
        state.macroEvents.length + state.geopoliticalEvents.length + state.pipelineRuns.length,
      dedupKeysTracked: state.processedDedupKeys.length,
      immutableObservationsEnforced: true,
      lastEvaluatedAtIso: state.lastEvaluatedAtIso ?? nowIso,
      externalAiStatus: externalAiAvailable
        ? 'CONFIGURED_READ_ONLY_CRITIC_REQUIRED'
        : 'OFFLINE_DETERMINISTIC_CORE_ACTIVE',
    },
    governance: {
      ...GLOBAL_INTELLIGENCE_HARD_LOCKS,
      liveTradingEnvValue: process.env.ATLAS_LIVE_TRADING_ENABLED === 'true',
      riskGuardianState: runtime.getKillSwitchFsm().state,
      openReconciliationDrift: runtime.brokerIntegrationState.reconciliations.filter(
        (r) => r.status === 'OPEN'
      ).length,
    },
  };
}

export function executeControlledPipelineRunService(
  runtime: AtlasRuntime,
  input: ControlledPipelineEventInput,
  actorLabel: string
): {
  blocked: boolean;
  statusCode: number;
  run: ControlledPipelineRunRecord;
} {
  const state = runtime.getGlobalIntelligenceState();
  const dedupSet = new Set(state.processedDedupKeys);
  const run = runControlledIntelligencePipeline(input, dedupSet);

  const nextDedupKeys = run.duplicateSuppressed
    ? state.processedDedupKeys
    : [...state.processedDedupKeys, run.dedupKey].slice(-2000);

  const nextState = {
    ...state,
    pipelineRuns: [run, ...state.pipelineRuns].slice(0, 80),
    processedDedupKeys: nextDedupKeys,
    lastEvaluatedAtIso: run.completedAtIso,
  };
  runtime.setGlobalIntelligenceState(nextState);

  const blocked = run.proposalStatus === 'BLOCKED_EXECUTION_ATTEMPT';
  runtime.appendServerAudit({
    actor: actorLabel,
    action: blocked
      ? 'GLOBAL_INTEL_GOVERNANCE_BLOCK'
      : run.duplicateSuppressed
      ? 'GLOBAL_INTEL_EVENT_DEDUPLICATED'
      : 'GLOBAL_INTEL_PIPELINE_COMPLETED',
    details: `[${run.runId}] ${run.title} · origin=${run.originKind} · status=${run.proposalStatus} · critic=${run.criticReview.verdict}`,
    plane: 'P3_INTELLIGENCE',
  });
  runtime.persistServerState();

  return {
    blocked,
    statusCode: blocked ? 403 : run.duplicateSuppressed ? 200 : 201,
    run,
  };
}

export function ingestMacroOrGeoEventService(
  runtime: AtlasRuntime,
  payload:
    | {
        kind: 'MACRO';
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
      }
    | {
        kind: 'GEOPOLITICAL';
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
      }
    | {
        kind: 'EXNESS_OBSERVATION';
        observation: BrokerExecutionQualityObservation;
      },
  actorLabel: string
) {
  const state = runtime.getGlobalIntelligenceState();
  const dedupSet = new Set(state.processedDedupKeys);
  const nowIso = new Date().toISOString();

  if (payload.kind === 'EXNESS_OBSERVATION') {
    const obs: BrokerExecutionQualityObservation = {
      ...payload.observation,
      brokerId: 'EXNESS',
      observedAtIso: payload.observation.observedAtIso || nowIso,
    };
    runtime.setGlobalIntelligenceState({
      ...state,
      exnessObservations: [obs, ...state.exnessObservations].slice(0, 100),
      lastEvaluatedAtIso: nowIso,
    });
    runtime.appendServerAudit({
      actor: actorLabel,
      action: 'EXNESS_CONDITION_OBSERVATION_RECORDED',
      details: `Read-only observation for ${obs.symbol}: advertised=${obs.advertisedSpreadPips}p observed=${obs.observedAvgSpreadPips}p latency=${obs.medianLatencyMs}ms`,
      plane: 'P4_EXECUTION',
    });
    runtime.persistServerState();
    return { duplicateSuppressed: false, record: obs };
  }

  if (payload.kind === 'MACRO') {
    const ev = createGlobalMacroEvent(payload);
    if (dedupSet.has(ev.dedupKey)) {
      return { duplicateSuppressed: true, record: ev };
    }
    runtime.setGlobalIntelligenceState({
      ...state,
      macroEvents: [ev, ...state.macroEvents].slice(0, 120),
      processedDedupKeys: [...state.processedDedupKeys, ev.dedupKey].slice(-2000),
      lastEvaluatedAtIso: nowIso,
    });
    runtime.appendServerAudit({
      actor: actorLabel,
      action: 'GLOBAL_MACRO_EVENT_INGESTED',
      details: `[${ev.eventId}] ${ev.centralBankCode} ${ev.title} (${ev.verificationStatus})`,
      plane: 'P3_INTELLIGENCE',
    });
    runtime.persistServerState();
    return { duplicateSuppressed: false, record: ev };
  }

  const geo = createGeopoliticalRiskRecord(payload);
  if (dedupSet.has(geo.dedupKey)) {
    return { duplicateSuppressed: true, record: geo };
  }
  runtime.setGlobalIntelligenceState({
    ...state,
    geopoliticalEvents: [geo, ...state.geopoliticalEvents].slice(0, 120),
    processedDedupKeys: [...state.processedDedupKeys, geo.dedupKey].slice(-2000),
    lastEvaluatedAtIso: nowIso,
  });
  runtime.appendServerAudit({
    actor: actorLabel,
    action: 'GEOPOLITICAL_RISK_EVENT_INGESTED',
    details: `[${geo.recordId}] ${geo.domain} ${geo.title} (${geo.verificationTier}, exec=false)`,
    plane: 'P3_INTELLIGENCE',
  });
  runtime.persistServerState();
  return { duplicateSuppressed: false, record: geo };
}
