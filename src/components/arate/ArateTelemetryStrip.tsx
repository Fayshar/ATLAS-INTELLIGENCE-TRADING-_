import React from 'react';
import {
  Activity,
  Compass,
  Layers,
  Radar,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { MarketAsset } from '../../types/atlas';
import type { MarketStateSnapshot } from '../../domain/arateEngine';
import type {
  AdaptiveArbitrationDecision,
  IntermarketSummary,
} from '../../domain/adaptiveIntelligence';
import type { TradeCandidate } from '../../domain/strategyOrchestrator';

export type ArateViewTarget =
  | 'MARKET_STATE'
  | 'TREND_REGIME'
  | 'INDICATORS'
  | 'STRUCTURE'
  | 'STRATEGY_ORCHESTRATOR'
  | 'RISK_AUTH';

export interface ArateTelemetryStripProps {
  selectedAsset: MarketAsset;
  snapshot: MarketStateSnapshot;
  candidates: TradeCandidate[];
  tracesCount: number;
  arbitration: AdaptiveArbitrationDecision | null;
  intermarket: IntermarketSummary | null;
  completedStagesCount: number;
  killSwitchActive: boolean;
  onSelectView: (view: ArateViewTarget) => void;
}

export const ArateTelemetryStrip: React.FC<ArateTelemetryStripProps> = ({
  selectedAsset,
  snapshot,
  candidates,
  tracesCount,
  arbitration,
  intermarket,
  completedStagesCount,
  killSwitchActive,
  onSelectView,
}) => {
  const gateBlocked = killSwitchActive || snapshot.noNewEntry || !snapshot.validAndFresh;
  const regimeGuarded =
    snapshot.regime.current === 'HIGH_VOL_CHOP' ||
    snapshot.regime.current === 'LIQUIDITY_VOID';

  return (
    <section
      aria-label="ARATE Telemetry Strip"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3 tabular-nums"
    >
      {/* 1. Spot Quote & Freshness Gate */}
      <button
        type="button"
        onClick={() => onSelectView('MARKET_STATE')}
        className={`${
          snapshot.validAndFresh ? 'atlas-tile-blue' : 'atlas-tile-rose'
        } rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-300 shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
              Spot &amp; Spread ({snapshot.symbol})
            </div>
            <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              ${snapshot.lastPrice.toLocaleString(undefined, {
                minimumFractionDigits: Math.min(4, selectedAsset.decimals),
                maximumFractionDigits: Math.min(4, selectedAsset.decimals),
              })}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-blue-500/15">
          <span
            className={
              snapshot.validAndFresh
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-rose-700 dark:text-rose-400 font-semibold'
            }
          >
            {snapshot.validAndFresh ? 'FRESH' : 'QUARANTINED'}
          </span>
          <span className="text-slate-600 dark:text-slate-400 truncate">
            {snapshot.spreadBps} bps · Seq #{snapshot.sequence}
          </span>
        </div>
      </button>

      {/* 2. Market Regime & Hysteresis */}
      <button
        type="button"
        onClick={() => onSelectView('TREND_REGIME')}
        className={`${
          regimeGuarded ? 'atlas-tile-amber' : 'atlas-tile-emerald'
        } rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
      >
        <div className="flex items-start justify-between gap-2">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              regimeGuarded
                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-300'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            <Compass className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
              Market Regime (Hysteresis)
            </div>
            <div
              className={`text-base font-bold font-mono tracking-tight truncate ${
                regimeGuarded
                  ? 'text-blue-700 dark:text-blue-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {snapshot.regime.current}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-emerald-500/15">
          <span className="text-slate-700 dark:text-slate-200 font-semibold truncate">
            {snapshot.regime.recommendedPolicy}
          </span>
          <span className="text-slate-600 dark:text-slate-400 shrink-0">
            {snapshot.regime.confidencePct}% · {snapshot.regime.hysteresisBars}b
          </span>
        </div>
      </button>

      {/* 3. Trend Momentum & Causal Indicators */}
      <button
        type="button"
        onClick={() => onSelectView('INDICATORS')}
        className="atlas-tile-violet rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300 shrink-0">
            {snapshot.trend.direction === 'BEARISH' ? (
              <TrendingDown className="w-4 h-4" />
            ) : (
              <TrendingUp className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
              Trend &amp; Persistence
            </div>
            <div className="text-base font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              {snapshot.trend.direction} ({snapshot.trend.strength}/100)
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-violet-500/15">
          <span className="text-violet-700 dark:text-violet-300 font-semibold truncate">
            RSI {snapshot.indicators.rsi14} · ADX {snapshot.indicators.adx14}
          </span>
          <span className="text-slate-600 dark:text-slate-400 shrink-0">
            R² {snapshot.indicators.rollingRSquared}
          </span>
        </div>
      </button>

      {/* 4. Liquidity, CVD & Structure */}
      <button
        type="button"
        onClick={() => onSelectView('STRUCTURE')}
        className="atlas-tile-cyan rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-blue-500/15 text-blue-700 dark:text-blue-300 shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
              Structure &amp; Order Flow
            </div>
            <div className="text-base font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              {snapshot.structure.lastBreak}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60">
          <span className="text-blue-700 dark:text-blue-300 font-semibold truncate">
            OFI {snapshot.liquidityOrderFlow.orderFlowImbalancePct}%
          </span>
          <span className="text-slate-600 dark:text-slate-400 shrink-0">
            POC ${snapshot.liquidityOrderFlow.volumeProfile.pocPrice}
          </span>
        </div>
      </button>

      {/* 5. Strategy Orchestrator & Arbitration */}
      <button
        type="button"
        onClick={() => onSelectView('STRATEGY_ORCHESTRATOR')}
        className="atlas-tile-amber rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="p-2 rounded-lg bg-blue-500/15 text-blue-700 dark:text-blue-300 shrink-0">
            <Radar className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
              Orchestrator &amp; Arbitration
            </div>
            <div className="text-base font-bold font-mono text-slate-900 dark:text-slate-50 tracking-tight truncate">
              {arbitration?.actionRecommendation ?? 'EVALUATING'}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60">
          <span className="text-blue-700 dark:text-blue-300 font-semibold truncate">
            {candidates.length} Cand · {tracesCount} Traces
          </span>
          <span className="text-slate-600 dark:text-slate-400 shrink-0">
            Coher {intermarket ? `${intermarket.crossAssetCoherencePct}%` : '—'}
          </span>
        </div>
      </button>

      {/* 6. Risk Guardian & 9-Stage Pipeline */}
      <button
        type="button"
        onClick={() => onSelectView('RISK_AUTH')}
        className={`${
          gateBlocked ? 'atlas-tile-rose' : 'atlas-tile-emerald'
        } rounded-xl p-3.5 text-left flex flex-col justify-between gap-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
      >
        <div className="flex items-start justify-between gap-2">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              gateBlocked
                ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400'
                : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {gateBlocked ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
              Risk Gate &amp; Pipeline
            </div>
            <div
              className={`text-base font-bold font-mono tracking-tight truncate ${
                gateBlocked
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {gateBlocked ? 'FAIL-CLOSED' : 'ARMED (L0)'}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono pt-1.5 border-t border-emerald-500/15">
          <span className="text-slate-700 dark:text-slate-200 font-semibold">
            {completedStagesCount}/9 Stages
          </span>
          <span className="text-slate-600 dark:text-slate-400">
            {snapshot.eventLatencyMs} ms
          </span>
        </div>
      </button>
    </section>
  );
};
