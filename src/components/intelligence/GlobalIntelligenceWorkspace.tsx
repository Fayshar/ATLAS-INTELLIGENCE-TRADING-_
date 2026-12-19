import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Database,
  Globe2,
  Layers,
  Lock,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  GLOBAL_INTELLIGENCE_HARD_LOCKS,
  PIPELINE_STAGES_11,
  SIX_LAYER_CLEAN_ARCHITECTURE,
  computeCentralBankDivergenceMatrix,
  createInitialGlobalIntelligenceState,
  evaluateCrossAssetIntelligence,
  evaluateExnessBrokerIntelligence,
  type ArchitectureLayerSpec,
  type CentralBankDivergenceFinding,
  type CentralBankSnapshot,
  type ControlledPipelineRunRecord,
  type CrossAssetIntelligenceReport,
  type EpistemicInformationClass,
  type ExnessBrokerIntelligenceReport,
  type GeopoliticalRiskRecord,
  type GlobalMacroEventRecord,
  type GovernanceHardLockSnapshot,
} from '../../domain/globalIntelligenceEngine.ts';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';

export interface GlobalIntelligenceOverviewPayload {
  architecture: readonly ArchitectureLayerSpec[];
  pipelineStages: readonly string[];
  centralBanks: CentralBankSnapshot[];
  macroEvents: GlobalMacroEventRecord[];
  divergence: CentralBankDivergenceFinding[];
  crossAsset: CrossAssetIntelligenceReport;
  geopoliticalEvents: GeopoliticalRiskRecord[];
  exnessIntelligence: ExnessBrokerIntelligenceReport;
  recentPipelineRuns: ControlledPipelineRunRecord[];
  dataInfrastructure: {
    totalPersistedEvidenceCount: number;
    dedupKeysTracked: number;
    immutableObservationsEnforced: boolean;
    lastEvaluatedAtIso: string;
    externalAiStatus: string;
  };
  governance: GovernanceHardLockSnapshot & {
    liveTradingEnvValue: boolean;
    riskGuardianState: string;
    openReconciliationDrift: number;
  };
}

function buildLocalFallbackOverview(): GlobalIntelligenceOverviewPayload {
  const seed = createInitialGlobalIntelligenceState();
  return {
    architecture: SIX_LAYER_CLEAN_ARCHITECTURE,
    pipelineStages: PIPELINE_STAGES_11,
    centralBanks: seed.centralBanks,
    macroEvents: seed.macroEvents,
    divergence: computeCentralBankDivergenceMatrix(seed.centralBanks),
    crossAsset: evaluateCrossAssetIntelligence(),
    geopoliticalEvents: seed.geopoliticalEvents,
    exnessIntelligence: evaluateExnessBrokerIntelligence(),
    recentPipelineRuns: seed.pipelineRuns,
    dataInfrastructure: {
      totalPersistedEvidenceCount:
        seed.macroEvents.length + seed.geopoliticalEvents.length + seed.pipelineRuns.length,
      dedupKeysTracked: seed.processedDedupKeys.length,
      immutableObservationsEnforced: true,
      lastEvaluatedAtIso: seed.lastEvaluatedAtIso ?? new Date().toISOString(),
      externalAiStatus: 'OFFLINE_DETERMINISTIC_CORE_ACTIVE',
    },
    governance: {
      ...GLOBAL_INTELLIGENCE_HARD_LOCKS,
      liveTradingEnvValue: false,
      riskGuardianState: 'ARMED',
      openReconciliationDrift: 0,
    },
  };
}

function epistemicMeta(epistemicClass: EpistemicInformationClass): {
  label: string;
  className: string;
} {
  switch (epistemicClass) {
    case 'VERIFIED_OFFICIAL':
      return {
        label: 'Verified Official',
        className:
          'text-emerald-700 dark:text-emerald-300 border-emerald-600/35 bg-emerald-500/10',
      };
    case 'DETERMINISTIC_CALCULATION':
      return {
        label: 'Calculated',
        className:
          'text-blue-700 dark:text-blue-300 border-blue-500/40 bg-blue-500/10',
      };
    case 'CORROBORATED_REPORTING':
      return {
        label: 'Corroborated',
        className:
          'text-slate-700 dark:text-slate-200 border-slate-500/40 bg-slate-500/10',
      };
    case 'AI_INTERPRETATION':
      return {
        label: 'AI Interpretation',
        className:
          'text-blue-800 dark:text-blue-200 border-blue-600/45 bg-blue-500/15',
      };
    case 'UNVERIFIED_UNRESOLVED':
    default:
      return {
        label: 'Unverified / Unresolved',
        className:
          'text-rose-700 dark:text-rose-300 border-rose-500/40 bg-rose-500/10',
      };
  }
}

