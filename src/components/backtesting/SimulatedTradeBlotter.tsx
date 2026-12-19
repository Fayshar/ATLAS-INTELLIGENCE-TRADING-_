import React, { useMemo, useState } from 'react';
import { Download, ListFilter } from 'lucide-react';
import {
  formatBacktestTradesCsv,
  type BacktestExperimentResult,
  type SimulatedTradeRecord,
} from '../../domain/strategyBacktester';

interface SimulatedTradeBlotterProps {
  experiment: BacktestExperimentResult | null;
  onRunBacktest: () => void;
}

type SideFilter = 'ALL' | 'LONG' | 'SHORT';
type PhaseFilter = 'ALL' | 'IS' | 'OOS';
type OutcomeFilter = 'ALL' | 'WIN' | 'LOSS';
type SortField = 'barIndex' | 'netPnlUsd' | 'grossBps' | 'maeBps' | 'mfeBps';

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const SimulatedTradeBlotter: React.FC<SimulatedTradeBlotterProps> = ({
  experiment,
  onRunBacktest,
}) => {
  const [sideFilter, setSideFilter] = useState<SideFilter>('ALL');
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortField>('barIndex');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);

  const trades = experiment?.trades ?? [];

  const filteredTrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return trades
      .filter((t) => {
        if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
        if (phaseFilter !== 'ALL' && t.phase !== phaseFilter) return false;
        if (outcomeFilter === 'WIN' && t.netPnlUsd < 0) return false;
        if (outcomeFilter === 'LOSS' && t.netPnlUsd >= 0) return false;
        if (
          q &&
          !t.tradeId.toLowerCase().includes(q) &&
          !t.exitReason.toLowerCase().includes(q) &&
          !t.entryDate.includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        return (a[sortBy] - b[sortBy]) * dir;
      });
  }, [trades, sideFilter, phaseFilter, outcomeFilter, searchQuery, sortBy, sortDir]);

  const selectedTrade: SimulatedTradeRecord | null = useMemo(
    () =>
      filteredTrades.find((t) => t.tradeId === selectedTradeId) ?? filteredTrades[0] ?? null,
    [filteredTrades, selectedTradeId]
  );

  const summary = useMemo(() => {
    let wins = 0;
    let netSum = 0;
    let feeSum = 0;
    let slipSum = 0;
    for (const t of filteredTrades) {
      if (t.netPnlUsd >= 0) wins += 1;
      netSum += t.netPnlUsd;
      feeSum += t.feeUsd;
      slipSum += t.slippageUsd;
    }
    return {
      count: filteredTrades.length,
      winRatePct:
        filteredTrades.length > 0 ? ((wins / filteredTrades.length) * 100).toFixed(1) : '0.0',
      netSum: Math.round(netSum),
      costSum: Math.round(feeSum + slipSum),
    };
  }, [filteredTrades]);

  const toggleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  };

  if (!experiment) {
    return (
      <div className="p-8 atlas-glass-panel rounded-xl text-center space-y-3">
        <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
          Execute a walk-forward backtest run to inspect simulated entry/exit fills, MAE/MFE excursion, and execution cost drag per trade.
        </p>
        <button
          type="button"
          onClick={onRunBacktest}
          className="px-4 py-2 text-xs font-semibold atlas-btn-primary rounded-lg"
        >
          Run Backtest Now
        </button>
      </div>
    );
  }

  return (
    <div className="atlas-glass-panel rounded-xl overflow-hidden space-y-0">
      <div className="px-4 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <ListFilter className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Simulated Trade Blotter ({experiment.experimentId})
            </h3>
            <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">
              Showing {summary.count} fills · Win Rate {summary.winRatePct}% · Net{' '}
              {summary.netSum >= 0 ? '+' : '-'}${Math.abs(summary.netSum).toLocaleString()} · Cost
              Drag ${summary.costSum.toLocaleString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="atlas-segmented-group flex items-center gap-1 p-0.5 rounded-md text-[11px] font-mono">
            {(['ALL', 'LONG', 'SHORT'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSideFilter(s)}
                className={`px-2 py-0.5 rounded transition-colors ${
                  sideFilter === s
                    ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-600 dark:text-slate-400 border border-transparent'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="atlas-segmented-group flex items-center gap-1 p-0.5 rounded-md text-[11px] font-mono">
            {(['ALL', 'IS', 'OOS'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPhaseFilter(p)}
                className={`px-2 py-0.5 rounded transition-colors ${
                  phaseFilter === p
                    ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-600 dark:text-slate-400 border border-transparent'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="atlas-segmented-group flex items-center gap-1 p-0.5 rounded-md text-[11px] font-mono">
            {(['ALL', 'WIN', 'LOSS'] as const).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setOutcomeFilter(o)}
                className={`px-2 py-0.5 rounded transition-colors ${
                  outcomeFilter === o
                    ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 font-semibold border border-emerald-500/35'
                    : 'text-slate-600 dark:text-slate-400 border border-transparent'
                }`}
              >
                {o}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Trade ID, date, exit reason..."
            aria-label="Filter simulated trades"
            className="atlas-input px-2.5 py-1 text-xs font-mono rounded-lg w-44"
          />

          <button
            type="button"
            disabled={filteredTrades.length === 0}
            onClick={() =>
              triggerCsvDownload(
                `${experiment.experimentId}_trade_blotter.csv`,
                formatBacktestTradesCsv(filteredTrades)
              )
            }
            className="px-2.5 py-1 text-[11px] font-mono atlas-glass-subnode rounded-lg text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-1 disabled:opacity-40"
          >
            <Download className="w-3 h-3" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Selected Trade Forensics Strip */}
      {selectedTrade && (
        <div className="px-4 py-2.5 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-3 text-[11px] font-mono tabular-nums">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Selected Fill</span>
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {selectedTrade.tradeId} ({selectedTrade.side})
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Entry → Exit Price</span>
            <span className="text-slate-800 dark:text-slate-200">
              {selectedTrade.entryPrice} → {selectedTrade.exitPrice}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">SL / TP Barriers</span>
            <span className="text-slate-700 dark:text-slate-300">
              {selectedTrade.stopLossPrice} / {selectedTrade.takeProfitPrice}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">MAE / MFE</span>
            <span>
              <span className="text-rose-600 dark:text-rose-400">{selectedTrade.maeBps}</span> /{' '}
              <span className="text-emerald-700 dark:text-emerald-400">
                +{selectedTrade.mfeBps} bps
              </span>
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Notional Size</span>
            <span className="text-slate-800 dark:text-slate-200">
              ${selectedTrade.notionalUsd.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Post-Trade Equity</span>
            <span className="font-semibold text-blue-700 dark:text-blue-300">
              ${selectedTrade.equityAfterUsd.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
        <table className="w-full text-left text-xs font-mono tabular-nums">
          <thead className="border-b border-slate-300/70 dark:border-slate-700/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 sticky top-0 bg-white/95 dark:bg-slate-950/95">
            <tr>
              <th className="py-2.5 px-3 whitespace-nowrap">
                <button type="button" onClick={() => toggleSort('barIndex')}>
                  Trade · Bar {sortBy === 'barIndex' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </button>
              </th>
              <th className="py-2.5 px-3 whitespace-nowrap">Phase</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Side</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Exit Reason</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button type="button" onClick={() => toggleSort('grossBps')}>
                  Gross bps {sortBy === 'grossBps' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button type="button" onClick={() => toggleSort('maeBps')}>
                  MAE {sortBy === 'maeBps' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button type="button" onClick={() => toggleSort('mfeBps')}>
                  MFE {sortBy === 'mfeBps' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </button>
              </th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Fees + Slip</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button type="button" onClick={() => toggleSort('netPnlUsd')}>
                  Net PnL {sortBy === 'netPnlUsd' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
            {filteredTrades.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="py-8 text-center text-slate-500 dark:text-slate-400"
                >
                  No simulated trades match the active blotter filters.
                </td>
              </tr>
            ) : (
              filteredTrades.slice(0, 200).map((t) => {
                const isSelected = selectedTrade?.tradeId === t.tradeId;
                return (
                  <tr
                    key={t.tradeId}
                    onClick={() => setSelectedTradeId(t.tradeId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {t.tradeId}{' '}
                      <span className="text-slate-500 dark:text-slate-400 font-normal">
                        #{t.barIndex}
                      </span>
                    </td>
                    <td
                      className={`py-2.5 px-3 font-semibold ${
                        t.phase === 'OOS'
                          ? 'text-blue-700 dark:text-blue-300'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {t.phase}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{t.exitDate}</td>
                    <td
                      className={`py-2.5 px-3 font-semibold ${
                        t.side === 'LONG'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {t.side}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{t.exitReason}</td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        t.grossBps >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {t.grossBps >= 0 ? '+' : ''}
                      {t.grossBps.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-rose-600 dark:text-rose-400">
                      {t.maeBps.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
                      +{t.mfeBps.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-blue-700 dark:text-blue-300">
                      -${(t.feeUsd + t.slippageUsd).toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-bold ${
                        t.netPnlUsd >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {t.netPnlUsd >= 0 ? '+' : '-'}${Math.abs(t.netPnlUsd).toLocaleString()}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
