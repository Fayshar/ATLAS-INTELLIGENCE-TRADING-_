import React, { useState } from 'react';
import { Grid3X3 } from 'lucide-react';
import type { BacktestExperimentResult, ParameterSweepCell } from '../../domain/strategyBacktester';

interface SensitivityHeatmapPanelProps {
  experiment: BacktestExperimentResult | null;
  stopLossBps: number;
  takeProfitBps: number;
  onApplyCell: (sl: number, tp: number) => void;
  onRunBacktest: () => void;
}

type HeatmapMetric = 'SHARPE' | 'RETURN' | 'DRAWDOWN' | 'PROFIT_FACTOR';

export const SensitivityHeatmapPanel: React.FC<SensitivityHeatmapPanelProps> = ({
  experiment,
  stopLossBps,
  takeProfitBps,
  onApplyCell,
  onRunBacktest,
}) => {
  const [metric, setMetric] = useState<HeatmapMetric>('SHARPE');

  const cellClass = (cell: ParameterSweepCell) => {
    if (metric === 'DRAWDOWN') {
      if (cell.maxDrawdownPct <= 6) {
        return 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300 border-emerald-500/40';
      }
      if (cell.maxDrawdownPct <= 14) {
        return 'bg-blue-500/10 text-slate-800 dark:text-slate-200 border-blue-500/25';
      }
      return 'bg-rose-500/18 text-rose-800 dark:text-rose-300 border-rose-500/40';
    }
    if (metric === 'PROFIT_FACTOR') {
      const pf = cell.profitFactor ?? 1.0;
      if (pf >= 1.6) {
        return 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-500/45';
      }
      if (pf >= 1.1) {
        return 'bg-blue-500/10 text-slate-800 dark:text-slate-200 border-blue-500/25';
      }
      return 'bg-rose-500/18 text-rose-800 dark:text-rose-300 border-rose-500/40';
    }
    const score = metric === 'RETURN' ? cell.totalReturnPct / 10 : cell.sharpeRatio;
    if (score >= 2.0) {
      return 'bg-emerald-500/22 text-emerald-800 dark:text-emerald-300 border-emerald-500/50';
    }
    if (score >= 1.2) {
      return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/35';
    }
    if (score >= 0.5) {
      return 'bg-blue-500/10 text-slate-800 dark:text-slate-200 border-blue-500/25';
    }
    return 'bg-rose-500/18 text-rose-800 dark:text-rose-300 border-rose-500/40';
  };

  return (
    <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
        <div className="flex items-center gap-2">
          <Grid3X3 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              5×5 Stop-Loss × Take-Profit Parameter Sensitivity Plateau
            </h3>
            <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
              Click any barrier cell to apply SL/TP calibration and re-run walk-forward backtest
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="atlas-segmented-group flex items-center gap-1 p-0.5 rounded-lg text-[11px] font-mono">
            {(
              [
                { id: 'SHARPE', label: 'Sharpe' },
                { id: 'RETURN', label: 'Net Return' },
                { id: 'DRAWDOWN', label: 'Max DD' },
                { id: 'PROFIT_FACTOR', label: 'Profit Factor' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                className={`px-2.5 py-1 rounded-md transition-colors ${
                  metric === opt.id
                    ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-600 dark:text-slate-400 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {!experiment && (
            <button
              type="button"
              onClick={onRunBacktest}
              className="px-3 py-1.5 text-xs font-semibold atlas-btn-primary rounded-lg"
            >
              Run Backtest First
            </button>
          )}
        </div>
      </div>

      {experiment ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs font-mono tabular-nums">
            <thead>
              <tr>
                <th className="p-2 text-left text-slate-600 dark:text-slate-400 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] whitespace-nowrap">
                  SL \ TP (bps)
                </th>
                {experiment.sensitivityGrid.takeProfits.map((tp) => (
                  <th
                    key={tp}
                    className="p-2 text-center text-slate-800 dark:text-slate-200 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] whitespace-nowrap"
                  >
                    TP {tp}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {experiment.sensitivityGrid.stopLosses.map((sl) => (
                <tr key={sl}>
                  <td className="p-2 font-semibold text-slate-800 dark:text-slate-200 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] whitespace-nowrap">
                    SL {sl} bps
                  </td>
                  {experiment.sensitivityGrid.takeProfits.map((tp) => {
                    const cell = experiment.sensitivityGrid.cells.find(
                      (c) => c.stopLossBps === sl && c.takeProfitBps === tp
                    );
                    if (!cell) return null;
                    const isCenter = sl === stopLossBps && tp === takeProfitBps;
                    return (
                      <td key={`${sl}-${tp}`} className="p-1 border border-slate-300/70 dark:border-slate-700/60">
                        <button
                          type="button"
                          onClick={() => onApplyCell(sl, tp)}
                          className={`w-full p-2 rounded-lg border text-center transition-colors ${cellClass(
                            cell
                          )} ${
                            isCenter ? 'ring-2 ring-blue-500' : 'hover:border-blue-500/70'
                          }`}
                        >
                          <div className="font-bold">
                            {metric === 'SHARPE'
                              ? `SR ${cell.sharpeRatio.toFixed(2)}`
                              : metric === 'RETURN'
                              ? `${cell.totalReturnPct >= 0 ? '+' : ''}${cell.totalReturnPct}%`
                              : metric === 'DRAWDOWN'
                              ? `-${cell.maxDrawdownPct}%`
                              : `PF ${(cell.profitFactor ?? 0).toFixed(2)}`}
                          </div>
                          <div className="text-[11px] opacity-85">
                            {cell.totalReturnPct >= 0 ? '+' : ''}
                            {cell.totalReturnPct}% · -{cell.maxDrawdownPct}%
                          </div>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono border-t border-slate-300/70 dark:border-slate-700/60">
          Execute a backtest run first to compute the 25-point Stop-Loss / Take-Profit Sharpe plateau.
        </div>
      )}
    </div>
  );
};
