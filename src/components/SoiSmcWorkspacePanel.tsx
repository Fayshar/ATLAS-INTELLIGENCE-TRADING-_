import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  FlaskConical,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { MarketTimeframe } from '../domain/marketInfrastructure';
import type {
  SoiCommandCentreViewModel,
  SoiMarketSessionId,
  SoiOutputContract,
  SoiSessionConvention,
  SoiWalkForwardReplayResult,
} from '../domain/soiContracts';
import type { SmcMarketStructureSnapshot } from '../domain/smcStructureEngine';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';

interface SoiSmcWorkspacePanelProps {
  symbol: string;
  timeframe: MarketTimeframe;
  compact?: boolean;
  onRecordQuantAudit?: (action: string, details: string, isDriftIncident?: boolean) => void;
}

export const SoiSmcWorkspacePanel: React.FC<SoiSmcWorkspacePanelProps> = ({
  symbol,
  timeframe,
  compact = false,
  onRecordQuantAudit,
}) => {
  const { isAuthenticated } = useAuth();
  const [convention, setConvention] = useState<SoiSessionConvention>('FX_OTC_SESSION');
  const [primarySession, setPrimarySession] = useState<SoiMarketSessionId>('NEW_YORK');
  const [orMinutes, setOrMinutes] = useState<number>(30);
  const [soi, setSoi] = useState<SoiOutputContract | null>(null);
  const [smc, setSmc] = useState<SmcMarketStructureSnapshot | null>(null);
  const [vm, setVm] = useState<SoiCommandCentreViewModel | null>(null);
  const [replay, setReplay] = useState<SoiWalkForwardReplayResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [replaying, setReplaying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  const loadSoi = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({
          symbol,
          timeframe,
          convention,
          primarySession,
          orMinutes: String(orMinutes),
        });
        const res = await fetch(`/api/intel/soi?${qs.toString()}`);
        const data = await safeParseJson<{
          success?: boolean;
          soi?: SoiOutputContract;
          smc?: SmcMarketStructureSnapshot;
          viewModel?: SoiCommandCentreViewModel;
          error?: string;
        }>(res);
        if (!res.ok || !data.success || !data.soi || !data.smc || !data.viewModel) {
          setError(data.error || `HTTP ${res.status}`);
          return;
        }
        setSoi(data.soi);
        setSmc(data.smc);
        setVm(data.viewModel);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to fetch SOI & SMC telemetry');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [symbol, timeframe, convention, primarySession, orMinutes]
  );

  useEffect(() => {
    void loadSoi(false);
    const interval = setInterval(() => {
      void loadSoi(true);
    }, 5000);
    return () => clearInterval(interval);
  }, [loadSoi]);

  const handleRunReplay = async () => {
    setReplaying(true);
    setReplayNotice(null);
    try {
      const res = await authorizedFetch('/api/intel/soi/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          convention,
          primarySession,
          orMinutes,
          lookbackBars: 120,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        replay?: SoiWalkForwardReplayResult;
        error?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success || !data.replay) {
        setReplayNotice(
          data.reason || data.error || 'Sign in as Trader or Researcher to run causal SOI replay.'
        );
        return;
      }
      setReplay(data.replay);
      setReplayNotice(
        `Replay complete: ${data.replay.barsEvaluated} bars (${data.replay.stepsRecorded} causal steps) · Digest ${data.replay.replayDigest.slice(0, 16)} · Duplicates suppressed ${data.replay.duplicateEventsSuppressed}`
      );
      onRecordQuantAudit?.(
        'SOI_WALK_FORWARD_REPLAY',
        `${symbol} (${timeframe}): ${data.replay.stepsRecorded} steps, digest=${data.replay.replayDigest.slice(0, 12)}`,
        false
      );
    } catch (err) {
      setReplayNotice(err instanceof Error ? err.message : 'Causal replay failed');
    } finally {
      setReplaying(false);
    }
  };

  if (loading && !soi) {
    return (
      <div className="p-4 atlas-glass-panel rounded-xl text-xs font-mono text-slate-400">
        Loading Session Opening Intelligence &amp; SMC Structure for {symbol}...
      </div>
    );
  }

  if (error && !soi) {
    return (
      <div className="p-3 bg-rose-950/30 border border-rose-500/35 rounded-lg text-xs font-mono text-rose-200 flex items-center justify-between gap-2">
        <span>SOI Engine error: {error}</span>
        <button
          type="button"
          onClick={() => void loadSoi(false)}
          className="atlas-glass-subnode px-2.5 py-1 border-rose-500/40 rounded-lg text-rose-200 hover:bg-rose-900/40 whitespace-nowrap shrink-0"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!soi || !smc || !vm) return null;

  if (compact) {
    return (
      <div className="p-4 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-200">
            <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span className="font-semibold">Session Opening Intelligence &amp; SMC</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-blue-300 font-semibold">{vm.fsmState}</span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400 tabular-nums">
              {vm.nextTransitionLabel} in {vm.countdownDisplay}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] tabular-nums">
            <span
              className={
                vm.hypothesis === 'BULLISH'
                  ? 'text-emerald-300 font-semibold'
                  : vm.hypothesis === 'BEARISH'
                  ? 'text-rose-300 font-semibold'
                  : 'text-blue-300 font-semibold'
              }
            >
              SOI {vm.hypothesis} ({vm.confidencePct}% conf / {vm.uncertaintyPct}% unc)
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400">Read-Only</span>
          </div>
        </div>

        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50 tabular-nums">
          <div className="p-2.5">
            <div className="text-[10px] text-slate-400">Opening Range ({vm.openingRangeSummary.statusLabel})</div>
            <div className="text-slate-100 font-semibold mt-0.5">{vm.openingRangeSummary.rangeLowHighText}</div>
            <div className="text-[10px] text-blue-300">{vm.openingRangeSummary.breakoutStatus}</div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] text-slate-400">Protected Low / High</div>
            <div className="text-emerald-300 font-semibold mt-0.5 truncate">L: {vm.smcSummary.protectedLowText}</div>
            <div className="text-rose-300 text-[10px] truncate">H: {vm.smcSummary.protectedHighText}</div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] text-slate-400">SMC Bias &amp; Two-Close Rule</div>
            <div className="text-slate-100 font-semibold mt-0.5">{vm.smcSummary.structuralBias} (HTF {vm.smcSummary.higherTimeframeBias})</div>
            <div className="text-[10px] text-slate-300 truncate">{vm.smcSummary.twoCloseHeadline}</div>
          </div>
          <div className="p-2.5">
            <div className="text-[10px] text-slate-400">Liquidity &amp; Data Health</div>
            <div className={vm.liquiditySummary.spreadAnomaly ? 'text-rose-300 font-semibold mt-0.5' : 'text-slate-100 font-semibold mt-0.5'}>
              {vm.liquiditySummary.spreadText}
            </div>
            <div className="text-[10px] text-slate-400">{vm.smcSummary.qualifiedObsCount} 5-Box OBs · {vm.smcSummary.poolsCount} Pools</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 tabular-nums pt-0.5">
          {vm.clocks.slice(0, 5).map((clk, idx) => (
            <React.Fragment key={clk.id}>
              {idx > 0 && <span className="text-slate-700" aria-hidden="true">·</span>}
              <span>
                <span className="text-slate-300">{clk.id}</span> {clk.hhmmss}{' '}
                <span className="text-slate-500">({clk.offsetLabel} {clk.dstBadge})</span>
              </span>
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* SOI Control Strip */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-blue-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-100">
                Session Opening Intelligence (SOI v1.0) · Smart Money Concepts Structure
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-slate-400 tabular-nums">
              <span>{soi.symbol} ({soi.timeframe})</span>
              <span aria-hidden="true">·</span>
              <span className="text-blue-300 font-semibold">{vm.fsmState}</span>
              <span aria-hidden="true">·</span>
              <span>{vm.nextTransitionLabel}: {vm.countdownDisplay}</span>
              <span aria-hidden="true">·</span>
              <span>Permission: {soi.executionPermission}</span>
              <span aria-hidden="true">·</span>
              <span>Live Trading: Disabled</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <select
              aria-label="Session Convention"
              value={convention}
              onChange={(e) => setConvention(e.target.value as SoiSessionConvention)}
              className="atlas-input px-2.5 py-1.5 rounded-lg"
            >
              <option value="FX_OTC_SESSION">FX OTC Session</option>
              <option value="EXCHANGE_CASH_HOURS">Exchange Cash Hours</option>
            </select>

            <select
              aria-label="Primary Session"
              value={primarySession}
              onChange={(e) => setPrimarySession(e.target.value as SoiMarketSessionId)}
              className="atlas-input px-2.5 py-1.5 rounded-lg"
            >
              <option value="SYDNEY">Sydney</option>
              <option value="TOKYO">Tokyo</option>
              <option value="LONDON">London</option>
              <option value="NEW_YORK">New York</option>
            </select>

            <select
              aria-label="Opening Range Minutes"
              value={orMinutes}
              onChange={(e) => setOrMinutes(Number(e.target.value))}
              className="atlas-input px-2.5 py-1.5 rounded-lg"
            >
              <option value={15}>OR 15m</option>
              <option value={30}>OR 30m</option>
              <option value={60}>OR 60m</option>
            </select>

            <button
              type="button"
              onClick={() => void handleRunReplay()}
              disabled={replaying || !isAuthenticated}
              title={!isAuthenticated ? 'Sign in to run deterministic walk-forward replay' : 'Run causal SOI replay'}
              className="atlas-btn-primary px-3.5 py-1.5 rounded-lg disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>{replaying ? 'Replaying...' : 'Run Walk-Forward Replay'}</span>
            </button>

            <button
              type="button"
              onClick={() => void loadSoi(false)}
              className="atlas-glass-subnode px-3 py-1.5 rounded-lg text-slate-200 hover:border-blue-500/50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {replayNotice && (
          <div className="p-2.5 border border-blue-500/25 bg-slate-500/[0.04] rounded-lg text-xs font-mono text-blue-200 tabular-nums">
            {replayNotice}
          </div>
        )}
      </div>

      {/* DST-Aware World Market Clocks */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Pipeline 1 &amp; 2 · DST-Aware World Session Clocks &amp; 7-State FSM
          </h4>
          <span className="text-xs font-mono text-slate-400">
            {soi.sessionStateMachine.reasonCode} — {soi.sessionStateMachine.reasonDetail}
          </span>
        </div>

        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-x divide-y xl:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
          {vm.clocks.map((clk) => (
            <div key={clk.id} className="p-3 space-y-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-200 font-semibold truncate">{clk.id}</span>
                <span
                  className={
                    clk.status === 'CLOSED'
                      ? 'text-slate-500 text-[10px]'
                      : clk.status === 'OVERLAP' || clk.status === 'OPENING_RANGE'
                      ? 'text-blue-300 text-[10px] font-semibold'
                      : 'text-emerald-300 text-[10px]'
                  }
                >
                  {clk.status}
                </span>
              </div>
              <div className="text-sm text-slate-100 font-bold">{clk.hhmmss}</div>
              <div className="text-[10px] text-slate-400 truncate">
                {clk.offsetLabel} · {clk.dstBadge}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Pipelines 3, 4, 5, 6 Summary Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Opening Range + Data Quality */}
        <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Pipelines 3 &amp; 4 · Feed Quality Audit &amp; Opening Range
            </h4>
            <span className={`text-xs font-mono font-semibold ${soi.dataQuality.isHealthy ? 'text-emerald-300' : 'text-rose-300'}`}>
              {soi.dataQuality.isHealthy ? 'FEED HEALTHY' : 'FEED DEGRADED'}
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">Opening Price</div>
              <div className="text-slate-100 font-semibold">{vm.openingRangeSummary.openingPriceText}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">OR Low – High</div>
              <div className="text-blue-300 font-semibold">{vm.openingRangeSummary.rangeLowHighText}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">OR Size / Expansion</div>
              <div className="text-slate-100 font-semibold">{vm.openingRangeSummary.expansionText}</div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">Completeness / Drift</div>
              <div className="text-slate-100 font-semibold">
                {Math.round(soi.dataQuality.completenessRatio * 100)}% · {soi.dataQuality.clockDriftSeconds}s
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">Prev Session H / L</div>
              <div className="text-slate-200 font-semibold">
                {soi.openingRange.referenceLevels.prevSessionHigh ?? '--'} / {soi.openingRange.referenceLevels.prevSessionLow ?? '--'}
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">Asian Session H / L</div>
              <div className="text-slate-200 font-semibold">
                {soi.openingRange.referenceLevels.asianSessionHigh ?? '--'} / {soi.openingRange.referenceLevels.asianSessionLow ?? '--'}
              </div>
            </div>
          </div>
          {soi.dataQuality.unavailableFields.length > 0 && (
            <div className="text-[11px] font-mono text-blue-300">
              Unavailable Telemetry (Explicitly Gated): {soi.dataQuality.unavailableFields.join(', ')}
            </div>
          )}
        </div>

        {/* Liquidity + Volatility + Hypothesis */}
        <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Pipelines 5 &amp; 6 · Liquidity, Volatility &amp; SOI Hypothesis
            </h4>
            <span
              className={`text-xs font-mono font-bold ${
                soi.hypothesis === 'BULLISH'
                  ? 'text-emerald-300'
                  : soi.hypothesis === 'BEARISH'
                  ? 'text-rose-300'
                  : 'text-blue-300'
              }`}
            >
              {soi.hypothesis} ({vm.confidencePct}% conf)
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">Spread vs Median</div>
              <div className={soi.liquidity.abnormalSpreadSpike ? 'text-rose-300 font-semibold' : 'text-slate-100 font-semibold'}>
                {soi.liquidity.currentSpreadBps} bps ({soi.liquidity.spreadRatio}x)
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">ATR14 / Regime</div>
              <div className="text-slate-100 font-semibold">
                {soi.volatility.atr14 ?? 'N/A'} ({soi.volatility.volatilityRegime})
              </div>
            </div>
            <div className="p-2.5">
              <div className="text-[10px] text-slate-400">Realized Ann. Vol</div>
              <div className="text-slate-100 font-semibold">
                {soi.volatility.realizedAnnualizedVolPct !== null ? `${soi.volatility.realizedAnnualizedVolPct}%` : 'N/A'}
              </div>
            </div>
          </div>
          <div className="space-y-1 text-xs font-mono text-slate-300">
            {soi.rationale.map((r, i) => (
              <div key={i}>• {r}</div>
            ))}
          </div>
        </div>
      </div>

      {/* SMC Market Structure Deep Board */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Smart Money Concepts (SMC) · Protected Swings, Two-Close Rule &amp; Five-Box OB Checklist
            </h4>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              Bias {smc.structuralBias} · HTF {smc.higherTimeframeBias} · Active Invalidation {vm.smcSummary.invalidationText} · Snapshot {smc.snapshotHash}
            </p>
          </div>
          <div className="text-xs font-mono text-blue-300 tabular-nums">
            {smc.fairValueGaps.filter((g) => !g.mitigated).length} Open FVG · {smc.rejectionBlocks.length} Rejection Blocks
          </div>
        </div>

        {/* Two-Close Breakout Evaluations */}
        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
              <tr>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Boundary Level</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Closes Beyond</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Rule Assessment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
              {smc.twoCloseBreakouts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-3 px-3.5 text-slate-500">
                    No active Equal Highs/Lows or OR boundary breakouts detected yet.
                  </td>
                </tr>
              ) : (
                smc.twoCloseBreakouts.map((tc, i) => (
                  <tr key={`${tc.levelLabel}-${i}`} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5 text-slate-100 font-semibold">
                      {tc.levelLabel} ({tc.boundaryPrice})
                    </td>
                    <td
                      className={`py-2.5 px-3.5 font-semibold ${
                        tc.status === 'CONFIRMED_TWO_CLOSE_BREAKOUT'
                          ? 'text-emerald-300'
                          : tc.status === 'TRAP_STOP_RUN'
                          ? 'text-rose-300'
                          : 'text-blue-300'
                      }`}
                    >
                      {tc.status}
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-200">{tc.consecutiveClosesBeyond} / 2</td>
                    <td className="py-2.5 px-3.5 font-sans text-slate-300">{tc.explanation}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Five-Box Order Block Qualification Checklist */}
        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
              <tr>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Order Block</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Zone</th>
                <th className="py-2.5 px-3.5 text-center whitespace-nowrap">1. Disp</th>
                <th className="py-2.5 px-3.5 text-center whitespace-nowrap">2. Sweep</th>
                <th className="py-2.5 px-3.5 text-center whitespace-nowrap">3. BOS</th>
                <th className="py-2.5 px-3.5 text-center whitespace-nowrap">4. Induce</th>
                <th className="py-2.5 px-3.5 text-center whitespace-nowrap">5. HTF</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
              {smc.qualifiedFiveBoxObs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-3 px-3.5 text-slate-500">
                    No active Order Blocks awaiting retest on current lookback.
                  </td>
                </tr>
              ) : (
                smc.qualifiedFiveBoxObs.map((ob) => (
                  <tr key={ob.obId} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5">
                      <span className={ob.direction === 'BULLISH' ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                        {ob.obId}
                      </span>
                      <div className="text-[10px] text-slate-400">{ob.state}</div>
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-200 whitespace-nowrap">
                      {ob.zoneLow} – {ob.zoneHigh}
                    </td>
                    <td className="py-2.5 px-3.5 text-center">{ob.checklist.strongDisplacement ? 'PASS' : '--'}</td>
                    <td className="py-2.5 px-3.5 text-center">{ob.checklist.priorLiquiditySweep ? 'PASS' : '--'}</td>
                    <td className="py-2.5 px-3.5 text-center">{ob.checklist.breakOfStructure ? 'PASS' : '--'}</td>
                    <td className="py-2.5 px-3.5 text-center">{ob.checklist.engineeredLiquidityOnReturn ? 'PASS' : '--'}</td>
                    <td className="py-2.5 px-3.5 text-center">{ob.checklist.higherTimeframeAlignment ? 'PASS' : '--'}</td>
                    <td className={`py-2.5 px-3.5 text-right font-bold whitespace-nowrap ${ob.checklist.qualified ? 'text-emerald-300' : 'text-blue-300'}`}>
                      {ob.checklist.score}/5 {ob.checklist.qualified ? '(QUALIFIED)' : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 5-Step Pre-Trade Checklist */}
        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs">
          {smc.preTradeWorkflow.map((st) => (
            <div key={st.stepNumber} className="p-3 space-y-1">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-300 font-semibold">Step {st.stepNumber}</span>
                <span
                  className={
                    st.status === 'COMPLETE'
                      ? 'text-emerald-300'
                      : st.status === 'WARNING'
                      ? 'text-blue-300'
                      : 'text-slate-400'
                  }
                >
                  {st.status}
                </span>
              </div>
              <div className="font-semibold text-slate-100">{st.title}</div>
              <p className="text-[11px] text-slate-400">{st.finding}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Pipeline 7: Cross-Session Statistical Relations (70/30 OOS + Binomial p) & Critical Fact Check */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Pipeline 7 · Cross-Session Statistical Relations (70/30 OOS &amp; Exact Binomial Test)
            </h4>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              Requires n &ge; 10, OOS &ge; 5, regime consistency, and two-sided p &lt; 0.05 before flagging significance.
            </p>
          </div>
          <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Relation</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Train / OOS</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">p-Value</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Significance Gate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                {soi.sessionRelations.map((rel) => (
                  <tr key={rel.relationType} className="hover:bg-blue-500/5">
                    <td className="py-2.5 px-3.5">
                      <div className="text-slate-100 font-semibold">{rel.relationType}</div>
                      <div className="text-[10px] font-sans text-slate-400">{rel.label}</div>
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-200">
                      {rel.trainHitRatePct}% ({rel.trainCount}) / {rel.oosHitRatePct}% ({rel.oosCount})
                    </td>
                    <td className="py-2.5 px-3.5 text-blue-300">{rel.pValueTwoSided}</td>
                    <td className="py-2.5 px-3.5">
                      <span className={rel.statisticallySignificant ? 'text-emerald-300 font-semibold' : 'text-blue-300'}>
                        {rel.statisticallySignificant ? 'SIGNIFICANT' : 'WITHHELD'}
                      </span>
                      <div className="text-[10px] text-slate-400">{rel.gatingReason}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-blue-400 shrink-0" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Epistemic Guardrails &amp; Invalidation Criteria
            </h4>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
            {smc.criticalFactCheckNotes.map((note, idx) => (
              <div key={idx} className="py-2 first:pt-0 text-blue-200/90">
                {note}
              </div>
            ))}
          </div>
          <div className="space-y-1.5 text-[11px] font-mono text-rose-300 pt-1">
            {soi.invalidationConditions.map((inv, idx) => (
              <div key={idx}>• {inv}</div>
            ))}
          </div>
          {replay && (
            <div className="p-2.5 bg-emerald-950/25 border border-emerald-500/30 rounded-lg text-xs font-mono text-emerald-200 flex items-center gap-2 tabular-nums">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Causal Replay Verified · Digest {replay.replayDigest.slice(0, 16)} · {replay.stepsRecorded} steps
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
