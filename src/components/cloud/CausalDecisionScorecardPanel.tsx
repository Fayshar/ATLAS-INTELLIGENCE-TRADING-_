import React, { useState } from 'react';
import { RefreshCw, Compass, Users, Scale, Gauge, ShieldAlert } from 'lucide-react';
import type { CausalDecisionScorecard } from '../../domain/causalDecisionScorecard';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';
import { CausalIntelligenceFlowDiagram } from '../charts/AtlasSystemDiagrams';

interface CausalDecisionScorecardPanelProps {
  scorecard: CausalDecisionScorecard | null;
  isAuthenticated: boolean;
  onScorecardUpdated: (next: CausalDecisionScorecard) => void;
  onStatusMessage: (msg: string) => void;
  onErrorMessage: (msg: string) => void;
}

function fmtUsd(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

function fmtPct(value: number, signed = false): string {
  const sign = signed && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

function formatLabel(raw: string): string {
  return raw.replace(/_/g, ' ');
}

function calibrationColor(status: CausalDecisionScorecard['calibration']['status']): string {
  switch (status) {
    case 'CALIBRATED':
      return 'text-emerald-400';
    case 'DRIFT_CAUTION':
      return 'text-amber-300';
    case 'DEGRADED':
      return 'text-rose-400';
    default:
      return 'text-blue-300';
  }
}

function driverColor(
  driver: CausalDecisionScorecard['attributions'][number]['primaryDriver']
): string {
  switch (driver) {
    case 'TREND_CAPTURE':
      return 'text-emerald-400';
    case 'COST_DRAG_EROSION':
      return 'text-amber-300';
    case 'ADVERSE_EXCURSION':
      return 'text-rose-400';
    default:
      return 'text-slate-300';
  }
}

function inferenceColor(
  inference: CausalDecisionScorecard['participants']['signals'][number]['inference']
): string {
  switch (inference) {
    case 'ACCUMULATION_PRESSURE':
      return 'text-emerald-400';
    case 'DISTRIBUTION_PRESSURE':
      return 'text-rose-400';
    case 'EXHAUSTION_VETO':
      return 'text-amber-300';
    case 'DATA_INTEGRITY_HOLD':
      return 'text-blue-300';
    default:
      return 'text-slate-300';
  }
}

export const CausalDecisionScorecardPanel: React.FC<CausalDecisionScorecardPanelProps> = ({
  scorecard,
  isAuthenticated,
  onScorecardUpdated,
  onStatusMessage,
  onErrorMessage,
}) => {
  const [refreshing, setRefreshing] = useState(false);
  const [showAllAttributions, setShowAllAttributions] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await authorizedFetch('/api/cloud/autonomy/causal-scorecard');
      const data = await safeParseJson<{
        success?: boolean;
        scorecard?: CausalDecisionScorecard;
        causalScorecard?: CausalDecisionScorecard;
        reason?: string;
      }>(res);
      const next = data?.scorecard ?? data?.causalScorecard;
      if (!res.ok || !next) {
        onErrorMessage(data?.reason ?? 'Unable to refresh causal decision scorecard.');
        return;
      }
      onScorecardUpdated(next);
      onStatusMessage(
        `Causal scorecard refreshed (${next.decisions.closedTradesCount} closed fills, status ${next.calibration.status}).`
      );
    } catch (err) {
      onErrorMessage(
        err instanceof Error ? err.message : 'Network error refreshing causal scorecard.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  if (!scorecard) {
    return null;
  }

  const { capitalFlow, participants, calibration, decisions, attributions, recommendations } =
    scorecard;
  const topVeto = decisions.vetoesByStep[0] ?? null;
  const visibleAttributions = showAllAttributions ? attributions : attributions.slice(0, 8);

  return (
    <div className="atlas-glass-panel border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Scale className="w-4 h-4 text-blue-300 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100">
              5-Pillar Causal Attribution &amp; Decision Scorecard
            </h2>
            <span
              className={`text-[11px] font-mono font-bold tabular-nums ${calibrationColor(
                calibration.status
              )}`}
            >
              {formatLabel(calibration.status)}
            </span>
          </div>
          <p className="text-[11px] font-mono text-slate-400">
            {scorecard.epistemicDisclaimer}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[11px] font-mono text-slate-400 tabular-nums hidden sm:inline">
            Eval {scorecard.evaluatedAtIso.slice(11, 19)} UTC
          </span>
          {isAuthenticated && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              className="px-3 py-1.5 rounded-lg atlas-glass-subnode border-slate-500/40 text-xs font-mono text-slate-200 hover:text-white whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          )}
        </div>
      </div>

      {/* Live 5-Pillar Closed-Loop Intelligence Flow */}
      <CausalIntelligenceFlowDiagram scorecard={scorecard} />

      {/* 5-Pillar Summary Strip */}
      <div className="px-5 py-3 grid grid-cols-2 md:grid-cols-5 gap-4 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] font-mono text-xs tabular-nums">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 uppercase">
            <Compass className="w-3 h-3 text-blue-300 shrink-0" />
            <span>1. Capital Flow</span>
          </div>
          <div className="text-slate-100 font-semibold truncate">
            {formatLabel(capitalFlow.regimeTone)}
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            {capitalFlow.leaderCategory ?? '—'} / {capitalFlow.laggardCategory ?? '—'} ·{' '}
            {capitalFlow.epistemicBasis}
          </div>
        </div>

        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 uppercase">
            <Users className="w-3 h-3 text-blue-300 shrink-0" />
            <span>2. Participants</span>
          </div>
          <div className="text-slate-100 font-semibold">
            {participants.observedCount} tracked · {participants.exhaustionVetoCount} veto
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            {participants.integrityHoldCount} hold · {participants.epistemicBasis}
          </div>
        </div>

        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 uppercase">
            <Scale className="w-3 h-3 text-blue-300 shrink-0" />
            <span>3. Net Expectancy</span>
          </div>
          <div
            className={`font-semibold ${
              decisions.netExpectancyUsd > 0
                ? 'text-emerald-400'
                : decisions.netExpectancyUsd < 0
                ? 'text-rose-400'
                : 'text-slate-100'
            }`}
          >
            {fmtUsd(decisions.netExpectancyUsd)} / trade
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            WR {decisions.winRatePct.toFixed(1)}% · PF{' '}
            {decisions.profitFactor === null ? 'INF' : decisions.profitFactor.toFixed(2)} · Drag{' '}
            {decisions.costDragPctOfGross.toFixed(1)}%
          </div>
        </div>

        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 uppercase">
            <Gauge className="w-3 h-3 text-blue-300 shrink-0" />
            <span>4. Calibration</span>
          </div>
          <div className="text-slate-100 font-semibold">
            {calibration.closedFillsCount}/{calibration.requiredOosSample} fills ·{' '}
            {calibration.shadowBarsCount}/{calibration.requiredShadowBars} bars
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            ECE {calibration.bestEce.toFixed(3)} · PSI {calibration.maxPsi.toFixed(3)} · PBO{' '}
            {calibration.cscvPbo.toFixed(2)}
          </div>
        </div>

        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 uppercase">
            <ShieldAlert className="w-3 h-3 text-blue-300 shrink-0" />
            <span>5. Vetoes</span>
          </div>
          <div className="text-slate-100 font-semibold">{decisions.totalVetoes} rejected</div>
          <div className="text-[10px] text-slate-400 truncate">
            Top: {topVeto ? `${topVeto.step} (${topVeto.count})` : 'None'}
          </div>
        </div>
      </div>

      {/* Capital Flow & Participant Inferences */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-300/70 dark:divide-slate-700/60 border-b border-slate-300/70 dark:border-slate-700/60">
        {/* Capital Flow Table */}
        <div className="p-4 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">
              Capital Rotation by Class
            </h3>
            <span className="text-[10px] font-mono text-slate-400">
              {capitalFlow.epistemicBasis}
            </span>
          </div>
          {capitalFlow.categories.length === 0 ? (
            <p className="text-xs font-mono text-slate-400 py-2">No asset snapshots available.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="text-[10px] text-slate-400 border-b border-slate-300/50 dark:border-slate-700/60">
                    <th className="py-1.5 pr-2 font-medium">Category</th>
                    <th className="py-1.5 px-2 text-right font-medium">Pairs</th>
                    <th className="py-1.5 px-2 text-right font-medium">Avg 24h</th>
                    <th className="py-1.5 px-2 text-right font-medium">Share</th>
                    <th className="py-1.5 pl-2 text-right font-medium">Proxy Read</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/20 dark:divide-slate-700/40">
                  {capitalFlow.categories.map((row) => (
                    <tr key={row.category}>
                      <td className="py-1.5 pr-2 text-slate-200">{row.category}</td>
                      <td className="py-1.5 px-2 text-right text-slate-400">
                        {row.instrumentCount}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right ${
                          row.avgChange24hPct > 0
                            ? 'text-emerald-400'
                            : row.avgChange24hPct < 0
                            ? 'text-rose-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {fmtPct(row.avgChange24hPct, true)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-300">
                        {fmtPct(row.portfolioSharePct)}
                      </td>
                      <td
                        className={`py-1.5 pl-2 text-right font-semibold ${
                          row.direction === 'INFLOW_LEAD'
                            ? 'text-emerald-400'
                            : row.direction === 'OUTFLOW_LAG'
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {formatLabel(row.direction)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Participant Inferences Table */}
        <div className="p-4 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">
              Inferred Participant Pressure
            </h3>
            <span className="text-[10px] font-mono text-slate-400">
              INFERRED_FROM_OBSERVED_BARS
            </span>
          </div>
          {participants.signals.length === 0 ? (
            <p className="text-xs font-mono text-slate-400 py-2">
              Awaiting closed-bar MCDE snapshots.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-52 overflow-y-auto">
              <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="text-[10px] text-slate-400 border-b border-slate-300/50 dark:border-slate-700/60">
                    <th className="py-1.5 pr-2 font-medium">Symbol</th>
                    <th className="py-1.5 px-2 font-medium">Inference</th>
                    <th className="py-1.5 px-2 text-right font-medium">Pressure</th>
                    <th className="py-1.5 px-2 text-right font-medium">Conf</th>
                    <th className="py-1.5 pl-2 text-right font-medium">Basis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/20 dark:divide-slate-700/40">
                  {participants.signals.slice(0, 12).map((sig) => (
                    <tr key={sig.symbol} title={sig.falsificationNote}>
                      <td className="py-1.5 pr-2 text-slate-100 font-semibold">{sig.symbol}</td>
                      <td className={`py-1.5 px-2 ${inferenceColor(sig.inference)}`}>
                        <div>{formatLabel(sig.inference)}</div>
                        <div className="text-[10px] text-slate-400 font-normal truncate max-w-[220px]">
                          {sig.falsificationNote}
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-200">
                        {sig.netPressure >= 0 ? '+' : ''}
                        {sig.netPressure.toFixed(3)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-300">
                        {sig.confidencePct}%
                      </td>
                      <td className="py-1.5 pl-2 text-right text-[10px] text-slate-400">
                        {sig.epistemicBasis === 'OBSERVED_EVIDENCE' ? 'OBSERVED' : 'INFERRED'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Regime Expectancy & Risk Guardian Vetoes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-300/70 dark:divide-slate-700/60 border-b border-slate-300/70 dark:border-slate-700/60">
        {/* Regime Expectancy */}
        <div className="p-4 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">
              Expectancy by Market Regime
            </h3>
            <span className="text-[10px] font-mono text-slate-400 tabular-nums">
              Gross {fmtUsd(decisions.grossRealizedPnlUsd)} · Costs -
              ${(decisions.totalFeesUsd + decisions.estimatedSlippageUsd).toFixed(2)}
            </span>
          </div>
          {decisions.regimeBreakdown.length === 0 ? (
            <p className="text-xs font-mono text-slate-400 py-2">
              No closed paper fills attributed yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="text-[10px] text-slate-400 border-b border-slate-300/50 dark:border-slate-700/60">
                    <th className="py-1.5 pr-2 font-medium">Regime</th>
                    <th className="py-1.5 px-2 text-right font-medium">Trades</th>
                    <th className="py-1.5 px-2 text-right font-medium">Win%</th>
                    <th className="py-1.5 px-2 text-right font-medium">Net PnL</th>
                    <th className="py-1.5 px-2 text-right font-medium">Exp/Trade</th>
                    <th className="py-1.5 pl-2 text-right font-medium">Avg R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/20 dark:divide-slate-700/40">
                  {decisions.regimeBreakdown.map((row) => (
                    <tr key={row.regime}>
                      <td className="py-1.5 pr-2 text-slate-200">{row.regime}</td>
                      <td className="py-1.5 px-2 text-right text-slate-300">{row.tradesCount}</td>
                      <td className="py-1.5 px-2 text-right text-slate-300">
                        {row.winRatePct.toFixed(1)}%
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right ${
                          row.netPnlUsd > 0
                            ? 'text-emerald-400'
                            : row.netPnlUsd < 0
                            ? 'text-rose-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {fmtUsd(row.netPnlUsd)}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right font-semibold ${
                          row.expectancyUsd > 0
                            ? 'text-emerald-400'
                            : row.expectancyUsd < 0
                            ? 'text-rose-400'
                            : 'text-slate-300'
                        }`}
                      >
                        {fmtUsd(row.expectancyUsd)}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-slate-300">
                        {row.avgR === null ? '—' : `${row.avgR.toFixed(2)}R`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Veto Breakdown */}
        <div className="p-4 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">
              Risk Guardian Veto Breakdown
            </h3>
            <span className="text-[10px] font-mono text-slate-400 tabular-nums">
              {decisions.totalVetoes} total rejections
            </span>
          </div>
          {decisions.vetoesByStep.length === 0 ? (
            <p className="text-xs font-mono text-slate-400 py-2">
              No Risk Guardian vetoes recorded in window.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="text-[10px] text-slate-400 border-b border-slate-300/50 dark:border-slate-700/60">
                    <th className="py-1.5 pr-2 font-medium">Failed Gate</th>
                    <th className="py-1.5 px-2 text-right font-medium">Count</th>
                    <th className="py-1.5 pl-2 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/20 dark:divide-slate-700/40">
                  {decisions.vetoesByStep.map((row) => (
                    <tr key={row.step}>
                      <td className="py-1.5 pr-2 text-slate-200">{row.step}</td>
                      <td className="py-1.5 px-2 text-right text-amber-300 font-semibold">
                        {row.count}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-slate-300">
                        {row.sharePct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Closed-Trade Causal Attributions */}
      <div className="p-4 space-y-2 border-b border-slate-300/70 dark:border-slate-700/60">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-xs font-semibold text-slate-100">
            Recent Closed-Trade Causal Attributions
          </h3>
          {attributions.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAllAttributions((v) => !v)}
              className="text-[11px] font-mono text-blue-300 hover:text-blue-200"
            >
              {showAllAttributions ? 'Show latest 8' : `Show all ${attributions.length}`}
            </button>
          )}
        </div>

        {attributions.length === 0 ? (
          <p className="text-xs font-mono text-slate-400 py-1">
            No closed fills yet — causal attribution populates automatically on every paper exit.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="text-[10px] text-slate-400 border-b border-slate-300/50 dark:border-slate-700/60">
                  <th className="py-1.5 pr-2 font-medium">Symbol</th>
                  <th className="py-1.5 px-2 font-medium">Side</th>
                  <th className="py-1.5 px-2 font-medium">Strategy</th>
                  <th className="py-1.5 px-2 font-medium">Regime</th>
                  <th className="py-1.5 px-2 text-right font-medium">Gross</th>
                  <th className="py-1.5 px-2 text-right font-medium">Fees+Slip</th>
                  <th className="py-1.5 px-2 text-right font-medium">Net</th>
                  <th className="py-1.5 px-2 text-right font-medium">R</th>
                  <th className="py-1.5 pl-2 font-medium">Primary Driver</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/20 dark:divide-slate-700/40">
                {visibleAttributions.map((a) => (
                  <tr key={a.fillId}>
                    <td className="py-1.5 pr-2 text-slate-100 font-semibold">{a.symbol}</td>
                    <td className="py-1.5 px-2 text-slate-300">{a.side}</td>
                    <td className="py-1.5 px-2 text-slate-300 truncate max-w-[140px]">
                      {a.strategyId}
                    </td>
                    <td className="py-1.5 px-2 text-slate-400">{a.regime}</td>
                    <td className="py-1.5 px-2 text-right text-slate-300">
                      {fmtUsd(a.grossRealizedPnlUsd)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-amber-300">
                      -${(a.feeUsd + a.estimatedSlippageUsd).toFixed(2)}
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        a.netPnlAfterCostsUsd > 0
                          ? 'text-emerald-400'
                          : a.netPnlAfterCostsUsd < 0
                          ? 'text-rose-400'
                          : 'text-slate-300'
                      }`}
                    >
                      {fmtUsd(a.netPnlAfterCostsUsd)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-300">
                      {a.realizedR === null ? '—' : `${a.realizedR.toFixed(2)}R`}
                    </td>
                    <td className={`py-1.5 pl-2 font-semibold ${driverColor(a.primaryDriver)}`}>
                      {formatLabel(a.primaryDriver)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Deterministic Adaptive Recommendations */}
      <div className="px-5 py-3 bg-blue-500/[0.05] space-y-1.5">
        <div className="text-[10px] font-mono uppercase tracking-wider text-blue-300 font-semibold">
          Deterministic Adaptive Guidance (Fed to L2 Self-Evolution Loop)
        </div>
        <ul className="space-y-1 text-xs font-mono text-slate-200 list-disc list-inside">
          {recommendations.map((rec, idx) => (
            <li key={`${idx}-${rec.slice(0, 18)}`}>{rec}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};
