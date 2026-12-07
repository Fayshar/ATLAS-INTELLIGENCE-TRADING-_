import React, { useEffect, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import {
  ALL_TRADING_ASSET_CLASSES,
  ASSET_CLASS_LABELS,
  type AssetClassIntelligenceSnapshot,
  type CrossMarketIntelligenceSummary,
  type CrossMarketRegimeFilter,
  type ExtensibleInstrumentRecord,
  type GlobalOrchestratorDecision,
  type InstrumentStrategyPortfolio,
  type TradingAssetClass,
} from '../domain/tradingIntelligence';
import { Layers, Plus, RefreshCw, Compass, Cpu, GitBranch, AlertTriangle } from 'lucide-react';

interface PillarsOverviewResponse {
  success: boolean;
  registry: ExtensibleInstrumentRecord[];
  assetClassIntel: AssetClassIntelligenceSnapshot[];
  portfolios: InstrumentStrategyPortfolio[];
  crossMarket: CrossMarketIntelligenceSummary;
  orchestratorDecisions: GlobalOrchestratorDecision[];
  serverTime: string;
}

interface TradingIntelligencePillarsPanelProps {
  onRecordQuantAudit?: (action: string, details: string, isDriftIncident?: boolean) => void;
}

export const TradingIntelligencePillarsPanel: React.FC<TradingIntelligencePillarsPanelProps> = ({
  onRecordQuantAudit,
}) => {
  const { sessionVersion } = useAuth();
  const [regime, setRegime] = useState<CrossMarketRegimeFilter>('ALL');
  const [selectedClass, setSelectedClass] = useState<TradingAssetClass | 'ALL'>('ALL');
  const [overview, setOverview] = useState<PillarsOverviewResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Extensible Registry Form
  const [showRegisterForm, setShowRegisterForm] = useState<boolean>(false);
  const [newSymbol, setNewSymbol] = useState<string>('');
  const [newDisplayName, setNewDisplayName] = useState<string>('');
  const [newAssetClass, setNewAssetClass] = useState<TradingAssetClass>('PRECIOUS_METALS');
  const [registerBusy, setRegisterBusy] = useState<boolean>(false);
  const [registerFeedback, setRegisterFeedback] = useState<string | null>(null);

  const loadOverview = async (silent: boolean = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await authorizedFetch(`/api/intel/pillars/overview?regime=${encodeURIComponent(regime)}`);
      const data = await safeParseJson<PillarsOverviewResponse & { error?: string }>(res);
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || `HTTP ${res.status}`);
        return;
      }
      setOverview(data);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load 7-pillar intelligence.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview(false);
    const id = setInterval(() => void loadOverview(true), 6000);
    return () => clearInterval(id);
  }, [regime, sessionVersion]);

  const handleRegisterInstrument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSymbol.trim()) return;
    setRegisterBusy(true);
    setRegisterFeedback(null);
    try {
      const res = await authorizedFetch('/api/intel/registry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: newSymbol.trim().toUpperCase(),
          displayName: newDisplayName.trim() || newSymbol.trim().toUpperCase(),
          assetClass: newAssetClass,
        }),
      });
      const data = await safeParseJson<{ success?: boolean; error?: string; reason?: string; instrument?: ExtensibleInstrumentRecord }>(res);
      if (!res.ok || !data.success) {
        setRegisterFeedback(data.reason || data.error || `Registration failed (HTTP ${res.status}). Sign in as Trader, Analyst, or Owner.`);
        return;
      }
      setRegisterFeedback(`Registered ${data.instrument?.symbol} in ${ASSET_CLASS_LABELS[newAssetClass]}.`);
      onRecordQuantAudit?.(
        'INTEL_INSTRUMENT_REGISTERED',
        `Added ${data.instrument?.symbol} (${newAssetClass}) to extensible strategy registry.`,
        false
      );
      setNewSymbol('');
      setNewDisplayName('');
      setShowRegisterForm(false);
      await loadOverview(false);
    } catch (err) {
      setRegisterFeedback(err instanceof Error ? err.message : 'Instrument registration failed.');
    } finally {
      setRegisterBusy(false);
    }
  };

  const filteredIntel =
    overview?.assetClassIntel.filter(
      (item) => selectedClass === 'ALL' || item.assetClass === selectedClass
    ) ?? [];

  const verdictColor = (v: GlobalOrchestratorDecision['verdict']) => {
    if (v === 'BUY') return 'text-emerald-400';
    if (v === 'SELL') return 'text-rose-400';
    if (v === 'NO-TRADE') return 'text-amber-300';
    return 'text-slate-300';
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100">
              7-Pillar Asset-Class, Cross-Market &amp; Global Orchestrator Intelligence
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Universal core feeding all 7 asset-class analytical engines, 6 flagship portfolios, extensible registry, and cross-market regime coordination.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowRegisterForm((v) => !v)}
            className="px-3 py-1.5 text-xs font-mono rounded border border-slate-700 bg-slate-950 text-cyan-300 hover:border-cyan-500 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showRegisterForm ? 'Close Registry Form' : 'Register Instrument'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadOverview(false)}
            className="px-3 py-1.5 text-xs font-mono rounded border border-slate-700 bg-slate-950 text-slate-200 hover:border-cyan-500 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Pillars</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-950/40 border border-rose-800 rounded-lg text-xs font-mono text-rose-300">
          Intelligence hub sync error: {errorMsg}
        </div>
      )}

      {registerFeedback && (
        <div className="p-3 bg-slate-900/60 border border-slate-700 rounded-lg text-xs font-mono text-cyan-300">
          {registerFeedback}
        </div>
      )}

      {/* Extensible Instrument Registry Form */}
      {showRegisterForm && (
        <form
          onSubmit={handleRegisterInstrument}
          className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs font-mono"
        >
          <div>
            <label className="block text-slate-400 mb-1">Canonical Symbol</label>
            <input
              type="text"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              placeholder="e.g. XAGUSD"
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-100"
              required
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Display Name</label>
            <input
              type="text"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="e.g. Spot Silver / USD"
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Asset Class</label>
            <select
              value={newAssetClass}
              onChange={(e) => setNewAssetClass(e.target.value as TradingAssetClass)}
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-100"
            >
              {ALL_TRADING_ASSET_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {ASSET_CLASS_LABELS[cls]} ({cls})
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={registerBusy}
            className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded disabled:opacity-50 whitespace-nowrap"
          >
            {registerBusy ? 'Registering...' : 'Add to Registry'}
          </button>
        </form>
      )}

      {loading && !overview ? (
        <div className="p-8 bg-slate-900/60 border border-slate-800 rounded-lg text-center text-xs font-mono text-slate-400">
          Evaluating 7 asset-class intelligence modules and orchestrator competition...
        </div>
      ) : overview ? (
        <>
          {/* Pillar II: 7 Asset-Class Analytical Engines */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-100">
                  Pillar II · Asset-Class Intelligence ({filteredIntel.length} active instruments)
                </h4>
              </div>

              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSelectedClass('ALL')}
                  className={`px-2.5 py-1 text-xs font-mono rounded whitespace-nowrap ${
                    selectedClass === 'ALL'
                      ? 'bg-slate-800 text-cyan-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All 7 Classes
                </button>
                {ALL_TRADING_ASSET_CLASSES.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setSelectedClass(cls)}
                    className={`px-2.5 py-1 text-xs font-mono rounded whitespace-nowrap ${
                      selectedClass === cls
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ASSET_CLASS_LABELS[cls]}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredIntel.map((item) => (
                <div
                  key={item.symbol}
                  className="p-3.5 bg-slate-950/65 rounded space-y-2.5 text-xs font-mono"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-slate-100">{item.symbol}</span>
                      <span className="text-slate-500"> · {item.assetClassLabel} · {item.epistemicTag}</span>
                    </div>
                    <span
                      className={`font-semibold tabular-nums ${
                        item.directionalSkew === 'BULLISH'
                          ? 'text-emerald-400'
                          : item.directionalSkew === 'BEARISH'
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {item.directionalSkew} · {item.convictionScorePct}%
                    </span>
                  </div>

                  <div className="text-slate-400 tabular-nums">
                    Px {item.price.toLocaleString()} · 24h{' '}
                    <span className={item.change24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {item.change24h >= 0 ? '+' : ''}
                      {item.change24h}%
                    </span>{' '}
                    · Regime {item.regimeLabel}
                  </div>

                  <div className="divide-y divide-slate-800/70">
                    {item.factors.map((f) => (
                      <div key={f.name} className="py-1.5 flex items-center justify-between gap-3">
                        <span className="text-slate-300">{f.name}</span>
                        <span className="text-cyan-300 tabular-nums shrink-0">{f.value}</span>
                      </div>
                    ))}
                  </div>

                  <div className="text-[11px] text-slate-500 pt-1">
                    N/A Guards: {item.notApplicableMetrics.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Pillar IV: Cross-Market Intelligence & Breakdown Detection */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-cyan-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-100">
                  Pillar IV · Cross-Market Relationship &amp; Breakdown Monitor
                </h4>
              </div>

              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded">
                {(
                  [
                    { id: 'ALL', label: 'All Regimes' },
                    { id: 'RISK_ON', label: 'Risk-On' },
                    { id: 'RISK_OFF', label: 'Risk-Off' },
                    { id: 'VOL_SHOCK', label: 'Vol Shock' },
                  ] as { id: CrossMarketRegimeFilter; label: string }[]
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRegime(r.id)}
                    className={`px-2.5 py-1 text-xs font-mono rounded whitespace-nowrap ${
                      regime === r.id
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {overview.crossMarket.breakdownCount > 0 && (
              <div className="p-2.5 bg-amber-950/30 rounded text-xs font-mono text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {overview.crossMarket.breakdownCount} structural correlation breakdown(s) detected in {overview.crossMarket.regime} regime — Orchestrator dampens affected directional weights.
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-left">
                    <th className="py-2 pr-4">Lead → Lag Pair</th>
                    <th className="py-2 pr-4">Transmission</th>
                    <th className="py-2 pr-4 text-right">Lag</th>
                    <th className="py-2 pr-4 text-right">Regime ρ</th>
                    <th className="py-2 pr-4 text-right">Divergence Z</th>
                    <th className="py-2 text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {overview.crossMarket.relationships.map((rel) => (
                    <tr key={rel.relationshipId} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-4 text-slate-100 font-semibold">
                        {rel.leadSymbol} → {rel.lagSymbol}
                        {rel.discoveredAutomatically && (
                          <span className="text-cyan-400 font-normal"> · Auto-Discovered</span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-slate-400">{rel.relationshipType}</td>
                      <td className="py-2 pr-4 text-right text-slate-300">{rel.lagBars} bars</td>
                      <td
                        className={`py-2 pr-4 text-right font-semibold ${
                          rel.activeCorrelation >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {rel.activeCorrelation >= 0 ? '+' : ''}
                        {rel.activeCorrelation.toFixed(2)}
                      </td>
                      <td className="py-2 pr-4 text-right text-slate-200">{rel.zDivergence.toFixed(2)}σ</td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          rel.state === 'BREAKDOWN'
                            ? 'text-rose-400'
                            : rel.state === 'DIVERGENT'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        {rel.state}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pillar V: Global Strategy Orchestrator Verdict Matrix */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-100">
                  Pillar V · Global Strategy Orchestrator (BUY / SELL / WAIT / NO-TRADE)
                </h4>
              </div>
              <span className="text-xs font-mono text-slate-400">
                Strategy Competition · Cost Hurdle ≥ 3.0 bps · Shadow Gating Enforced
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-left">
                    <th className="py-2 pr-4">Instrument · Class</th>
                    <th className="py-2 pr-4">Verdict</th>
                    <th className="py-2 pr-4">Winning Sleeve · Stage</th>
                    <th className="py-2 pr-4 text-right">Net Edge</th>
                    <th className="py-2 pr-4 text-right">Conviction</th>
                    <th className="py-2">Orchestrator Rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {overview.orchestratorDecisions.map((dec) => (
                    <tr key={dec.instrumentSymbol} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-4">
                        <div className="text-slate-100 font-semibold">{dec.instrumentSymbol}</div>
                        <div className="text-slate-500">{ASSET_CLASS_LABELS[dec.assetClass]}</div>
                      </td>
                      <td className={`py-2.5 pr-4 font-bold ${verdictColor(dec.verdict)}`}>
                        {dec.verdict}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="text-slate-200">{dec.winningStrategyName}</div>
                        <div className="text-slate-500">
                          {dec.lifecycleStage} · {dec.competingStrategies.length} sleeves scored
                        </div>
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-semibold ${
                          dec.expectedNetEdgeBps >= 3 ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {dec.expectedNetEdgeBps >= 0 ? '+' : ''}
                        {dec.expectedNetEdgeBps.toFixed(1)} bps
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-200">{dec.convictionPct}%</td>
                      <td className="py-2.5 text-slate-300 font-sans leading-snug max-w-md">
                        {dec.rationale}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
