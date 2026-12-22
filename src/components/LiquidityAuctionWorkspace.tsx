import React, { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Database,
  EyeOff,
  FlaskConical,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { MarketAsset } from '../types/atlas';
import type { AlaiLiquidityAuctionAnalysis } from '../domain/alaiIntelligence';
import type { IbfiAnalysisSnapshot } from '../domain/ibfiIntelligence';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { SoiSmcWorkspacePanel } from './SoiSmcWorkspacePanel';

interface LiquidityAuctionWorkspaceProps {
  selectedAsset: MarketAsset;
  timeframe: '1M' | '5M' | '15M' | '1H' | '1D';
  onRecordQuantAudit?: (action: string, details: string, isDriftIncident?: boolean) => void;
}

type WorkspaceSection = 'ALAI_AUCTION' | 'IBFI_FLOW' | 'SOI_SMC_STRUCTURE' | 'EMPIRICAL_LEDGER';

export const LiquidityAuctionWorkspace: React.FC<LiquidityAuctionWorkspaceProps> = ({
  selectedAsset,
  timeframe,
  onRecordQuantAudit,
}) => {
  const { isAuthenticated, sessionVersion } = useAuth();
  const [section, setSection] = useState<WorkspaceSection>('ALAI_AUCTION');
  const [alai, setAlai] = useState<AlaiLiquidityAuctionAnalysis | null>(null);
  const [ibfi, setIbfi] = useState<IbfiAnalysisSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningExperiment, setRunningExperiment] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [experimentNotice, setExperimentNotice] = useState<string | null>(null);

  const loadAnalysis = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(
          `/api/intel/liquidity-auction?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}`
        );
        const data = await safeParseJson<{
          success?: boolean;
          alai?: AlaiLiquidityAuctionAnalysis;
          ibfi?: IbfiAnalysisSnapshot;
          error?: string;
        }>(res);
        if (!res.ok || !data.success || !data.alai || !data.ibfi) {
          setError(data.error || `HTTP ${res.status}`);
          return;
        }
        setAlai(data.alai);
        setIbfi(data.ibfi);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to fetch ALAI / IBFI telemetry');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedAsset.symbol, timeframe]
  );

  useEffect(() => {
    void loadAnalysis(false);
    const timer = setInterval(() => {
      void loadAnalysis(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [loadAnalysis, sessionVersion]);

  const handleRunHistoricalExperiment = async () => {
    setRunningExperiment(true);
    setExperimentNotice(null);
    try {
      const res = await authorizedFetch('/api/intel/liquidity-auction/experiment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          timeframe,
          lookbackBars: 420,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        alai?: AlaiLiquidityAuctionAnalysis;
        ibfi?: IbfiAnalysisSnapshot;
        barsEvaluated?: number;
        error?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success || !data.alai || !data.ibfi) {
        setExperimentNotice(
          data.reason || data.error || 'Sign in as Trader/Researcher to run historical ALAI experiments.'
        );
        return;
      }
      setAlai(data.alai);
      setIbfi(data.ibfi);
      setExperimentNotice(
        `Evaluated ${data.barsEvaluated ?? data.alai.qualityGate.barsAnalyzed} causal bars -> ${data.alai.empiricalAcceptance.status} (${data.alai.empiricalAcceptance.totalSampleTrades}/${data.alai.empiricalAcceptance.minRequiredTrades} sweep events).`
      );
      onRecordQuantAudit?.(
        'ALAI_EMPIRICAL_EXPERIMENT',
        `${selectedAsset.symbol} (${timeframe}): ${data.alai.empiricalAcceptance.status}, trades=${data.alai.empiricalAcceptance.totalSampleTrades}`,
        false
      );
    } catch (err) {
      setExperimentNotice(err instanceof Error ? err.message : 'Experiment failed');
    } finally {
      setRunningExperiment(false);
    }
  };

  if (loading && !alai) {
    return (
      <div className="p-8 atlas-glass-panel rounded-xl text-center text-xs font-mono text-slate-400">
        Reconstructing causal liquidity pools, OHLCV auction profiles, and epistemic IBFI telemetry for {selectedAsset.symbol}...
      </div>
    );
  }

  if (error && !alai) {
    return (
      <div className="p-4 bg-rose-950/35 border border-rose-500/40 rounded-xl text-xs font-mono text-rose-200 flex items-center justify-between gap-3">
        <span>ALAI / IBFI workspace error: {error}</span>
        <button
          type="button"
          onClick={() => void loadAnalysis(false)}
          className="atlas-glass-subnode border-rose-500/40 px-3 py-1.5 rounded-lg text-rose-200 whitespace-nowrap shrink-0"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!alai || !ibfi) return null;

  const vp = alai.volumeProfile;
  const accept = alai.empiricalAcceptance;
  const sig = alai.signalCandidate;
  const exp9 = ibfi.ninePointExplanation;

  return (
    <div className="space-y-5">
      {/* Control Header & Closed-Loop Epistemic Banner */}
      <div className="p-5 atlas-glass-panel-glow rounded-xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-100">
                Liquidity &amp; Auction Intelligence (ALAI) · Institutional Behaviour &amp; Flow (IBFI)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
              <span>{alai.symbol} ({alai.timeframe})</span>
              <span aria-hidden="true">·</span>
              <span>Spot {alai.currentPrice}</span>
              <span aria-hidden="true">·</span>
              <span>ATR14 {alai.atr14}</span>
              <span aria-hidden="true">·</span>
              <span>Regime {alai.regime}</span>
              <span aria-hidden="true">·</span>
              <span className="text-blue-300">{vp.methodologyClass}</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-300">Research/Paper Only</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunHistoricalExperiment()}
              disabled={runningExperiment || !isAuthenticated}
              title={!isAuthenticated ? 'Sign in to run empirical experiment' : 'Run 420-bar causal experiment'}
              className="atlas-btn-primary px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>{runningExperiment ? 'Running 420 Bars...' : 'Run Historical Experiment'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAnalysis(false)}
              className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono rounded-lg text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {experimentNotice && (
          <div className="p-2.5 border border-blue-500/25 bg-slate-500/[0.04] rounded-lg text-xs font-mono text-blue-200">
            {experimentNotice}
          </div>
        )}

        {/* Section Switcher */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-slate-300/70 dark:border-slate-700/60">
          <div className="atlas-segmented-group flex items-center gap-1 p-1 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'ALAI_AUCTION', label: 'ALAI · Pools, Sweeps & Volume Profile' },
                { id: 'IBFI_FLOW', label: 'IBFI · Institutional Flow & Knowledge Graph' },
                { id: 'SOI_SMC_STRUCTURE', label: 'SOI & SMC · Session Opening & Protected Structure' },
                { id: 'EMPIRICAL_LEDGER', label: 'Telemetry Ledger & Acceptance Gate' },
              ] as { id: WorkspaceSection; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  section === tab.id
                    ? 'atlas-nav-active text-blue-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="text-xs font-mono text-slate-400 tabular-nums">
            Empirical Gate:{' '}
            <strong
              className={
                accept.status === 'PAPER_ELIGIBLE'
                  ? 'text-emerald-300'
                  : accept.status === 'REJECTED_BY_GATE'
                  ? 'text-rose-300'
                  : 'text-blue-300'
              }
            >
              {accept.status}
            </strong>{' '}
            ({accept.totalSampleTrades}/{accept.minRequiredTrades} events)
          </div>
        </div>
      </div>

      {/* Top Synthesis Bar: ALAI Signal Candidate + IBFI Verdict */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 p-4 atlas-glass-panel rounded-xl space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
              ALAI Signal Candidate (Non-Authorizing)
            </span>
            <span
              className={`text-xs font-mono font-bold tabular-nums ${
                sig.verdict === 'BUY'
                  ? 'text-emerald-300'
                  : sig.verdict === 'SELL'
                  ? 'text-rose-300'
                  : 'text-blue-300'
              }`}
            >
              {sig.verdict} · {sig.confidencePct}% conf ({sig.uncertaintyPct}% uncertainty)
            </span>
          </div>
          <div className="text-xs font-mono text-slate-200">
            Winner: <span className="text-blue-300">{sig.winningHypothesisId}</span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-2.5">
              <div className="text-[11px] text-slate-400">Entry Ref</div>
              <div className="text-slate-100 font-semibold">{sig.entryReference}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-400">Invalidation</div>
              <div className="text-rose-300 font-semibold">{sig.invalidationLevel ?? 'N/A'}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[11px] text-slate-400">Consensus POC</div>
              <div className="text-blue-300 font-semibold">{vp.consensusPocPrice}</div>
            </div>
          </div>
          <div className="text-[11px] font-mono text-slate-400 pt-1">
            {sig.riskGuardianAuthorityNote}
          </div>
        </div>

        <div className="lg:col-span-6 p-4 atlas-glass-panel rounded-xl space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
              IBFI Inference State &amp; Risk Guardian Hook
            </span>
            <span className="text-xs font-mono text-blue-300 font-semibold">
              {ibfi.dominantInferenceLabel}
            </span>
          </div>
          <div className="text-xs font-mono text-slate-200">
            State: <span className="text-blue-300">{ibfi.dominantBehaviourState}</span> · Guardian Action:{' '}
            <span
              className={
                ibfi.riskGuardianIntegration.recommendedAction === 'AUTHORIZE_NORMAL'
                  ? 'text-emerald-300 font-semibold'
                  : ibfi.riskGuardianIntegration.recommendedAction === 'REDUCE_SIZE'
                  ? 'text-blue-300 font-semibold'
                  : 'text-rose-300 font-semibold'
              }
            >
              {ibfi.riskGuardianIntegration.recommendedAction} ({ibfi.riskGuardianIntegration.sizeCapMultiplier}x)
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{exp9.whatIsHappening}</p>
          <div className="text-[11px] font-mono text-slate-400">
            {ibfi.riskGuardianIntegration.rationale}
          </div>
        </div>
      </div>

      {/* SECTION 1: ALAI — POOLS, SWEEPS, MULTI-METHOD VOLUME PROFILE & 6 HYPOTHESES */}
      {section === 'ALAI_AUCTION' && (
        <div className="space-y-5">
          {/* Quality Gate & Pine v6 Closed-Loop Status */}
          <div className="p-3.5 atlas-glass-panel rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="flex items-center gap-2 text-slate-300">
              {alai.qualityGate.gateVerdict === 'PASS_RESEARCH_ELIGIBLE' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-blue-400 shrink-0" />
              )}
              <span>
                Quality Gate: <strong className="text-slate-100">{alai.qualityGate.gateVerdict}</strong> ({alai.qualityGate.barsAnalyzed} causal bars)
              </span>
            </div>
            <div className="text-slate-400 tabular-nums">
              Rolling POC Signal: <strong className="text-slate-200">{alai.feedbackLoopSummary.rollingPocSignal}</strong>
              {' · '}
              ATR(100)x0.2 Magnet: <strong className="text-slate-200">{alai.feedbackLoopSummary.atrMagnetSignal}</strong>
            </div>
          </div>

          {/* Multi-Method Volume Profile Comparison + Recharts Histogram */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 p-4 atlas-glass-panel rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-blue-400" />
                    <span>Multi-Method Volume Profile &amp; POC Comparison</span>
                  </h4>
                  <p className="text-[11px] font-mono text-blue-300/90 mt-0.5">{vp.epistemicWarning}</p>
                </div>
                <div className="text-right text-xs font-mono tabular-nums">
                  <div className="text-slate-300">State: {vp.auctionState}</div>
                  <div className="text-slate-400">
                    POC Migration: {vp.pocMigrationDirection} ({vp.pocMigrationDeltaPct}%)
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase border-b border-slate-300/70 dark:border-slate-700/60">
                    <tr>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Method</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">POC</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">VAL – VAH</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Dist (ATR)</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Class</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {vp.methods.map((m) => (
                      <tr key={m.methodId} className="hover:bg-slate-500/[0.04] transition-colors">
                        <td className="py-2.5 px-3.5">
                          <div className="text-slate-100 font-semibold">{m.label}</div>
                          <div className="text-[10px] text-slate-400">{m.description}</div>
                        </td>
                        <td className="py-2.5 px-3.5 text-blue-300 font-semibold">{m.pocPrice}</td>
                        <td className="py-2.5 px-3.5 text-slate-300">
                          {m.valPrice} – {m.vahPrice}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-200">{m.pocDistanceAtr}</td>
                        <td className="py-2.5 px-3.5 text-blue-300 text-[11px]">{m.methodologyClass}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">Consensus POC</div>
                  <div className="text-blue-300 font-semibold">{vp.consensusPocPrice}</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">Value Area Width</div>
                  <div className="text-slate-100 font-semibold">{vp.valueAreaWidthPct}% ({vp.valueAreaRegime})</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">Cross-Method Spread</div>
                  <div className="text-slate-100 font-semibold">{vp.crossMethodDivergenceAtr} ATR</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">LVN / HVN Nodes</div>
                  <div className="text-slate-200 font-semibold">
                    {vp.methods[2]?.hvnLevels.length ?? 0} HVN · {vp.methods[2]?.lvnLevels.length ?? 0} LVN
                  </div>
                </div>
              </div>
            </div>

            <div className="xl:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-200 font-semibold uppercase tracking-wider">
                  OHLCV Volume Distribution (Methods A / B / C)
                </span>
                <span className="text-slate-400">24 Price Bins</span>
              </div>
              <div className="h-64 w-full pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={vp.histogramBins} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(56, 189, 248, 0.08)" />
                    <XAxis
                      dataKey="priceMid"
                      tick={{ fill: '#94a3b8', fontSize: 10 }}
                      tickFormatter={(v) => String(v)}
                      minTickGap={22}
                    />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={42} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#071124',
                        borderColor: 'rgba(34, 211, 238, 0.35)',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    />
                    <ReferenceLine
                      x={vp.consensusPocPrice}
                      stroke="#3b82f6"
                      strokeDasharray="3 3"
                    />
                    <Bar dataKey="ohlcvWeightedVol" name="Method C (OHLCV Weighted)" fill="#2563eb" />
                    <Bar dataKey="uniformRangeVol" name="Method B (Uniform Range)" fill="#64748b" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Liquidity Pool Registry + Sweeps & Reclaim Analysis */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-3">
              <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Active Causal Liquidity Pools ({alai.pools.length})
                </h4>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  Confirmed pivots, equal highs/lows, session extremes &amp; consolidation bounds — price-action pools only (stops unverified).
                </p>
              </div>
              <div className="overflow-x-auto max-h-80 border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-500/[0.04] backdrop-blur-md text-[11px] text-slate-400 uppercase border-b border-slate-300/70 dark:border-slate-700/60 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Pool</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Side / Type</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Price</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Dist (ATR)</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Score / Retests</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {alai.pools.map((pool) => (
                      <tr key={pool.poolId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3.5 text-slate-200 font-semibold">{pool.poolId}</td>
                        <td className="py-2.5 px-3.5">
                          <div className={pool.side === 'BUY_SIDE_ABOVE' ? 'text-rose-300' : 'text-emerald-300'}>
                            {pool.side}
                          </div>
                          <div className="text-[10px] font-sans text-slate-400">{pool.poolType}</div>
                        </td>
                        <td className="py-2.5 px-3.5 text-right text-slate-100">{pool.price}</td>
                        <td className="py-2.5 px-3.5 text-right text-slate-300">{pool.distanceAtr}</td>
                        <td className="py-2.5 px-3.5 text-right text-blue-300">
                          {pool.qualityScorePct}% · {pool.retestCount}x
                        </td>
                        <td className="py-2.5 px-3.5 text-[11px] text-slate-300 whitespace-nowrap">{pool.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="xl:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-3">
              <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Sweep Detection (A–G Taxonomy) &amp; Reclaim Expectancy
                </h4>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  Reclaim speed &amp; volume confirmation evaluated empirically; small samples stay marked RESEARCH-INCOMPLETE.
                </p>
              </div>
              <div className="overflow-x-auto max-h-44 border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-500/[0.04] backdrop-blur-md text-[11px] text-slate-400 uppercase border-b border-slate-300/70 dark:border-slate-700/60 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Sweep</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Category</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Depth / RelVol</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Reclaim</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {alai.recentSweeps.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-4 px-3.5 text-slate-500">
                          No causal pool sweeps detected on current lookback window.
                        </td>
                      </tr>
                    ) : (
                      alai.recentSweeps.slice(0, 8).map((sw) => (
                        <tr key={sw.sweepId} className="hover:bg-slate-500/[0.04] transition-colors">
                          <td className="py-2.5 px-3.5">
                            <div className={sw.direction === 'BULLISH_LOW_SWEEP' ? 'text-emerald-300' : 'text-rose-300'}>
                              {sw.poolId}
                            </div>
                            <div className="text-[10px] text-slate-400">Bar #{sw.sweepBarIndex}</div>
                          </td>
                          <td className="py-2.5 px-3.5 text-slate-200 text-[11px]">{sw.category}</td>
                          <td className="py-2.5 px-3.5 text-slate-300">
                            {sw.sweepDepthAtr} ATR · {sw.relativeVolume}x
                          </td>
                          <td className="py-2.5 px-3.5 text-blue-300 text-[11px]">
                            {sw.reclaimDetected ? `${sw.reclaimSpeedBars}b (${sw.reclaimType})` : 'NO_RECLAIM'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                {alai.reclaimBreakdown.map((b) => (
                  <div key={b.bucketId} className="p-2.5">
                    <div className="text-[11px] text-slate-300 font-semibold">{b.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      n={b.sampleCount} ·{' '}
                      {b.empiricalStatus === 'MEASURED' ? (
                        <span className="text-blue-300">
                          WR {b.winRatePct}% · E[R] {b.avgExpectancyR}R
                        </span>
                      ) : (
                        <span className="text-blue-300">RESEARCH-INCOMPLETE</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 6-Way Competing Hypotheses Competition */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                6-Way Hypothesis Competition (Context Fusion Engine)
              </h4>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Every trade stance competes directly against breakout, POC mean-reversion, trend, and H6 No-Trade abstention.
              </p>
            </div>
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
              {alai.competingHypotheses.map((h) => (
                <div key={h.hypothesisId} className="p-3.5 space-y-2 text-xs font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-100 font-semibold">{h.title}</span>
                    <span
                      className={`font-bold tabular-nums shrink-0 ${
                        h.proposedAction === 'BUY'
                          ? 'text-emerald-300'
                          : h.proposedAction === 'SELL'
                          ? 'text-rose-300'
                          : 'text-blue-300'
                      }`}
                    >
                      {h.proposedAction} ({Math.round(h.posteriorProbability * 100)}%)
                    </span>
                  </div>
                  <p className="text-[11px] font-sans text-slate-300">{h.whyGenerated}</p>
                  <div className="text-[11px] text-emerald-300/90">
                    Supports: {h.supportingEvidence.join(' · ')}
                  </div>
                  <div className="text-[11px] text-rose-300/90">
                    Contradicts: {h.contradictingEvidence.join(' · ')}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Unknown: {h.unknownFactors.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: IBFI — EPISTEMIC BOUNDARY, 5-STATE CLASSIFIER, PROVENANCE, 12 PARTICIPANTS & 9-POINT CARD */}
      {section === 'IBFI_FLOW' && (
        <div className="space-y-5">
          {/* Epistemic Boundary Audit */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                  <EyeOff className="w-3.5 h-3.5 text-blue-400" />
                  <span>Strict Epistemic Boundary Audit</span>
                </h4>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">{ibfi.epistemicBoundaryStatement}</p>
              </div>
            </div>
            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase border-b border-slate-300/70 dark:border-slate-700/60">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">Metric / Claim</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Value</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Epistemic Tag</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Boundary Rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {ibfi.epistemicAuditMetrics.map((m) => (
                    <tr key={m.metricId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3 text-slate-100 font-semibold">{m.label}</td>
                      <td className="py-2.5 px-3 text-blue-300 tabular-nums">{m.valueText}</td>
                      <td className="py-2.5 px-3">
                        <div
                          className={
                            m.tag === 'OBSERVED_EVIDENCE'
                              ? 'text-emerald-300 font-semibold'
                              : m.tag === 'STATISTICAL_INFERENCE'
                              ? 'text-blue-300 font-semibold'
                              : 'text-rose-300 font-semibold'
                          }
                        >
                          {m.tag}
                        </div>
                        {m.inferenceLabel && (
                          <div className="text-[10px] text-blue-400">{m.inferenceLabel}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-300">{m.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5-State Behaviour Classifier + Pressure Metrics + 9-Point Explanation */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-3">
              <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  5-State Institutional Behaviour Classification
                </h4>
                <span className="text-[11px] font-mono text-blue-300 shrink-0">
                  {ibfi.ambiguityDetected ? 'AMBIGUITY HIGH (SIZE CAPPED)' : 'INFERRED POSTERIOR'}
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                {ibfi.behaviourStates.map((st) => (
                  <div key={st.state} className="py-3 first:pt-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 tabular-nums">
                      <span className="text-slate-100 font-semibold">{st.label}</span>
                      <span className="text-blue-300 font-bold">
                        {st.probabilityPct}% [{st.confidenceIntervalPct[0]}–{st.confidenceIntervalPct[1]}%]
                      </span>
                    </div>
                    <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
                      <rect x="0" y="1" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                      <rect
                        x={Math.max(0, Math.min(100, st.confidenceIntervalPct[0]))}
                        y="0"
                        width={Math.max(2, Math.min(100, st.confidenceIntervalPct[1]) - Math.max(0, st.confidenceIntervalPct[0]))}
                        height="8"
                        rx="2"
                        fill="var(--accent-cyan)"
                        fillOpacity="0.24"
                      />
                      <rect
                        x="0"
                        y="1"
                        width={Math.min(100, Math.max(2, Math.round(st.probabilityPct)))}
                        height="6"
                        rx="3"
                        fill="var(--accent-cyan)"
                      />
                    </svg>
                    <div className="text-[11px] text-slate-300">{st.supportingMetrics.join(' · ')}</div>
                    <div className="text-[11px] text-slate-400">
                      Alternative: {st.competingExplanation}
                    </div>
                  </div>
                ))}
              </div>

              {/* Pressure & Cascade Telemetry */}
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">Adverse Selection</div>
                  <div className="text-blue-300 font-bold">{ibfi.liquidityAndCapitalPressure.adverseSelectionScorePct}%</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">Liquidity Withdrawal</div>
                  <div className="text-blue-300 font-bold">{ibfi.liquidityAndCapitalPressure.liquidityWithdrawalRiskPct}%</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[11px] text-slate-400">Cascade Vulnerability</div>
                  <div className="text-rose-300 font-bold">{ibfi.liquidityAndCapitalPressure.deleveragingCascadeScorePct}%</div>
                </div>
              </div>
              <p className="text-[11px] font-mono text-slate-400">
                {ibfi.liquidityAndCapitalPressure.oandaAndRetailBookLimitationNote}
              </p>
            </div>

            {/* 9-Point Explainability Card */}
            <div className="xl:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-3">
              <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-blue-400" />
                  <span>9-Point Competing Hypothesis Explanation Card</span>
                </h4>
                <span className="text-xs font-mono font-bold text-blue-300 shrink-0">{exp9.verdict}</span>
              </div>
              <dl className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
                <div className="p-2.5">
                  <dt className="font-mono text-[11px] text-slate-400">1. What Is Happening</dt>
                  <dd className="text-slate-100 mt-0.5">{exp9.whatIsHappening}</dd>
                </div>
                <div className="p-2.5">
                  <dt className="font-mono text-[11px] text-slate-400">2. Why</dt>
                  <dd className="text-slate-200 mt-0.5">{exp9.whyHappening}</dd>
                </div>
                <div className="p-2.5">
                  <dt className="font-mono text-[11px] text-slate-400">3. Supporting Observed Evidence</dt>
                  <dd className="text-emerald-300 font-mono mt-0.5">{exp9.supportingObservedEvidence.join(' · ')}</dd>
                </div>
                <div className="p-2.5">
                  <dt className="font-mono text-[11px] text-slate-400">4. Alternative Explanations</dt>
                  <dd className="text-blue-200 mt-0.5">{exp9.alternativeExplanations.join(' · ')}</dd>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50">
                  <div className="p-2.5">
                    <dt className="font-mono text-[11px] text-slate-400">5. Where Strongest</dt>
                    <dd className="text-slate-200 mt-0.5">{exp9.whereEvidenceStrongest}</dd>
                  </div>
                  <div className="p-2.5">
                    <dt className="font-mono text-[11px] text-slate-400">6. When Observed</dt>
                    <dd className="text-slate-200 font-mono mt-0.5">{exp9.whenObserved}</dd>
                  </div>
                </div>
                <div className="p-2.5">
                  <dt className="font-mono text-[11px] text-slate-400">7. Outcome Investigated &amp; 8. Confidence Interval</dt>
                  <dd className="text-slate-200 mt-0.5 tabular-nums">
                    {exp9.outcomeInvestigated} — Confidence {exp9.confidencePct}% [{exp9.confidenceIntervalPct[0]}–{exp9.confidenceIntervalPct[1]}%]
                  </dd>
                </div>
                <div className="p-2.5">
                  <dt className="font-mono text-[11px] text-slate-400">9. Invalidation Criteria</dt>
                  <dd className="text-rose-300 font-mono mt-0.5">{exp9.invalidationCriteria.join(' · ')}</dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Multi-Source Data Provenance + Institutional Event Intelligence */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-7 p-5 atlas-glass-panel rounded-xl space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                <Database className="w-3.5 h-3.5 text-blue-400" />
                <span>Multi-Source Data Provenance &amp; Coverage Matrix</span>
              </h4>
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase border-b border-slate-300/70 dark:border-slate-700/60">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">Source</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Latency / Timeliness</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Known Limitations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {ibfi.provenanceMatrix.map((src) => (
                      <tr key={src.sourceId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="text-slate-100 font-semibold">{src.sourceName}</div>
                          <div className="text-[10px] font-sans text-slate-400">{src.coverage}</div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          <div className="text-blue-300">{src.latencyClass}</div>
                          <div className="text-slate-400">{src.timeliness}</div>
                        </td>
                        <td className="py-2.5 px-3 font-sans text-rose-200/90 text-[11px]">
                          {src.limitations.join(' · ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="xl:col-span-5 p-5 atlas-glass-panel rounded-xl space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                Institutional Event &amp; Rebalance Windows
              </h4>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
                {ibfi.institutionalEventIntelligence.map((ev) => (
                  <div key={ev.eventType} className="py-2.5 first:pt-0 space-y-1">
                    <div className="flex items-center justify-between gap-2 font-mono">
                      <span className="text-slate-100 font-semibold">{ev.eventType}</span>
                      <span className={ev.windowStatus === 'ACTIVE_BLACKOUT' ? 'text-rose-300' : ev.windowStatus === 'PRE_EVENT_CAUTION' ? 'text-blue-300' : 'text-emerald-300'}>
                        {ev.windowStatus}
                      </span>
                    </div>
                    <p className="text-slate-300 text-[11px]">{ev.institutionalFlowMechanism}</p>
                    <div className="text-[11px] font-mono text-slate-400">{ev.spreadAndVolExpectation}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 12-Participant Incentive Knowledge Graph */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                12-Participant Institutional Incentive Knowledge Graph
              </h4>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Economic incentives, inventory constraints, hedging habits, and observable vs unobservable market footprints.
              </p>
            </div>
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
              {ibfi.participantKnowledgeGraph.map((p) => (
                <div key={p.participantId} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span className="text-slate-100 font-semibold">{p.name}</span>
                    <span
                      className={
                        p.currentRelevanceForSymbol === 'HIGH'
                          ? 'text-blue-300'
                          : p.currentRelevanceForSymbol === 'MEDIUM'
                          ? 'text-slate-300'
                          : 'text-slate-500'
                      }
                    >
                      {p.currentRelevanceForSymbol}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    <strong className="text-slate-400">Incentive:</strong> {p.revenueModel}
                  </div>
                  <div className="text-[11px] text-slate-300">
                    <strong className="text-slate-400">Constraints:</strong> {p.capitalAndInventoryConstraints}
                  </div>
                  <div className="text-[11px] text-emerald-300/90 font-mono">
                    Observed: {p.observableMarketFootprints.join(' · ')}
                  </div>
                  <div className="text-[11px] text-rose-300/80 font-mono">
                    Unknown: {p.unknownPrivateLimits.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: TRACEABLE EVENT TELEMETRY LEDGER & EMPIRICAL ACCEPTANCE GATE */}
      {section === 'EMPIRICAL_LEDGER' && (
        <div className="space-y-5">
          {/* Empirical Performance Acceptance Gate */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                  {accept.status === 'PAPER_ELIGIBLE' ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  ) : accept.status === 'REJECTED_BY_GATE' ? (
                    <XCircle className="w-4 h-4 text-rose-400" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-blue-400" />
                  )}
                  <span>Empirical Performance Acceptance Criteria ({accept.status})</span>
                </h4>
                <p className="text-xs font-mono text-slate-300 mt-1">{accept.honestConclusion}</p>
              </div>
              <div className="text-xs font-mono text-slate-400 tabular-nums">
                Rolling POC Trades: {accept.rollingPocTradesCount} · ATR Magnet Trades: {accept.atrMagnetTradesCount}
              </div>
            </div>

            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
              {accept.gates.map((g) => (
                <div key={g.gateId} className="p-3.5 space-y-1">
                  <div className="text-slate-400 text-[11px]">{g.label}</div>
                  <div className="text-slate-100 font-bold">{g.measuredText}</div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Req: {g.thresholdText}</span>
                    <span
                      className={
                        g.passed === true
                          ? 'text-emerald-300 font-semibold'
                          : g.passed === false
                          ? 'text-rose-300 font-semibold'
                          : 'text-blue-300 font-semibold'
                      }
                    >
                      {g.passed === true ? 'PASS' : g.passed === false ? 'FAIL' : 'PENDING'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Traceable Event Telemetry Ledger */}
          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-blue-400" />
                <span>Traceable Sweep &amp; POC Event Telemetry Ledger ({alai.telemetryLedger.length} events)</span>
              </h4>
              <span className="text-[11px] font-mono text-blue-300">All POCs tagged ESTIMATED_OHLCV_POC</span>
            </div>
            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase border-b border-slate-300/70 dark:border-slate-700/60">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">Event / Strategy</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Pool ID &amp; Sweep Depth</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Reclaim Speed</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Entry POC Est</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">MFE / MAE (R)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Exit &amp; Net R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                  {alai.telemetryLedger.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-5 px-3 text-slate-500">
                        No completed sweep+POC trades in the active candle window yet. Click Run Historical Experiment to evaluate a 420-bar causal horizon.
                      </td>
                    </tr>
                  ) : (
                    alai.telemetryLedger.map((ev) => (
                      <tr key={ev.eventId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className={ev.side === 'BUY' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                            {ev.eventId} · {ev.side}
                          </div>
                          <div className="text-[10px] text-slate-400">{ev.strategyId}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-slate-200">{ev.poolId}</div>
                          <div className="text-[10px] text-slate-400">{ev.sweepDepthAtr} ATR</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{ev.reclaimSpeedBars} bar(s)</td>
                        <td className="py-2.5 px-3">
                          <div className="text-blue-300">{ev.pocEstimateAtEntry}</div>
                          <div className="text-[10px] text-blue-300">{ev.pocMethodology}</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-200">
                          +{ev.mfeR}R / -{ev.maeR}R
                        </td>
                        <td className="py-2.5 px-3">
                          <div className={ev.netReturnPct >= 0 ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                            {ev.netReturnPct >= 0 ? '+' : ''}{ev.netReturnPct}% ({ev.rMultiple}R)
                          </div>
                          <div className="text-[10px] text-slate-400">{ev.exitReason}</div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === 'SOI_SMC_STRUCTURE' && (
        <SoiSmcWorkspacePanel
          symbol={selectedAsset.symbol}
          timeframe={timeframe}
          onRecordQuantAudit={onRecordQuantAudit}
        />
      )}
    </div>
  );
};
