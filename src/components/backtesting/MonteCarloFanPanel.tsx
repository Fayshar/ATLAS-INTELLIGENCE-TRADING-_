import React from 'react';
import { Layers } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BacktestExperimentResult } from '../../domain/strategyBacktester';

interface MonteCarloFanPanelProps {
  experiment: BacktestExperimentResult | null;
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

export const MonteCarloFanPanel: React.FC<MonteCarloFanPanelProps> = ({
  experiment,
  onRunBacktest,
}) => {
  return (
    <div className="p-5 atlas-glass-panel rounded-xl space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            1,000-Path Bootstrap Monte Carlo Tail Distribution
          </h3>
        </div>
        {!experiment && (
          <button
            type="button"
            onClick={onRunBacktest}
            className="px-3 py-1.5 text-xs font-semibold atlas-btn-primary rounded-lg whitespace-nowrap shrink-0"
          >
            Run Backtest First
          </button>
        )}
      </div>

      {experiment ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50">
          <div className="lg:col-span-8 min-w-0 space-y-2 pr-0 lg:pr-4">
            <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
              Simulated Terminal Return Frequency ({experiment.monteCarlo.iterations} Bootstrap Paths ·{' '}
              {experiment.params.lookbackDays}d Horizon)
            </div>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={experiment.monteCarlo.histogram}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="bucket" tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#64748b', fontSize: 10 }} width={40} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="count" name="Paths">
                    {experiment.monteCarlo.histogram.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={entry.isPositive ? '#10b981' : '#f43f5e'}
                        fillOpacity={0.85}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums lg:pl-4">
            {[
              {
                label: 'P95 Upside Tail',
                val: `${experiment.monteCarlo.p95ReturnPct}%`,
                cls: 'text-emerald-700 dark:text-emerald-400',
              },
              {
                label: 'P75 Upper Quartile',
                val: `${experiment.monteCarlo.p75ReturnPct}%`,
                cls: 'text-emerald-600 dark:text-emerald-300',
              },
              {
                label: 'P50 Median Path',
                val: `${experiment.monteCarlo.p50ReturnPct}%`,
                cls: 'text-slate-900 dark:text-slate-100',
              },
              {
                label: 'P25 Lower Quartile',
                val: `${experiment.monteCarlo.p25ReturnPct}%`,
                cls: 'text-blue-700 dark:text-blue-300',
              },
              {
                label: 'P05 Stress Tail',
                val: `${experiment.monteCarlo.p05ReturnPct}%`,
                cls: 'text-rose-600 dark:text-rose-400',
              },
              {
                label: 'P95 Worst Drawdown',
                val: `-${experiment.monteCarlo.p95MaxDrawdownPct}%`,
                cls: 'text-rose-600 dark:text-rose-400',
              },
              {
                label: 'Ruin Risk (≥20% DD)',
                val: `${experiment.monteCarlo.ruinProbabilityPct}%`,
                cls:
                  experiment.monteCarlo.ruinProbabilityPct <= 2.5
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400',
              },
            ].map((row) => (
              <div key={row.label} className="py-2.5 flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">{row.label}</span>
                <span className={`font-bold ${row.cls}`}>{row.val}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono border-t border-slate-300/70 dark:border-slate-700/60">
          Execute a walk-forward backtest run to populate the 1,000-path Monte Carlo fan distribution.
        </div>
      )}
    </div>
  );
};
