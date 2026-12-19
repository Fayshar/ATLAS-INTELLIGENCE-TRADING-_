import React, { useMemo } from 'react';
import { GitCompare } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  compareBacktestExperiments,
  type BacktestExperimentResult,
} from '../../domain/strategyBacktester';

interface BacktestComparePanelProps {
  runs: BacktestExperimentResult[];
  baselineId: string | null;
  candidateId: string | null;
  onSelectBaseline: (id: string) => void;
  onSelectCandidate: (id: string) => void;
  onRunBacktest: () => void;
}

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--atlas-surface-input)',
  borderColor: 'var(--atlas-border-glow)',
  color: 'var(--atlas-text-primary)',
  borderRadius: '8px',
  fontSize: '11px',
  fontFamily: 'monospace',
};

export const BacktestComparePanel: React.FC<BacktestComparePanelProps> = ({
  runs,
  baselineId,
  candidateId,
  onSelectBaseline,
  onSelectCandidate,
  onRunBacktest,
}) => {
  const baseline = useMemo(
    () => runs.find((r) => r.experimentId === baselineId) ?? runs[1] ?? runs[0] ?? null,
    [runs, baselineId]
  );
  const candidate = useMemo(
    () => runs.find((r) => r.experimentId === candidateId) ?? runs[0] ?? null,
    [runs, candidateId]
  );

  const comparison = useMemo(() => {
    if (!baseline || !candidate) return null;
    return compareBacktestExperiments(baseline, candidate);
  }, [baseline, candidate]);

  if (runs.length < 2 || !baseline || !candidate || !comparison) {
    return (
      <div className="p-8 atlas-glass-panel rounded-xl text-center space-y-3">
        <GitCompare className="w-7 h-7 text-blue-700 dark:text-blue-400 mx-auto" />
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Side-by-Side Experiment Comparison
        </h3>
        <p className="text-xs font-mono text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
          Run at least two backtest experiments (for example, adjust SL/TP or cost assumptions and click Run Walk-Forward Backtest) to compare OOS retention, drawdown deltas, and cumulative return curves.
        </p>
        <button
          type="button"
          onClick={onRunBacktest}
          className="px-4 py-2 text-xs font-semibold atlas-btn-primary rounded-lg"
        >
          Run Candidate Variation
        </button>
      </div>
    );
  }

  const rows = [
    {
      label: 'Total Return %',
      base: `${baseline.metrics.totalReturnPct}%`,
      cand: `${candidate.metrics.totalReturnPct}%`,
      delta: `${comparison.deltas.totalReturnPct >= 0 ? '+' : ''}${comparison.deltas.totalReturnPct}%`,
      good: comparison.deltas.totalReturnPct >= 0,
    },
    {
      label: 'Full-Sample Sharpe',
      base: baseline.metrics.sharpeRatio.toFixed(2),
      cand: candidate.metrics.sharpeRatio.toFixed(2),
      delta: `${comparison.deltas.sharpeRatio >= 0 ? '+' : ''}${comparison.deltas.sharpeRatio.toFixed(2)}`,
      good: comparison.deltas.sharpeRatio >= 0,
    },
    {
      label: 'Out-of-Sample Sharpe',
      base: baseline.walkForward.outOfSampleSharpe.toFixed(2),
      cand: candidate.walkForward.outOfSampleSharpe.toFixed(2),
      delta: `${comparison.deltas.outOfSampleSharpe >= 0 ? '+' : ''}${comparison.deltas.outOfSampleSharpe.toFixed(2)}`,
      good: comparison.deltas.outOfSampleSharpe >= 0,
    },
    {
      label: 'Max Drawdown %',
      base: `-${baseline.metrics.maxDrawdownPct.toFixed(2)}%`,
      cand: `-${candidate.metrics.maxDrawdownPct.toFixed(2)}%`,
      delta: `${comparison.deltas.maxDrawdownPct >= 0 ? '+' : ''}${comparison.deltas.maxDrawdownPct.toFixed(2)}%`,
      good: comparison.deltas.maxDrawdownPct <= 0,
    },
    {
      label: 'Profit Factor',
      base: baseline.metrics.profitFactor.toFixed(2),
      cand: candidate.metrics.profitFactor.toFixed(2),
      delta: `${comparison.deltas.profitFactor >= 0 ? '+' : ''}${comparison.deltas.profitFactor.toFixed(2)}`,
      good: comparison.deltas.profitFactor >= 0,
    },
    {
      label: 'Expectancy (bps/trade)',
      base: `${baseline.metrics.expectancyBps.toFixed(2)} bps`,
      cand: `${candidate.metrics.expectancyBps.toFixed(2)} bps`,
      delta: `${comparison.deltas.expectancyBps >= 0 ? '+' : ''}${comparison.deltas.expectancyBps.toFixed(2)} bps`,
      good: comparison.deltas.expectancyBps >= 0,
    },
    {
      label: 'Monte Carlo Ruin Risk',
      base: `${baseline.monteCarlo.ruinProbabilityPct.toFixed(2)}%`,
      cand: `${candidate.monteCarlo.ruinProbabilityPct.toFixed(2)}%`,
      delta: `${comparison.deltas.ruinProbabilityPct >= 0 ? '+' : ''}${comparison.deltas.ruinProbabilityPct.toFixed(2)}%`,
      good: comparison.deltas.ruinProbabilityPct <= 0,
    },
    {
      label: 'Fee + Slippage Drag',
      base: `$${(baseline.metrics.grossFeesUsd + baseline.metrics.slippageCostUsd).toLocaleString()}`,
      cand: `$${(candidate.metrics.grossFeesUsd + candidate.metrics.slippageCostUsd).toLocaleString()}`,
      delta: `${comparison.deltas.costDragUsd >= 0 ? '+' : '-'}$${Math.abs(comparison.deltas.costDragUsd).toLocaleString()}`,
      good: comparison.deltas.costDragUsd <= 0,
    },
  ];

  return (
    <div className="p-5 atlas-glass-panel rounded-xl space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div className="flex items-center gap-2">
          <GitCompare className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Experiment Delta Comparator ({runs.length} full runs captured)
          </h3>
        </div>

        <div className="flex items-center gap-3 flex-wrap text-xs font-mono">
          <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span>Baseline:</span>
            <select
              value={baseline.experimentId}
              onChange={(e) => onSelectBaseline(e.target.value)}
              className="atlas-input px-2.5 py-1 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {runs.map((r) => (
                <option key={r.experimentId} value={r.experimentId}>
                  {r.experimentId} · {r.strategyName} (SL {r.params.stopLossBps}/TP {r.params.takeProfitBps})
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span>Candidate:</span>
            <select
              value={candidate.experimentId}
              onChange={(e) => onSelectCandidate(e.target.value)}
              className="atlas-input px-2.5 py-1 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {runs.map((r) => (
                <option key={r.experimentId} value={r.experimentId}>
                  {r.experimentId} · {r.strategyName} (SL {r.params.stopLossBps}/TP {r.params.takeProfitBps})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Overlay Return Curve */}
      <div className="h-56 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={comparison.alignedCurve}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
            <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={24} />
            <YAxis
              tick={{ fill: '#64748b', fontSize: 10 }}
              tickFormatter={(v) => `${v}%`}
              width={48}
            />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            <ReferenceLine y={0} stroke="rgba(148,163,184,0.4)" />
            <Line
              type="monotone"
              dataKey="baselineReturnPct"
              name={`Baseline ${baseline.experimentId} (%)`}
              stroke="#64748b"
              strokeDasharray="4 4"
              dot={false}
              strokeWidth={1.75}
            />
            <Line
              type="monotone"
              dataKey="candidateReturnPct"
              name={`Candidate ${candidate.experimentId} (%)`}
              stroke="#2563eb"
              dot={false}
              strokeWidth={2}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Delta Table */}
      <div className="overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60 pt-3">
        <table className="w-full text-xs font-mono tabular-nums">
          <thead>
            <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 text-left">
              <th className="py-2.5 pr-4 whitespace-nowrap">Metric</th>
              <th className="py-2.5 pr-4 text-right whitespace-nowrap">Baseline ({baseline.experimentId})</th>
              <th className="py-2.5 pr-4 text-right whitespace-nowrap">Candidate ({candidate.experimentId})</th>
              <th className="py-2.5 text-right whitespace-nowrap">Delta (Cand - Base)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="py-2.5 pr-4 text-slate-800 dark:text-slate-200 font-medium">{r.label}</td>
                <td className="py-2.5 pr-4 text-right text-slate-600 dark:text-slate-400">{r.base}</td>
                <td className="py-2.5 pr-4 text-right text-slate-900 dark:text-slate-100 font-semibold">
                  {r.cand}
                </td>
                <td
                  className={`py-2.5 text-right font-bold ${
                    r.good
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {r.delta}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
