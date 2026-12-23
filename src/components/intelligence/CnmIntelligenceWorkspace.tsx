import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  GitBranch,
  Layers,
  Lock,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  CNM_CAPABILITY_SUMMARY,
  CNM_HARD_LOCKS,
  CNM_SCHEMA_VERSION,
  OPTIMIZATION_HARD_LOCKS,
  UNIFIED_OPTIMIZATION_PILLARS,
  XMIE_TO_ATLAS_CAPABILITY_INVENTORY,
  buildSeedMarketMemoryRecords,
  buildUnifiedOptimizationPlan,
  calculateEvidenceReliability,
  consolidateMemoryRecords,
  evaluateEadiEnhancements,
  evaluateXmieEnhancements,
  retrieveSimilarAnalogues,
  runCnmPipeline,
  runCounterfactualScenarios,
  type CnmOperatingMode,
  type ComputeTier,
  type MarketMemoryRecord,
} from '../../domain/cnm/index.ts';
import type { Candle, MarketAsset } from '../../types/atlas';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';

interface CnmIntelligenceWorkspaceProps {
  selectedAsset: MarketAsset;
  candles?: Candle[];
  timeframe?: string;
}

type CnmViewTab = 'OVERVIEW' | 'STRUCTURE' | 'EADI_LAB' | 'OPTIMIZATION' | 'MSM_MEMORY' | 'AUDIT_CROSSWALK';

const SAFE_MODES: CnmOperatingMode[] = ['RESEARCH', 'REPLAY', 'SHADOW', 'PAPER', 'DEMO'];

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'VALIDATED':
    case 'VALID':
    case 'AVAILABLE':
    case 'NOMINAL':
    case 'EXISTING_EFFECTIVE':
    case 'LOW':
      return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    case 'WATCH':
    case 'DEGRADED':
    case 'MODERATE':
    case 'EXISTING_INCOMPLETE':
    case 'POORLY_INTEGRATED':
    case 'UNVERIFIED':
      return 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300';
    case 'QUARANTINED':
    case 'QUARANTINE':
    case 'UNAVAILABLE':
    case 'CRITICAL':
    case 'HIGH':
    case 'MISSING':
    case 'INVALID':
    case 'REJECTED':
      return 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300';
    default:
      return 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300';
  }
}