export const ExnessConditionMonitorCard: React.FC<{
  report?: ExnessBrokerIntelligenceReport;
}> = ({ report }) => {
  const data = useMemo(() => report ?? evaluateExnessBrokerIntelligence(), [report]);
  const statusTone =
    data.conditionsSummary.status === 'NOMINAL_SHADOW'
      ? 'text-emerald-700 dark:text-emerald-300 border-emerald-600/35 bg-emerald-500/10'
      : data.conditionsSummary.status === 'SPREAD_DRIFT_WARNING'
      ? 'text-blue-700 dark:text-blue-300 border-blue-500/40 bg-blue-500/10'
      : 'text-rose-700 dark:text-rose-300 border-rose-500/40 bg-rose-500/10';

  return (
    <section
      aria-label="Exness Priority #1 Broker Intelligence"
      className="atlas-glass-panel rounded-xl p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/60 pb-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Exness Broker Intelligence (Priority #1)</span>
          </div>
          <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
            {data.legalEntityMonitor.entityLabel} · {data.platformAndApiStatus.terminalProtocol}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          <span className={`px-2 py-0.5 rounded border ${statusTone}`}>
            {data.conditionsSummary.status}
          </span>
          <span className="px-2 py-0.5 rounded border border-emerald-600/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            {data.executionMode}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-2 text-xs font-mono tabular-nums">
        <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
          <div className="text-[10px] text-slate-500">Quality Score</div>
          <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
            {data.conditionsSummary.executionQualityScore}/100
          </div>
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
          <div className="text-[10px] text-slate-500">Obs/Adv Spread</div>
          <div
            className={`text-sm font-bold ${
              data.conditionsSummary.spreadAnomalyDetected
                ? 'text-blue-700 dark:text-blue-300'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {data.conditionsSummary.avgSpreadSlippageRatio}x
          </div>
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
          <div className="text-[10px] text-slate-500">Median Latency</div>
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {data.conditionsSummary.medianLatencyMs} ms
          </div>
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
          <div className="text-[10px] text-slate-500">Requote Rate</div>
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {data.conditionsSummary.requoteRatePct}%
          </div>
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
          <div className="text-[10px] text-slate-500">Reject Rate</div>
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {data.conditionsSummary.rejectionRatePct}%
          </div>
        </div>
        <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
          <div className="text-[10px] text-slate-500">Platform Uptime</div>
          <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
            {data.platformAndApiStatus.platformAvailabilityPct}%
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-[11px] font-mono tabular-nums">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-700/60 text-slate-500">
              <th className="py-2.5 pr-3 whitespace-nowrap">Instrument</th>
              <th className="py-2.5 pr-3 whitespace-nowrap">MT5 Symbol</th>
              <th className="py-2.5 pr-3 text-right whitespace-nowrap">Advertised</th>
              <th className="py-2.5 pr-3 text-right whitespace-nowrap">Observed</th>
              <th className="py-2.5 pr-3 text-right whitespace-nowrap">Drift</th>
              <th className="py-2.5 pr-3 text-right whitespace-nowrap">Comm / Lot</th>
              <th className="py-2.5 text-right whitespace-nowrap">Swap (L/S)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-300/40 dark:divide-slate-800">
            {data.instrumentConditions.map((row) => (
              <tr key={row.spec.atlasSymbol}>
                <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                  {row.spec.atlasSymbol}
                </td>
                <td className="py-2.5 pr-3 text-slate-500">{row.spec.mt5Symbol}</td>
                <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-400">
                  {row.spec.typicalSpreadPips}p
                </td>
                <td className="py-2.5 pr-3 text-right text-slate-900 dark:text-slate-100">
                  {row.observedSpreadPips}p
                </td>
                <td
                  className={`py-2.5 pr-3 text-right ${
                    row.spreadExpansionPct >= 50
                      ? 'text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {row.spreadExpansionPct >= 0 ? '+' : ''}
                  {row.spreadExpansionPct}%
                </td>
                <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-400">
                  ${row.spec.commissionPerLotUsd.toFixed(2)}
                </td>
                <td className="py-2.5 text-right text-slate-600 dark:text-slate-400">
                  {row.spec.swapLongPoints}/{row.spec.swapShortPoints}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] font-mono text-slate-600 dark:text-slate-400">
        <span>
          Advertised conditions never assumed equal to actual fills · Broker-neutral slots:{' '}
          {data.neutralPeerSlots.map((p) => p.brokerId).join(', ')}
        </span>
        <span className="text-blue-700 dark:text-blue-300">
          Live credentials deferred · Read-only/shadow only
        </span>
      </div>
    </section>
  );
};

interface GlobalIntelligenceWorkspaceProps {
  initialData?: GlobalIntelligenceOverviewPayload;
}

export const GlobalIntelligenceWorkspace: React.FC<GlobalIntelligenceWorkspaceProps> = ({
  initialData,
}) => {
  const [payload, setPayload] = useState<GlobalIntelligenceOverviewPayload>(
    () => initialData ?? buildLocalFallbackOverview()
  );
  const [loading, setLoading] = useState(false);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await authorizedFetch('/api/global-intelligence/overview');
      const json = await safeParseJson<GlobalIntelligenceOverviewPayload & { success?: boolean }>(
        res
      );
      if (res.ok && json?.architecture && json?.centralBanks) {
        setPayload(json);
      }
    } catch {
      // Deterministic offline fallback remains active
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialData) {
      void loadOverview();
    }
  }, [initialData]);

  const latestRun = payload.recentPipelineRuns[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Header & Epistemic Legend (Golden / Army-Green / Slate Identity) */}
      <div className="atlas-glass-panel-glow rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 atlas-display-title text-base sm:text-lg text-slate-900 dark:text-slate-50">
              <Globe2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Global Intelligence, Macro Divergence &amp; 6-Layer Architecture</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Integrated research operating layer inside existing ATLAS workspaces — deterministic core remains active even when external AI services are offline.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-lg border border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-200 hover:bg-blue-500/20 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh Telemetry'}</span>
          </button>
        </div>

        {/* Epistemic Visual Separation Legend */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700/60 text-[10px] font-mono">
          <span className="text-slate-500 mr-1">Epistemic Separation:</span>
          {(['VERIFIED_OFFICIAL', 'DETERMINISTIC_CALCULATION', 'AI_INTERPRETATION', 'UNVERIFIED_UNRESOLVED'] as EpistemicInformationClass[]).map(
            (cls) => {
              const meta = epistemicMeta(cls);
              return (
                <span key={cls} className={`px-2 py-0.5 rounded border ${meta.className}`}>
                  {meta.label}
                </span>
              );
            }
          )}
          <span className="ml-auto inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
            <Lock className="w-3 h-3" />
            <span>{payload.governance.lockLabel}</span>
          </span>
        </div>
      </div>

      {/* 6-Layer Clean Architecture Blueprint (from reference diagram) */}
      <section className="atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 atlas-section-title text-slate-900 dark:text-slate-50">
            <Layers className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>6-Layer Clean Architecture Map</span>
          </div>
          <span className="text-[10px] font-mono text-slate-500">
            Evidence Vault · Durable Ledger · Time-Series Store · Pure Zero-I/O Core
          </span>
        </div>

        <div className="space-y-2.5">
          {payload.architecture.map((layer, idx) => (
            <React.Fragment key={layer.layerKey}>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700/60 bg-white/80 dark:bg-[#0f1520]/75 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {layer.order}. {layer.title}
                  </div>
                  <div className="text-[10px] font-mono text-blue-700 dark:text-blue-300">
                    {layer.purityConstraint}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-2.5">
                  {layer.nodes.map((node) => (
                    <div
                      key={node.id}
                      className="rounded-lg border border-emerald-700/25 dark:border-emerald-600/30 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2"
                    >
                      <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                        {node.label}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 leading-snug mt-0.5">
                        {node.role}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {idx < payload.architecture.length - 1 && (
                <div className="flex justify-center text-slate-400 dark:text-slate-600">
                  <ArrowDown className="w-3.5 h-3.5" />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </section>

      {/* Global Macro Intelligence & Central-Bank Divergence Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="atlas-glass-panel rounded-xl p-5 sm:p-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="atlas-section-title text-slate-900 dark:text-slate-50">
              Global Central Banks ({payload.centralBanks.length} Covered)
            </h3>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-emerald-600/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              Verified Official Sources
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/60 text-slate-500">
                  <th className="py-2.5 pr-2 whitespace-nowrap">Bank</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">Policy</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">Real</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">CPI</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">10Y</th>
                  <th className="py-2.5 pr-2 whitespace-nowrap">Stance</th>
                  <th className="py-2.5 whitespace-nowrap">FX</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/40 dark:divide-slate-800">
                {payload.centralBanks.map((bank) => (
                  <tr key={bank.code}>
                    <td className="py-2.5 pr-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {bank.code}
                      </span>{' '}
                      <span className="text-[10px] text-slate-500">{bank.name}</span>
                    </td>
                    <td className="py-2.5 pr-2 text-right text-slate-900 dark:text-slate-100">
                      {bank.policyRatePct.toFixed(2)}%
                    </td>
                    <td
                      className={`py-2.5 pr-2 text-right ${
                        bank.realRatePct >= 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {bank.realRatePct >= 0 ? '+' : ''}
                      {bank.realRatePct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 pr-2 text-right text-slate-600 dark:text-slate-400">
                      {bank.headlineInflationPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 pr-2 text-right text-slate-600 dark:text-slate-400">
                      {bank.govt10yYieldPct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 pr-2 text-[10px] text-blue-700 dark:text-blue-300">
                      {bank.stance.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 text-slate-600 dark:text-slate-400">{bank.fxPairVsUsd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="atlas-glass-panel rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Central-Bank Divergence Engine
              </h3>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-blue-500/40 bg-blue-500/10 text-blue-800 dark:text-blue-200">
              Research Only · No Auto-Orders
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/60 text-slate-500">
                  <th className="py-2.5 pr-2 whitespace-nowrap">Pair</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">Policy Δ</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">Path Δ</th>
                  <th className="py-2.5 pr-2 text-right whitespace-nowrap">Real Δ</th>
                  <th className="py-2.5 text-right whitespace-nowrap">Sensitivity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/40 dark:divide-slate-800">
                {payload.divergence.map((d) => (
                  <tr key={d.pairId}>
                    <td className="py-2.5 pr-2 font-semibold text-slate-900 dark:text-slate-100">
                      {d.fxPair}
                      <div className="text-[9px] font-normal text-slate-500">
                        {d.baseBank} vs {d.quoteBank}
                      </div>
                    </td>
                    <td className="py-2.5 pr-2 text-right text-slate-700 dark:text-slate-300">
                      {d.policyRateDiffBps >= 0 ? '+' : ''}
                      {d.policyRateDiffBps} bp
                    </td>
                    <td className="py-2.5 pr-2 text-right text-slate-700 dark:text-slate-300">
                      {d.expectedPathDiffBps >= 0 ? '+' : ''}
                      {d.expectedPathDiffBps} bp
                    </td>
                    <td className="py-2.5 pr-2 text-right text-blue-700 dark:text-blue-300">
                      {d.realRateDiffPct >= 0 ? '+' : ''}
                      {d.realRateDiffPct}pp
                    </td>
                    <td className="py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-300">
                      {d.currencySensitivityScore >= 0 ? '+' : ''}
                      {d.currencySensitivityScore.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Dynamic Cross-Asset Regime Engine & Geopolitical/Commodity Risk */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="atlas-glass-panel rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cross-Asset Regime Engine ({payload.crossAsset.activeRegime})
            </h3>
            <span className="text-[10px] font-mono text-blue-700 dark:text-blue-300">
              Dynamic · Never Static Correlations
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
              <div className="text-[10px] text-slate-500">USD Proxy</div>
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {payload.crossAsset.usdStrengthIndexProxy}
              </div>
            </div>
            <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
              <div className="text-[10px] text-slate-500">Liquidity Stress</div>
              <div className="font-bold text-blue-700 dark:text-blue-300">
                {payload.crossAsset.liquidityStressScore}/100
              </div>
            </div>
            <div className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70">
              <div className="text-[10px] text-slate-500">Breakdowns</div>
              <div
                className={`font-bold ${
                  payload.crossAsset.correlationBreakdownsCount > 0
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {payload.crossAsset.correlationBreakdownsCount}
              </div>
            </div>
          </div>
          <div className="space-y-2">
            {payload.crossAsset.relationships.map((rel) => (
              <div
                key={rel.modelId}
                className="p-2.5 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70 text-[11px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {rel.label}
                  </span>
                  <span className="font-mono tabular-nums text-[10px]">
                    Base {rel.historicalBaselineCorr} → Obs{' '}
                    <strong
                      className={
                        rel.breakdownDetected
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }
                    >
                      {rel.rollingObservedCorr}
                    </strong>
                  </span>
                </div>
                <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                  {rel.currentInterpretation}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="atlas-glass-panel rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Geopolitical &amp; Commodity Risk
              </h3>
            </div>
            <span className="text-[10px] font-mono text-rose-700 dark:text-rose-300">
              Unverified headlines cannot execute
            </span>
          </div>
          <div className="space-y-2">
            {payload.geopoliticalEvents.map((ev) => {
              const meta = epistemicMeta(ev.epistemicClass);
              return (
                <div
                  key={ev.recordId}
                  className="p-2.5 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70 space-y-1 text-[11px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {ev.title}
                    </span>
                    <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {ev.domain} · {ev.region} · Source: {ev.sourceName}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400">
                    Prior Influence:{' '}
                    <strong>{ev.canInfluenceResearchPrior ? 'Permitted (research)' : 'Blocked'}</strong> ·
                    Autonomous Execution: <strong>BLOCKED</strong>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 11-Stage Controlled Intelligence Event Pipeline & Independent Research Critic */}
      <section className="atlas-glass-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              11-Stage Controlled Intelligence Event Pipeline &amp; Independent Critic
            </h3>
          </div>
          <span className="text-[10px] font-mono text-slate-500">
            Evidence Records: {payload.dataInfrastructure.totalPersistedEvidenceCount} · Dedup Keys:{' '}
            {payload.dataInfrastructure.dedupKeysTracked} · AI Status:{' '}
            {payload.dataInfrastructure.externalAiStatus}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-2 text-[10px] font-mono">
          {(latestRun?.stages ?? []).map((st) => (
            <div
              key={st.stage}
              className="p-2 rounded border border-slate-200 dark:border-slate-700/60 bg-white/75 dark:bg-[#0f1520]/70 space-y-1"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">#{st.stageOrder}</span>
                {st.status === 'PASSED' ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                )}
              </div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {st.stage.replace(/_/g, ' ')}
              </div>
              <div className="text-[9px] text-slate-500 truncate">{st.auditHash}</div>
            </div>
          ))}
        </div>

        {latestRun && (
          <div className="p-3 rounded-lg border border-blue-500/30 bg-blue-500/5 text-[11px] space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <strong className="text-slate-900 dark:text-slate-100">
                Latest Critic Audit: {latestRun.criticReview.hypothesisTitle}
              </strong>
              <span className="text-blue-800 dark:text-blue-200">
                Verdict: {latestRun.criticReview.verdict} · GPT Self-Approval BLOCKED
              </span>
            </div>
            <ul className="list-disc list-inside text-slate-600 dark:text-slate-400 space-y-0.5">
              {latestRun.criticReview.challengesRaised.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Exness Broker Intelligence Embedded */}
      <ExnessConditionMonitorCard report={payload.exnessIntelligence} />
    </div>
  );
};