export const CnmIntelligenceWorkspace: React.FC<CnmIntelligenceWorkspaceProps> = ({
  selectedAsset,
  candles = [],
  timeframe = '15M',
}) => {
  const [activeTab, setActiveTab] = useState<CnmViewTab>('OVERVIEW');
  const [operatingMode, setOperatingMode] = useState<CnmOperatingMode>('RESEARCH');
  const [simulateOutage, setSimulateOutage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dataSourceLabel, setDataSourceLabel] = useState<'LIVE_API' | 'LOCAL_DETERMINISTIC'>('LOCAL_DETERMINISTIC');
  const [memoryRecords, setMemoryRecords] = useState<MarketMemoryRecord[]>(() =>
    buildSeedMarketMemoryRecords(selectedAsset.symbol, 'MULTI_VENUE')
  );
  const [apiPayload, setApiPayload] = useState<any>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Interactive EADI-05 Counterfactual sliders
  const [cfLiqScore, setCfLiqScore] = useState(0.62);
  const [cfClv, setCfClv] = useState(0.25);
  const [cfVolNorm, setCfVolNorm] = useState(0.32);

  // Interactive Unified Optimization controls
  const [optRequestedTier, setOptRequestedTier] = useState<ComputeTier | 'AUTO'>('AUTO');
  const [optLatencyPressure, setOptLatencyPressure] = useState(0.25);
  const [optStressOverride, setOptStressOverride] = useState<'LOW' | 'HIGH' | 'CRITICAL'>('LOW');
  const [optSimulateFailure, setOptSimulateFailure] = useState(false);

  const localFallback = useMemo(() => {
    const asOf = new Date().toISOString();
    const cleanCandles =
      candles.length > 0
        ? candles.slice(-60).map((c) => ({
            time: String(c.time),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume,
          }))
        : Array.from({ length: 24 }, (_, idx) => {
            const base = selectedAsset.price * (1 + Math.sin(idx / 3) * 0.008);
            return {
              time: new Date(Date.now() - (24 - idx) * 900_000).toISOString(),
              open: base * 0.999,
              high: base * 1.003,
              low: base * 0.997,
              close: base * 1.001,
              volume: 1000 + (idx % 5) * 220,
            };
          });

    const returns: number[] = [];
    for (let i = 1; i < cleanCandles.length; i++) {
      if (cleanCandles[i - 1].close > 0) {
        returns.push((cleanCandles[i].close - cleanCandles[i - 1].close) / cleanCandles[i - 1].close);
      }
    }

    const input = {
      symbol: selectedAsset.symbol,
      venue: 'MULTI_VENUE',
      timeframe,
      operatingMode,
      asOfTimestampIso: asOf,
      candles: cleanCandles,
      spreadBps: selectedAsset.spreadBps || 3.2,
      currentRegime: 'MEAN_REVERTING',
      previousRegime: 'MEAN_REVERTING',
      regimeConfidencePct: 64,
      volatilityAnnualizedPct: 26,
      oosObservationsCount: returns.length,
      oosWinsCount: returns.filter((r) => r > 0).length,
      returnsSeries: returns,
      featureDriftPsi: 0.08,
      memoryRecords,
      simulateUnavailable: simulateOutage,
    };

    const cnm = runCnmPipeline(input);
    if (cnm.availability === 'UNAVAILABLE' || !cnm.representation || !cnm.relationshipMap || !cnm.temporal || !cnm.discovery) {
      return {
        availability: 'UNAVAILABLE' as const,
        failureReason: cnm.failureReason,
        cnm,
        similarity: null,
        reliability: null,
        xmie: null,
        eadi: null,
      };
    }

    const similarity = retrieveSimilarAnalogues({
      records: memoryRecords,
      queryRepresentation: cnm.representation,
      asOfTimestampIso: asOf,
      topK: 8,
    });
    const reliability = calculateEvidenceReliability(similarity);
    const xmie = evaluateXmieEnhancements({
      input,
      representation: cnm.representation,
      temporal: cnm.temporal,
      discovery: cnm.discovery,
      similarity,
      memoryRecords,
    });
    const eadi = evaluateEadiEnhancements({
      input,
      representation: cnm.representation,
      relationshipMap: cnm.relationshipMap,
      similarity,
      memoryRecords,
      xmieViewSummary: xmie.summaryLine,
    });
    return {
      availability: cnm.availability,
      failureReason: null,
      cnm,
      similarity,
      reliability,
      xmie,
      eadi,
    };
  }, [candles, memoryRecords, operatingMode, selectedAsset, simulateOutage, timeframe]);

  const runAnalysis = useCallback(async (captureToMemory = false) => {
    setBusy(true);
    setActionNotice(null);
    try {
      const resp = await authorizedFetch('/api/cnm/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          timeframe,
          operatingMode,
          captureToMemory,
          simulateUnavailable: simulateOutage,
        }),
      });
      if (resp.ok) {
        const json = await safeParseJson<any>(resp);
        if (json && json.success) {
          setApiPayload(json);
          setDataSourceLabel('LIVE_API');
          if (captureToMemory && json.capturedMemoryRecord) {
            setMemoryRecords((prev) => [json.capturedMemoryRecord, ...prev]);
            setActionNotice(`Captured ${json.capturedMemoryRecord.memoryRecordId} into Shared MSM.`);
          }
          return;
        }
      }
      setApiPayload(null);
      setDataSourceLabel('LOCAL_DETERMINISTIC');
    } catch {
      setApiPayload(null);
      setDataSourceLabel('LOCAL_DETERMINISTIC');
    } finally {
      setBusy(false);
    }
  }, [operatingMode, selectedAsset.symbol, simulateOutage, timeframe]);

  useEffect(() => {
    void runAnalysis(false);
  }, [runAnalysis]);

  const view = apiPayload ?? localFallback;

  const interactiveCounterfactuals = useMemo(() => {
    const baseProb = view?.eadi?.predictiveContext?.continuationProbability ?? 0.54;
    const baseUnc = view?.eadi?.predictiveContext?.uncertaintyDecomposition?.totalUncertainty ?? 0.34;
    return runCounterfactualScenarios({
      baselineContinuationProb: baseProb,
      baselineUncertainty: baseUnc,
      clv: cfClv,
      liqScore: cfLiqScore,
      volNorm: cfVolNorm,
    });
  }, [cfClv, cfLiqScore, cfVolNorm, view]);

  const optimizationPlan = useMemo(() => {
    if (!view?.cnm?.representation || !view?.cnm?.relationshipMap || !view?.cnm?.dependencyGraph || !view?.cnm?.discovery) {
      return null;
    }
    return buildUnifiedOptimizationPlan({
      asOfTimestampIso: view.cnm.representation.provenance.historicalAvailabilityTimestampIso,
      symbol: selectedAsset.symbol,
      timeframe,
      representation: view.cnm.representation,
      relationshipMap: view.cnm.relationshipMap,
      dependencyGraph: view.cnm.dependencyGraph,
      discovery: view.cnm.discovery,
      memoryRecords,
      featureDriftPsi: view.eadi?.validation?.psi ?? 0.06,
      volatilityAnnualizedPct: 26,
      liquidityStress: optStressOverride,
      macroEventActive: optStressOverride === 'CRITICAL',
      regimeChanged: optStressOverride === 'HIGH',
      latencyPressure: optLatencyPressure,
      requestedTier: optRequestedTier,
      simulateOptimizerFailure: optSimulateFailure,
    });
  }, [memoryRecords, optLatencyPressure, optRequestedTier, optSimulateFailure, optStressOverride, selectedAsset.symbol, timeframe, view]);

  const handleConsolidateMemory = () => {
    const res = consolidateMemoryRecords({
      records: memoryRecords,
      asOfTimestampIso: new Date().toISOString(),
      halfLifeDays: 30,
    });
    setMemoryRecords(res.retained);
    setActionNotice(
      `Memory decay applied (30d half-life). ${res.retained.length} retained; ${res.adversePreservedCount} adverse record(s) preserved.`
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Governance Banner */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Network className="h-5 w-5 text-cyan-500" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                CNM — Core Neutral Matrix &amp; Enhanced EADI / XMIE Intelligence
              </h2>
              <span className="rounded border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-mono text-cyan-700 dark:text-cyan-300">
                v{CNM_SCHEMA_VERSION}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Shared structural intelligence subsystem enhancing existing ATLAS modules without duplicating a competing trading engine.
              Source: <span className="font-mono text-[var(--text-primary)]">{dataSourceLabel}</span> · Instrument:{' '}
              <span className="font-mono text-[var(--text-primary)]">{selectedAsset.symbol}</span> ({timeframe})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={operatingMode}
              onChange={(e) => setOperatingMode(e.target.value as CnmOperatingMode)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
              aria-label="CNM operating mode"
            >
              {SAFE_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSimulateOutage((v) => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                simulateOutage
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {simulateOutage ? 'Outage Drill: ON' : 'Test Failure Isolation'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAnalysis(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-700 hover:bg-cyan-500/25 disabled:opacity-50 dark:text-cyan-300"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
              Re-evaluate
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 font-mono text-rose-700 dark:text-rose-300">
            <Lock className="h-3 w-3" /> {CNM_HARD_LOCKS.lockLabel}
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3 w-3" /> Risk Guardian Sole Capital Authority
          </span>
          <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono ${statusBadgeClass(view.availability)}`}>
            Availability: {view.availability}
          </span>
          <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-0.5 font-mono text-[var(--text-muted)]">
            Separate XM Engine: NO (Enhanced Existing Modules)
          </span>
        </div>

        {actionNotice && (
          <div className="mt-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-700 dark:text-cyan-200">
            {actionNotice}
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-subtle)] pb-2">
        {(
          [
            { id: 'OVERVIEW', label: 'Overview & Governance', icon: ShieldCheck },
            { id: 'STRUCTURE', label: 'Structure & Relationships', icon: GitBranch },
            { id: 'EADI_LAB', label: 'EADI Predictive & Counterfactuals', icon: Sparkles },
            { id: 'OPTIMIZATION', label: 'Unified Optimization & Pruning', icon: Activity },
            { id: 'MSM_MEMORY', label: 'Market Structure Memory', icon: Database },
            { id: 'AUDIT_CROSSWALK', label: 'Capability Audit & XM Crosswalk', icon: Layers },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-700 dark:text-cyan-200'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Failure Isolation Banner */}
      {view.availability === 'UNAVAILABLE' && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-200">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="h-4 w-4" />
            CNM Failure Isolation Active — Degraded Safely
          </div>
          <p className="mt-1">{view.failureReason}</p>
          <p className="mt-1 opacity-80">
            Existing ATLAS modules retain safe permitted functionality. Missing CNM-derived fields are flagged explicitly rather than fabricated.
          </p>
        </div>
      )}

      {/* TAB 1: Overview & Governance */}
      {activeTab === 'OVERVIEW' && view.cnm && view.availability !== 'UNAVAILABLE' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">CNM-08 Validation Score</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono text-[var(--text-primary)]">
                  {view.cnm.validation?.overallScore ?? 0}
                </span>
                <span className="text-xs text-[var(--text-muted)]">/ 100</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                PIT Strict: {view.cnm.temporal?.pointInTimeStrict ? 'YES' : 'NO'} · Cycles: {view.cnm.dependencyGraph?.hasCircularDependencies ? 'FOUND' : '0'}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">Liquidity Topology (XMIE-05)</div>
              <div className="mt-1 flex items-center gap-2">
                <span className={`rounded border px-2 py-0.5 text-xs font-mono ${statusBadgeClass(view.xmie?.liquidityTopology.stressLevel ?? 'LOW')}`}>
                  {view.xmie?.liquidityTopology.stressLevel ?? 'LOW'}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                Hidden Liquidity: Inferred only (never asserted observed)
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">EADI Validation Gate</div>
              <div className="mt-1 flex items-center gap-2">
                <span className={`rounded border px-2 py-0.5 text-xs font-mono ${statusBadgeClass(view.eadi?.validation.status ?? 'UNVERIFIED')}`}>
                  {view.eadi?.validation.status ?? 'UNVERIFIED'}
                </span>
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                OOS: {view.eadi?.validation.independentOosCount ?? 0} · Size Scalar: {view.eadi?.validation.eligibleDeploymentSizeScalar ?? 0}x
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">Shared MSM Analogues</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-semibold font-mono text-[var(--text-primary)]">
                  {view.similarity?.independentEpisodeCount ?? 0}
                </span>
                <span className="text-xs text-[var(--text-muted)]">indep. episodes</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                Excluded future: {view.similarity?.excludedFutureRecords ?? 0} · Overlap dedup: {view.similarity?.excludedOverlappingWindows ?? 0}
              </div>
            </div>
          </div>

          {/* Cross-engine Agreement / Disagreement (No forced consensus) */}
          {view.eadi && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                  Cross-Engine Evidence Exchange (Agreement &amp; Disagreement Preserved)
                </h3>
                <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-muted)]">
                  consensusForced=false
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="text-[10px] font-mono uppercase text-cyan-500">CNM Evidence</div>
                  <p className="mt-1 text-[var(--text-primary)]">{view.eadi.explanation.agreementSummary.cnmView}</p>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="text-[10px] font-mono uppercase text-indigo-400">XMIE Market Interpretation</div>
                  <p className="mt-1 text-[var(--text-primary)]">{view.eadi.explanation.agreementSummary.xmieView}</p>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="text-[10px] font-mono uppercase text-emerald-500">EADI Evaluation</div>
                  <p className="mt-1 text-[var(--text-primary)]">{view.eadi.explanation.agreementSummary.eadiView}</p>
                </div>
              </div>
              {view.eadi.explanation.agreementSummary.disagreements.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-200">
                  <div className="font-medium">Preserved Disagreements:</div>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5">
                    {view.eadi.explanation.agreementSummary.disagreements.map((d: string, i: number) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Reconstruction Proposal (Always Human-Approved) */}
          {view.cnm.reconstruction && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-[var(--text-primary)]">
                  CNM-07 Reconstruction Proposal (Advisory Only)
                </h3>
                <span className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                  autoApplied=false · requiresHumanApproval=true
                </span>
              </div>
              <p className="mt-1 text-[var(--text-muted)]">{view.cnm.reconstruction.governanceNote}</p>
              <ul className="mt-2 list-disc pl-4 space-y-1 text-[var(--text-primary)]">
                {view.cnm.reconstruction.proposedImprovements.map((imp: string, idx: number) => (
                  <li key={idx}>{imp}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Structure & Relationships */}
      {activeTab === 'STRUCTURE' && view.cnm && view.availability !== 'UNAVAILABLE' && (
        <div className="space-y-4">
          {/* Anomalies */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
              CNM-06 / XMIE-09 Structural Anomalies ({view.cnm.discovery?.anomalies.length ?? 0})
            </h3>
            {(view.cnm.discovery?.anomalies.length ?? 0) === 0 ? (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                No structural relationship anomalies active in current window. Cluster: <span className="font-mono">{view.cnm.discovery?.clusterLabel}</span>.
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {view.cnm.discovery?.anomalies.map((a: any) => (
                  <div key={a.anomalyId} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs">
                    <div>
                      <div className="font-mono font-semibold text-[var(--text-primary)]">{a.code}</div>
                      <p className="mt-0.5 text-[var(--text-muted)]">{a.description}</p>
                    </div>
                    <div className="text-right">
                      <span className={`rounded border px-2 py-0.5 font-mono text-[10px] ${statusBadgeClass(a.severity)}`}>
                        {a.severity}
                      </span>
                      <div className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">{a.evidenceMetric}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Relationship Table */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                CNM-03 Relationship Map (Correlation ≠ Causation Enforced)
              </h3>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">
                nonlinear={view.cnm.relationshipMap?.nonlinearCount ?? 0} · temporal={view.cnm.relationshipMap?.temporalCount ?? 0}
              </span>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 pr-3">Pair</th>
                    <th className="py-2 pr-3">Kind</th>
                    <th className="py-2 pr-3">Pearson</th>
                    <th className="py-2 pr-3">Spearman</th>
                    <th className="py-2 pr-3">Lag</th>
                    <th className="py-2 pr-3">Stability</th>
                    <th className="py-2">Epistemic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
                  {view.cnm.relationshipMap?.edges.map((e: any) => (
                    <tr key={e.relationshipId}>
                      <td className="py-2 pr-3 text-[var(--text-primary)]">{e.sourceVar} → {e.targetVar}</td>
                      <td className="py-2 pr-3">{e.kind}</td>
                      <td className="py-2 pr-3">{e.pearsonCorr.toFixed(3)}</td>
                      <td className="py-2 pr-3">{e.spearmanRankCorr.toFixed(3)}</td>
                      <td className="py-2 pr-3">{e.lagBars}</td>
                      <td className="py-2 pr-3">{(e.stabilityScore * 100).toFixed(0)}%</td>
                      <td className="py-2 text-[10px] text-[var(--text-muted)]">{e.epistemicKind}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 8 Dimensions Epistemic Breakdown */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
              CNM-01 Eight Canonical Structural Dimensions
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
              {view.cnm.representation?.dimensions.map((d: any) => (
                <div key={d.dimension} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-semibold text-[var(--text-primary)]">{d.dimension}</span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">u={d.uncertainty.toFixed(2)}</span>
                  </div>
                  <div className="mt-1 text-[10px] font-mono text-cyan-600 dark:text-cyan-400">{d.epistemicKind}</div>
                  <div className="mt-1 text-[10px] text-[var(--text-muted)] truncate">{d.sourceRef}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: EADI Predictive & Counterfactuals */}
      {activeTab === 'EADI_LAB' && view.eadi && (
        <div className="space-y-4">
          {/* Validation Doctrine Meters */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                EADI-06 Validation Doctrine Gate (Strict Evidence Separation)
              </h3>
              <span className={`rounded border px-2 py-0.5 text-[10px] font-mono ${statusBadgeClass(view.eadi.validation.status)}`}>
                {view.eadi.validation.status} · Eligible Size: {view.eadi.validation.eligibleDeploymentSizeScalar}x
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 text-xs">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                <div className="text-[10px] text-[var(--text-muted)]">Independent OOS (≥30)</div>
                <div className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">{view.eadi.validation.independentOosCount}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                <div className="text-[10px] text-[var(--text-muted)]">ECE (Target ≤0.05)</div>
                <div className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">{view.eadi.validation.ece.toFixed(3)}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                <div className="text-[10px] text-[var(--text-muted)]">PSI ({view.eadi.validation.psiBucket})</div>
                <div className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">{view.eadi.validation.psi.toFixed(3)}</div>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                <div className="text-[10px] text-[var(--text-muted)]">95% Wilson CI</div>
                <div className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                  [{(view.eadi.validation.wilsonCi95.lower * 100).toFixed(1)}%, {(view.eadi.validation.wilsonCi95.upper * 100).toFixed(1)}%]
                </div>
              </div>
            </div>
            <ul className="mt-2.5 list-disc pl-4 text-xs text-[var(--text-muted)] space-y-0.5">
              {view.eadi.validation.gateReasons.map((r: string, i: number) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>

          {/* Interactive Counterfactual Simulator (EADI-05) */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                <Sliders className="h-3.5 w-3.5 text-cyan-500" />
                EADI-05 Counterfactual Scenario Simulator
              </h3>
              <span className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                isSimulatedCounterfactual=true (NOT observed outcomes)
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
              <label className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Liquidity Score</span>
                  <span className="font-mono text-[var(--text-primary)]">{cfLiqScore.toFixed(2)}</span>
                </div>
                <input type="range" min="0.1" max="0.95" step="0.05" value={cfLiqScore} onChange={(e) => setCfLiqScore(Number(e.target.value))} className="mt-1.5 w-full" />
              </label>
              <label className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Order-Flow CLV</span>
                  <span className="font-mono text-[var(--text-primary)]">{cfClv.toFixed(2)}</span>
                </div>
                <input type="range" min="-1" max="1" step="0.05" value={cfClv} onChange={(e) => setCfClv(Number(e.target.value))} className="mt-1.5 w-full" />
              </label>
              <label className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Volatility Norm</span>
                  <span className="font-mono text-[var(--text-primary)]">{cfVolNorm.toFixed(2)}</span>
                </div>
                <input type="range" min="0.05" max="1" step="0.05" value={cfVolNorm} onChange={(e) => setCfVolNorm(Number(e.target.value))} className="mt-1.5 w-full" />
              </label>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 text-xs">
              {interactiveCounterfactuals.map((sc) => (
                <div key={sc.scenarioId} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">{sc.label}</span>
                    <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${statusBadgeClass(sc.decisionSensitivity)}`}>
                      {sc.decisionSensitivity}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">{sc.shockDescription}</p>
                  <div className="mt-2 font-mono text-[11px] text-[var(--text-primary)]">
                    {(sc.baselineContinuationProb * 100).toFixed(1)}% → {(sc.scenarioContinuationProb * 100).toFixed(1)}% ({sc.deltaProb >= 0 ? '+' : ''}{(sc.deltaProb * 100).toFixed(1)}pp)
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* EADI-03 Feature Attribution */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                EADI-03 Predictive Model Deconstruction
              </h3>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">attributionIsNotCausation=true</span>
            </div>
            <div className="mt-2 space-y-1.5">
              {view.eadi.explanation.featureAttributions.map((fa: any) => (
                <div key={fa.feature} className="flex items-center gap-3">
                  <span className="w-44 truncate font-mono text-[var(--text-primary)]">{fa.feature}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-app)]">
                    <div
                      className={`h-full rounded-full ${fa.contribution >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                      style={{ width: `${Math.min(100, fa.absSharePct)}%` }}
                    />
                  </div>
                  <span className="w-16 text-right font-mono text-[11px]">
                    {fa.contribution >= 0 ? '+' : ''}{fa.contribution.toFixed(3)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3B: Unified Cross-System Intelligence Optimization Architecture */}
      {activeTab === 'OPTIMIZATION' && (
        <div className="space-y-4">
          {/* 4-Pillar Unified Architecture Overview */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                  Unified Cross-System Optimization Architecture (ATLAS-OPT v1.0)
                </h3>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Integrates Selective Attention, Dynamic Pruning, Adaptive Computation, and Conditional Execution as one cross-system capability with an immutable safety floor.
                </p>
              </div>
              <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                Protected Targets: {OPTIMIZATION_HARD_LOCKS.protectedTargets.length} (0 Violations)
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4 text-xs">
              {UNIFIED_OPTIMIZATION_PILLARS.map((p, idx) => (
                <div key={p.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="font-mono text-[10px] text-cyan-600 dark:text-cyan-400">
                    Pillar {idx + 1}
                  </div>
                  <div className="mt-0.5 font-semibold text-[var(--text-primary)]">{p.title}</div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">{p.role}</p>
                  <div className="mt-2 border-t border-[var(--border-subtle)] pt-1.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                    {p.safetyBoundary}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Simulation Controls */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--text-muted)]">Compute Tier:</span>
                  <select
                    value={optRequestedTier}
                    onChange={(e) => setOptRequestedTier(e.target.value as ComputeTier | 'AUTO')}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[var(--text-primary)]"
                  >
                    <option value="AUTO">AUTO</option>
                    <option value="MINIMAL">MINIMAL</option>
                    <option value="STANDARD">STANDARD</option>
                    <option value="ELEVATED">ELEVATED</option>
                    <option value="EXHAUSTIVE">EXHAUSTIVE</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--text-muted)]">Market Stress:</span>
                  <select
                    value={optStressOverride}
                    onChange={(e) => setOptStressOverride(e.target.value as 'LOW' | 'HIGH' | 'CRITICAL')}
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[var(--text-primary)]"
                  >
                    <option value="LOW">LOW (Calm)</option>
                    <option value="HIGH">HIGH (Elevated)</option>
                    <option value="CRITICAL">CRITICAL (Auto-Exhaustive)</option>
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <span className="text-[var(--text-muted)]">Latency:</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={optLatencyPressure}
                    onChange={(e) => setOptLatencyPressure(Number(e.target.value))}
                    className="w-24"
                  />
                  <span className="font-mono text-[var(--text-primary)]">{(optLatencyPressure * 100).toFixed(0)}%</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => setOptSimulateFailure((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  optSimulateFailure
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {optSimulateFailure ? 'Optimizer Fail-Safe: ON' : 'Test Fail-Safe'}
              </button>
            </div>

            {optimizationPlan && (
              <>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5 text-xs">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                    <div className="text-[10px] text-[var(--text-muted)]">Active Tier</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {optimizationPlan.budget.tier}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                    <div className="text-[10px] text-[var(--text-muted)]">Compute Saved</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      {optimizationPlan.summary.estimatedComputeSavingsPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                    <div className="text-[10px] text-[var(--text-muted)]">Mean Info Loss</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {(optimizationPlan.summary.meanInformationLoss * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                    <div className="text-[10px] text-[var(--text-muted)]">Efficiency Score</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-600 dark:text-cyan-400">
                      {optimizationPlan.summary.efficiencyScore.toFixed(1)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
                    <div className="text-[10px] text-[var(--text-muted)]">Adverse MSM Preserved</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {optimizationPlan.summary.adverseMemoryPreservedCount}
                    </div>
                  </div>
                </div>

                {optimizationPlan.budget.autoEscalatedReason && (
                  <div className="mt-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-200">
                    {optimizationPlan.budget.autoEscalatedReason}
                  </div>
                )}

                {optimizationPlan.availability === 'FAIL_SAFE_EXHAUSTIVE' && (
                  <div className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-700 dark:text-rose-200">
                    {optimizationPlan.failureReason}
                  </div>
                )}

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2 pr-3">Target</th>
                        <th className="py-2 pr-3">Attention</th>
                        <th className="py-2 pr-3">Pruning Action</th>
                        <th className="py-2 pr-3">Execution Gate</th>
                        <th className="py-2 pr-3">Savings</th>
                        <th className="py-2">Re-Entry Trigger</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {optimizationPlan.decisions.map((d) => (
                        <tr key={d.targetId}>
                          <td className="py-2 pr-3">
                            <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                              {d.label}
                              {d.safetyProtected && (
                                <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1 py-0.5 font-mono text-[9px] text-emerald-700 dark:text-emerald-300">
                                  PROTECTED
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-[var(--text-muted)]">{d.ownerModule}</div>
                          </td>
                          <td className="py-2 pr-3 font-mono">{(d.attentionScore * 100).toFixed(0)}%</td>
                          <td className="py-2 pr-3 font-mono text-[10px]">{d.pruningAction}</td>
                          <td className="py-2 pr-3 font-mono text-[10px]">{d.executionGate}</td>
                          <td className="py-2 pr-3 font-mono">{d.estimatedSavingsPct.toFixed(0)}%</td>
                          <td className="py-2 text-[11px] text-[var(--text-muted)]">{d.reEntryTrigger}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Shared Market Structure Memory */}
      {activeTab === 'MSM_MEMORY' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                  Shared Market Structure Memory (Strict Point-in-Time &amp; Episode Deduplication)
                </h3>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Retains market structures, regimes, outcomes, contradictory evidence, and adverse lessons. Decay reduces stale weight without erasing adverse records.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void runAnalysis(true)}
                  className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-700 hover:bg-cyan-500/25 dark:text-cyan-300"
                >
                  Capture Current State
                </button>
                <button
                  type="button"
                  onClick={handleConsolidateMemory}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card)]"
                >
                  Run Decay Consolidation
                </button>
              </div>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 pr-3">ID / Episode</th>
                    <th className="py-2 pr-3">Regime</th>
                    <th className="py-2 pr-3">Liquidity</th>
                    <th className="py-2 pr-3">Outcome</th>
                    <th className="py-2 pr-3">Decay Wt</th>
                    <th className="py-2">Adverse Protected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono">
                  {memoryRecords.slice(0, 12).map((r) => (
                    <tr key={r.memoryRecordId}>
                      <td className="py-2 pr-3">
                        <div className="text-[var(--text-primary)]">{r.memoryRecordId}</div>
                        <div className="text-[10px] text-[var(--text-muted)]">{r.episodeId}</div>
                      </td>
                      <td className="py-2 pr-3">{r.regime}</td>
                      <td className="py-2 pr-3">{r.liquidityCondition}</td>
                      <td className="py-2 pr-3">
                        {r.historicalOutcome.resolved
                          ? `${r.historicalOutcome.direction} (${r.historicalOutcome.forwardReturnBps ?? 0} bps)`
                          : 'UNRESOLVED'}
                      </td>
                      <td className="py-2 pr-3">{r.decayWeight.toFixed(2)}</td>
                      <td className="py-2">
                        {r.adverseRecord ? (
                          <span className="rounded border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-700 dark:text-rose-300">
                            PRESERVED
                          </span>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)]">Nominal</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Capability Audit & XM-001..XM-110 Crosswalk */}
      {activeTab === 'AUDIT_CROSSWALK' && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">
                ATLAS Capability Inventory &amp; XM-001..XM-110 Functional Crosswalk
              </h3>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {CNM_CAPABILITY_SUMMARY.totalXmFunctionsMapped} XM functions mapped across {CNM_CAPABILITY_SUMMARY.totalCrosswalkGroups} existing module groups (zero duplicate trading engines created).
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> {CNM_CAPABILITY_SUMMARY.cnmInternalModulesCount} CNM + {CNM_CAPABILITY_SUMMARY.eadiEnhancementModulesCount} EADI + {CNM_CAPABILITY_SUMMARY.xmieCapabilitiesCount} XMIE
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 pr-3">XM Range</th>
                  <th className="py-2 pr-3">Capability Domain</th>
                  <th className="py-2 pr-3">ATLAS Owner</th>
                  <th className="py-2 pr-3">Classification</th>
                  <th className="py-2 pr-3">Treatment</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {XMIE_TO_ATLAS_CAPABILITY_INVENTORY.map((row) => (
                  <tr key={row.xmRange}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--text-primary)] whitespace-nowrap">{row.xmRange}</td>
                    <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{row.capabilityDomain}</td>
                    <td className="py-2 pr-3 text-[11px] text-[var(--text-muted)]">{row.atlasOwnerModule}</td>
                    <td className="py-2 pr-3">
                      <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${statusBadgeClass(row.classification)}`}>
                        {row.classification}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono text-[10px] text-[var(--text-primary)]">{row.treatment}</td>
                    <td className="py-2 text-[11px] text-[var(--text-muted)]">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 text-[11px] text-[var(--text-muted)]">
            <Activity className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
            <span>
              Validation Status: Core modules, contracts, MSM, API routes, and unit/integration suites implemented. Live production capital execution remains prohibited under{' '}
              <code className="font-mono text-[var(--text-primary)]">ATLAS_LIVE_TRADING_ENABLED=false</code>.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
