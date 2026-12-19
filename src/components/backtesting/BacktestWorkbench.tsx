import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Database,
  Download,
  FlaskConical,
  GitCompare,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeBacktestAnalytics,
  formatEquityCurveCsv,
  type BacktestExperimentResult,
} from '../../domain/strategyBacktester';
import { resolvePineSweepPocStrategyKind } from '../../domain/liquiditySweepPocStrategies';
import type { Strategy } from '../../types/atlas';

export interface BacktestDatasetSummary {
  datasetId: string;
  symbol: string;
  source: string;
  barCount: number;
  startDate: string;
  endDate: string;
  checksum: string;
}

interface BacktestWorkbenchProps {
  selectedStrategy: Strategy;
  lookbackDays: number;
  onLookbackDaysChange: (v: number) => void;
  stopLossBps: number;
  onStopLossBpsChange: (v: number) => void;
  takeProfitBps: number;
  onTakeProfitBpsChange: (v: number) => void;
  maxLeverage: number;
  onMaxLeverageChange: (v: number) => void;
  kellyMultiplier: number;
  onKellyMultiplierChange: (v: number) => void;
  feeBps: number;
  onFeeBpsChange: (v: number) => void;
  slippageBps: number;
  onSlippageBpsChange: (v: number) => void;
  initialCapital: number;
  onInitialCapitalChange: (v: number) => void;
  walkForwardSplitPct: number;
  onWalkForwardSplitPctChange: (v: number) => void;
  forceSynthetic: boolean;
  onToggleForceSynthetic: () => void;
  datasets: BacktestDatasetSummary[];
  isRunningBacktest: boolean;
  isGuestPreviewMode: boolean;
  experiment: BacktestExperimentResult | null;
  baselineExperimentId?: string;
  onRunBacktest: (overrideSl?: number, overrideTp?: number) => void;
  onToggleStrategyStatus: (id: string) => void;
  onOpenPromoteDialog: (strategy: Strategy, targetStage: 'PAPER' | 'LIVE') => void;
  onPinBaseline?: (exp: BacktestExperimentResult) => void;
  onInspectTradeBlotter?: () => void;
  onApplyPreset?: (preset: {
    lookbackDays: number;
    stopLossBps: number;
    takeProfitBps: number;
    maxLeverage: number;
    kellyMultiplier: number;
    feeBps: number;
    slippageBps: number;
    walkForwardSplitPct: number;
  }) => void;
}

type ChartViewMode = 'EQUITY' | 'ALPHA_SPREAD' | 'ROLLING_SHARPE';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const BACKTEST_PRESETS = [
  {
    id: 'INSTITUTIONAL_BASE',
    label: 'Institutional Base',
    lookbackDays: 90,
    stopLossBps: 45,
    takeProfitBps: 90,
    maxLeverage: 2.0,
    kellyMultiplier: 0.35,
    feeBps: 3.5,
    slippageBps: 2.0,
    walkForwardSplitPct: 70,
  },
  {
    id: 'STRESS_SLIPPAGE',
    label: 'Stress Liquidity',
    lookbackDays: 120,
    stopLossBps: 50,
    takeProfitBps: 100,
    maxLeverage: 1.5,
    kellyMultiplier: 0.25,
    feeBps: 6.0,
    slippageBps: 10.0,
    walkForwardSplitPct: 65,
  },
  {
    id: 'TIGHT_SCALP',
    label: 'Tight Barrier',
    lookbackDays: 60,
    stopLossBps: 25,
    takeProfitBps: 55,
    maxLeverage: 3.0,
    kellyMultiplier: 0.4,
    feeBps: 2.0,
    slippageBps: 1.5,
    walkForwardSplitPct: 75,
  },
  {
    id: 'LONG_HORIZON',
    label: 'Extended 180d',
    lookbackDays: 180,
    stopLossBps: 60,
    takeProfitBps: 135,
    maxLeverage: 2.0,
    kellyMultiplier: 0.3,
    feeBps: 3.5,
    slippageBps: 2.5,
    walkForwardSplitPct: 70,
  },
];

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

const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--atlas-surface-input)',
  borderColor: 'var(--atlas-border-glow)',
  color: 'var(--atlas-text-primary)',
  borderRadius: '8px',
  fontSize: '11px',
  fontFamily: 'monospace',
};

export const BacktestWorkbench: React.FC<BacktestWorkbenchProps> = ({
  selectedStrategy,
  lookbackDays,
  onLookbackDaysChange,
  stopLossBps,
  onStopLossBpsChange,
  takeProfitBps,
  onTakeProfitBpsChange,
  maxLeverage,
  onMaxLeverageChange,
  kellyMultiplier,
  onKellyMultiplierChange,
  feeBps,
  onFeeBpsChange,
  slippageBps,
  onSlippageBpsChange,
  initialCapital,
  onInitialCapitalChange,
  walkForwardSplitPct,
  onWalkForwardSplitPctChange,
  forceSynthetic,
  onToggleForceSynthetic,
  datasets,
  isRunningBacktest,
  isGuestPreviewMode,
  experiment,
  baselineExperimentId,
  onRunBacktest,
  onToggleStrategyStatus,
  onOpenPromoteDialog,
  onPinBaseline,
  onInspectTradeBlotter,
  onApplyPreset,
}) => {
  const [chartMode, setChartMode] = useState<ChartViewMode>('EQUITY');
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);

  const analytics = useMemo(
    () => (experiment ? computeBacktestAnalytics(experiment) : null),
    [experiment]
  );

  useEffect(() => {
    setReplayIndex(null);
    setIsReplaying(false);
  }, [experiment?.experimentId]);

  useEffect(() => {
    if (!isReplaying || !analytics || analytics.rollingSeries.length === 0) return;
    const total = analytics.rollingSeries.length;
    const timer = window.setInterval(() => {
      setReplayIndex((prev) => {
        const next = prev === null ? 1 : prev + 1;
        if (next >= total - 1) {
          setIsReplaying(false);
          return total - 1;
        }
        return next;
      });
    }, 110);
    return () => window.clearInterval(timer);
  }, [isReplaying, analytics]);

  const visibleSeries = useMemo(() => {
    if (!analytics) return [];
    if (replayIndex === null) return analytics.rollingSeries;
    return analytics.rollingSeries.slice(0, Math.max(2, replayIndex + 1));
  }, [analytics, replayIndex]);

  const replayCursorPoint =
    analytics && replayIndex !== null
      ? analytics.rollingSeries[Math.min(replayIndex, analytics.rollingSeries.length - 1)]
      : analytics?.rollingSeries[analytics.rollingSeries.length - 1];

  const isSplitDate =
    experiment?.equityCurve[experiment.walkForward.inSampleDays]?.date ?? undefined;

  const syncedDataset = datasets.find((d) => d.symbol === selectedStrategy.targetAsset);
  const pineKind = resolvePineSweepPocStrategyKind({
    strategyId: selectedStrategy.id,
    strategyName: selectedStrategy.name,
  });

  const isBaselinePinned = Boolean(experiment && baselineExperimentId === experiment.experimentId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column (4 cols): Parameter & Cost Calibration */}
      <div className="lg:col-span-4 p-4 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Calibrating Hypothesis
            </div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {selectedStrategy.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onToggleStrategyStatus(selectedStrategy.id)}
            className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              selectedStrategy.status === 'ACTIVE'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                : 'atlas-glass-subnode text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {selectedStrategy.status}
          </button>
        </div>

        {/* Calibration Presets */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-400">
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
            <span>Quick Calibration Profiles</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {BACKTEST_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onApplyPreset?.(p)}
                className="px-2.5 py-1.5 text-[11px] font-mono text-left atlas-glass-subnode rounded-lg text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 truncate transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3 text-xs font-mono tabular-nums pt-1">
          <div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span>Lookback Horizon</span>
              <span className="text-blue-700 dark:text-blue-300 font-semibold">{lookbackDays} days</span>
            </div>
            <input
              type="range"
              min={15}
              max={365}
              step={5}
              aria-label="Lookback Horizon Days"
              value={lookbackDays}
              onChange={(e) => onLookbackDaysChange(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span>Walk-Forward Split (IS / OOS)</span>
              <span className="text-blue-700 dark:text-blue-300 font-semibold">
                {walkForwardSplitPct}% / {100 - walkForwardSplitPct}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={85}
              step={5}
              aria-label="Walk-Forward In-Sample Percentage"
              value={walkForwardSplitPct}
              onChange={(e) => onWalkForwardSplitPctChange(Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span>Stop Loss Threshold</span>
              <span className="text-rose-600 dark:text-rose-400 font-semibold">{stopLossBps} bps</span>
            </div>
            <input
              type="range"
              min={10}
              max={180}
              step={5}
              aria-label="Stop Loss Threshold bps"
              value={stopLossBps}
              onChange={(e) => onStopLossBpsChange(Number(e.target.value))}
              className="w-full accent-rose-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span>Take Profit Target</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                {takeProfitBps} bps
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={320}
              step={5}
              aria-label="Take Profit Target bps"
              value={takeProfitBps}
              onChange={(e) => onTakeProfitBpsChange(Number(e.target.value))}
              className="w-full accent-emerald-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span>Max Gross Leverage</span>
              <span className="text-blue-700 dark:text-blue-300 font-semibold">
                {maxLeverage.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={8.0}
              step={0.5}
              aria-label="Max Gross Leverage"
              value={maxLeverage}
              onChange={(e) => onMaxLeverageChange(Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span>Kelly Sizing Fraction</span>
              <span className="text-slate-900 dark:text-slate-200 font-semibold">
                {kellyMultiplier.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.05}
              aria-label="Kelly Sizing Fraction"
              value={kellyMultiplier}
              onChange={(e) => onKellyMultiplierChange(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                Capital ($k)
              </label>
              <input
                type="number"
                min={25}
                max={50000}
                step={50}
                aria-label="Initial Capital Thousands USD"
                value={Math.round(initialCapital / 1000)}
                onChange={(e) => onInitialCapitalChange(Math.max(25, Number(e.target.value)) * 1000)}
                className="w-full px-2 py-1.5 atlas-input rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                Fee (bps)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                aria-label="Commission Fee bps"
                value={feeBps}
                onChange={(e) => onFeeBpsChange(Number(e.target.value))}
                className="w-full px-2 py-1.5 atlas-input rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                Slip (bps)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                aria-label="Slippage bps"
                value={slippageBps}
                onChange={(e) => onSlippageBpsChange(Number(e.target.value))}
                className="w-full px-2 py-1.5 atlas-input rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 space-y-3">
          <div className="py-2 border-b border-slate-300/70 dark:border-slate-700/60 space-y-1.5 text-[11px] font-mono">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Database className="w-3 h-3 text-blue-700 dark:text-blue-400" />
                Dataset Engine
              </span>
              <button
                type="button"
                onClick={onToggleForceSynthetic}
                className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                  forceSynthetic
                    ? 'bg-blue-500/15 border-blue-500/40 text-blue-700 dark:text-blue-300'
                    : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {forceSynthetic ? 'SYNTHETIC PRNG' : 'AUTO HISTORICAL OHLCV'}
              </button>
            </div>
            <div className="text-slate-600 dark:text-slate-400">
              {syncedDataset
                ? `Synced: ${syncedDataset.barCount}d (${syncedDataset.source})`
                : isGuestPreviewMode
                ? `Guest sandbox uses deterministic local series; sign in to sync real OHLCV for ${selectedStrategy.targetAsset}.`
                : `No synced OHLCV yet for ${selectedStrategy.targetAsset} — click Sync Historical Candles or switch to Synthetic PRNG.`}
            </div>
          </div>

          {pineKind && (
            <div className="py-2 border-b border-slate-300/70 dark:border-slate-700/60 space-y-1 text-[11px] font-mono">
              <div className="flex items-center justify-between text-blue-700 dark:text-blue-300 font-semibold">
                <span>Pine v6 Engine Active</span>
                <span>{pineKind === 'ROLLING_POC' ? 'SWEEP + POC' : 'ATR(100)x0.2 POC'}</span>
              </div>
              {pineKind === 'ROLLING_POC' ? (
                <div className="text-slate-600 dark:text-slate-400 space-y-0.5">
                  <div>• Swing Pivot(10,10) Sweep &amp; Reclaim + Vol ≥1.3x SMA(20)</div>
                  <div>• Rolling POC (100 bars × 40 bins) TP Magnet</div>
                  <div>• SL Pad: 0.25×ATR(14) · Min R:R 1.5 · Time Stop 40 bars</div>
                </div>
              ) : (
                <div className="text-slate-600 dark:text-slate-400 space-y-0.5">
                  <div>• Prior 100-Bar Pool Sweep &amp; Reclaim + Vol ≥1.2x SMA(20)</div>
                  <div>• ATR(100)×0.20 Bin POC (120 bars, max 80 bins, ≤5.0×ATR)</div>
                  <div>• SL Pad: 0.20×ATR(100) · Min R:R 1.2 · Time Stop 50 bars</div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => onRunBacktest()}
            disabled={isRunningBacktest}
            className="w-full py-2.5 px-4 text-xs font-semibold atlas-btn-primary rounded-lg flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 fill-current ${isRunningBacktest ? 'animate-spin' : ''}`} />
            <span>
              {isRunningBacktest
                ? 'Running Backtest & 1,000 Paths...'
                : 'Run Walk-Forward Backtest'}
            </span>
          </button>

          {/* Lifecycle Stage Control */}
          <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">Lifecycle Stage:</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {selectedStrategy.stage}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              {selectedStrategy.stage === 'BACKTEST' && (
                <button
                  type="button"
                  onClick={() => onOpenPromoteDialog(selectedStrategy, 'PAPER')}
                  className="px-3 py-1 bg-blue-500/15 border border-blue-500/40 text-blue-700 dark:text-blue-200 hover:bg-blue-500/25 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                >
                  Promote to Paper
                </button>
              )}
              {selectedStrategy.stage === 'PAPER' && (
                <button
                  type="button"
                  disabled
                  title="Live routing is hard-locked under Phase 2 (ATLAS_LIVE_TRADING_ENABLED=false)"
                  className="px-3 py-1 atlas-glass-subnode text-slate-500 rounded-lg whitespace-nowrap shrink-0 cursor-not-allowed"
                >
                  Promote to Live (L0 Locked)
                </button>
              )}
              {selectedStrategy.stage === 'LIVE' && (
                <span className="text-blue-700 dark:text-blue-300 font-semibold">
                  Simulated Allocation Only (Live Execution Locked)
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right Column (8 cols): Institutional Tear Sheet, Replay & Monthly Matrix */}
      <div className="lg:col-span-8 p-4 atlas-glass-panel rounded-xl space-y-4 min-w-0">
        <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Walk-Forward Equity Trajectory &amp; Institutional Tear Sheet
            </h3>
          </div>
          {experiment && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                IS {experiment.walkForward.inSampleDays}d · OOS {experiment.walkForward.outOfSampleDays}d ·{' '}
                {experiment.metrics.totalTrades} trades
              </span>
              {onPinBaseline && (
                <button
                  type="button"
                  onClick={() => onPinBaseline(experiment)}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded-lg border flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                    isBaselinePinned
                      ? 'bg-blue-500/18 border-blue-500/45 text-blue-700 dark:text-blue-200 font-semibold'
                      : 'atlas-glass-subnode text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <GitCompare className="w-3 h-3" />
                  <span>{isBaselinePinned ? 'Pinned Baseline' : 'Pin for Compare'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  triggerCsvDownload(
                    `${experiment.experimentId}_equity_curve.csv`,
                    formatEquityCurveCsv(experiment.equityCurve)
                  )
                }
                className="px-2.5 py-1 text-[11px] font-mono atlas-glass-subnode rounded-lg text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </button>
            </div>
          )}
        </div>

        {experiment && analytics ? (
          <div className="space-y-4">
            {/* Primary 4-Column Hairline Metrics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 border-b border-slate-300/70 dark:border-slate-700/60 pb-3 text-xs font-mono tabular-nums">
              <div className="px-3 py-1.5 first:pl-0">
                <div className="text-slate-500 dark:text-slate-400">Net Return / Alpha</div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    experiment.metrics.totalReturnPct >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {experiment.metrics.totalReturnPct >= 0 ? '+' : ''}
                  {experiment.metrics.totalReturnPct}%{' '}
                  <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    ({analytics.alphaReturnPct >= 0 ? '+' : ''}
                    {analytics.alphaReturnPct}% α)
                  </span>
                </div>
              </div>
              <div className="px-3 py-1.5">
                <div className="text-slate-500 dark:text-slate-400">Sharpe / Sortino / Calmar</div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {experiment.metrics.sharpeRatio.toFixed(2)} /{' '}
                  {experiment.metrics.sortinoRatio.toFixed(2)} /{' '}
                  {experiment.metrics.calmarRatio.toFixed(2)}
                </div>
              </div>
              <div className="px-3 py-1.5">
                <div className="text-slate-500 dark:text-slate-400">Max DD (Duration)</div>
                <div className="text-sm font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                  -{experiment.metrics.maxDrawdownPct.toFixed(2)}%{' '}
                  <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                    ({analytics.maxDrawdownDurationDays}d)
                  </span>
                </div>
              </div>
              <div className="px-3 py-1.5">
                <div className="text-slate-500 dark:text-slate-400">Profit Factor (Win %)</div>
                <div className="text-sm font-bold text-blue-700 dark:text-blue-300 mt-0.5">
                  {experiment.metrics.profitFactor.toFixed(2)} ({experiment.metrics.winRatePct}%)
                </div>
              </div>
            </div>

            {/* Chart Mode Controls + Bar-by-Bar Replay Bar */}
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="atlas-segmented-group rounded-lg p-0.5 flex items-center gap-1">
                {(
                  [
                    { id: 'EQUITY', label: 'Equity & Benchmark' },
                    { id: 'ALPHA_SPREAD', label: 'Cumulative Alpha %' },
                    { id: 'ROLLING_SHARPE', label: 'Rolling 20d Sharpe' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setChartMode(m.id)}
                    className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap ${
                      chartMode === m.id
                        ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                <button
                  type="button"
                  onClick={() => {
                    if (replayIndex === null || replayIndex >= analytics.rollingSeries.length - 1) {
                      setReplayIndex(1);
                      setIsReplaying(true);
                    } else {
                      setIsReplaying((v) => !v);
                    }
                  }}
                  className="px-2.5 py-1 atlas-glass-subnode rounded-lg text-slate-800 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-300 flex items-center gap-1"
                >
                  {isReplaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{isReplaying ? 'Pause Replay' : 'Replay Curve'}</span>
                </button>
                {replayIndex !== null && (
                  <>
                    <input
                      type="range"
                      min={1}
                      max={Math.max(1, analytics.rollingSeries.length - 1)}
                      value={replayIndex}
                      aria-label="Replay Day Scrubber"
                      onChange={(e) => {
                        setIsReplaying(false);
                        setReplayIndex(Number(e.target.value));
                      }}
                      className="w-24 accent-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setIsReplaying(false);
                        setReplayIndex(null);
                      }}
                      title="Reset replay to full horizon"
                      className="p-1 atlas-glass-subnode rounded text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Primary Recharts Visualization */}
            <div className="space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums flex-wrap gap-2">
                <span>
                  {replayCursorPoint
                    ? `Bar ${replayCursorPoint.day} · ${replayCursorPoint.date} (${replayCursorPoint.phase}) · Equity $${replayCursorPoint.equity.toLocaleString()}`
                    : `Strategy Equity vs Benchmark (${experiment.walkForward.splitPct}% IS / ${100 - experiment.walkForward.splitPct}% OOS Split)`}
                </span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  Final ${experiment.metrics.finalEquity.toLocaleString()} (BM $
                  {experiment.metrics.benchmarkFinalEquity.toLocaleString()})
                </span>
              </div>

              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  {chartMode === 'EQUITY' ? (
                    <ComposedChart data={visibleSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                      <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={24} />
                      <YAxis
                        domain={['auto', 'auto']}
                        tick={{ fill: '#64748b', fontSize: 10 }}
                        tickFormatter={(v) => `$${(Number(v) / 1000).toFixed(0)}k`}
                        width={58}
                      />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      {isSplitDate && (
                        <ReferenceLine
                          x={isSplitDate}
                          stroke="#f59e0b"
                          strokeDasharray="4 4"
                          label={{
                            value: 'OOS Start',
                            fill: '#f59e0b',
                            fontSize: 10,
                            position: 'insideTopRight',
                          }}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="benchmarkEquity"
                        name="Asset Benchmark ($)"
                        stroke="#64748b"
                        strokeDasharray="3 3"
                        dot={false}
                        strokeWidth={1.5}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="equity"
                        name="Strategy Equity ($)"
                        stroke="#10b981"
                        dot={false}
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  ) : chartMode === 'ALPHA_SPREAD' ? (
                    <AreaChart data={visibleSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                      <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={24} />
                      <YAxis
                        tick={{ fill: '#64748b', fontSize: 10 }}
                        tickFormatter={(v) => `${v}%`}
                        width={50}
                      />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <ReferenceLine y={0} stroke="rgba(148,163,184,0.4)" />
                      {isSplitDate && (
                        <ReferenceLine x={isSplitDate} stroke="#f59e0b" strokeDasharray="4 4" />
                      )}
                      <Area
                        type="monotone"
                        dataKey="alphaSpreadPct"
                        name="Excess Alpha Spread (%)"
                        stroke="#2563eb"
                        fill="#2563eb"
                        fillOpacity={0.18}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  ) : (
                    <ComposedChart data={visibleSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                      <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={24} />
                      <YAxis tick={{ fill: '#64748b', fontSize: 10 }} width={46} />
                      <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                      <ReferenceLine y={0.85} stroke="#10b981" strokeDasharray="3 3" />
                      {isSplitDate && (
                        <ReferenceLine x={isSplitDate} stroke="#f59e0b" strokeDasharray="4 4" />
                      )}
                      <Line
                        type="monotone"
                        dataKey="rollingSharpe20d"
                        name="Rolling 20d Sharpe"
                        stroke="#0ea5e9"
                        dot={false}
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>

            {/* Underwater Drawdown Chart */}
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2 min-w-0">
              <div className="flex items-center justify-between text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums flex-wrap gap-2">
                <span>Underwater Drawdown Profile (%)</span>
                <span>
                  Fees ${experiment.metrics.grossFeesUsd.toLocaleString()} · Slippage $
                  {experiment.metrics.slippageCostUsd.toLocaleString()} (
                  {analytics.costDragPctOfInitial}% drag)
                </span>
              </div>
              <div className="h-28 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={visibleSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="date" hide />
                    <YAxis
                      tick={{ fill: '#f43f5e', fontSize: 10 }}
                      tickFormatter={(v) => `-${v}%`}
                      width={48}
                    />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Area
                      type="monotone"
                      dataKey="drawdownPct"
                      name="Drawdown %"
                      stroke="#f43f5e"
                      fill="#f43f5e"
                      fillOpacity={0.2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Secondary Quant Diagnostics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums pt-3 border-t border-slate-300/70 dark:border-slate-700/60">
              <div className="px-3 py-1 first:pl-0">
                <span className="text-slate-500 dark:text-slate-400 block">
                  IS / OOS Sharpe
                </span>
                <span className="text-slate-900 dark:text-slate-100 font-semibold">
                  {experiment.walkForward.inSampleSharpe.toFixed(2)} /{' '}
                  <span className="text-blue-700 dark:text-blue-300">
                    {experiment.walkForward.outOfSampleSharpe.toFixed(2)}
                  </span>
                </span>
              </div>
              <div className="px-3 py-1">
                <span className="text-slate-500 dark:text-slate-400 block">
                  OOS Retention / Recovery
                </span>
                <span className="text-slate-900 dark:text-slate-100 font-semibold">
                  {experiment.walkForward.oosRetentionRatio.toFixed(2)}x ·{' '}
                  {analytics.recoveryFactor.toFixed(2)}x
                </span>
              </div>
              <div className="px-3 py-1">
                <span className="text-slate-500 dark:text-slate-400 block">
                  Ann. Vol / Payoff Ratio
                </span>
                <span className="text-slate-900 dark:text-slate-100 font-semibold">
                  {analytics.annualizedVolPct}% · {analytics.payoffRatio.toFixed(2)}x
                </span>
              </div>
              <div className="px-3 py-1">
                <span className="text-slate-500 dark:text-slate-400 block">
                  Expectancy · Streaks (W/L)
                </span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {experiment.metrics.expectancyBps >= 0 ? '+' : ''}
                  {experiment.metrics.expectancyBps.toFixed(1)} bps ·{' '}
                  <span className="text-slate-700 dark:text-slate-300 font-normal">
                    {analytics.longestWinStreak}/{analytics.longestLossStreak}
                  </span>
                </span>
              </div>
            </div>

            {/* Monthly Compounded Returns Calendar */}
            {analytics.monthlyReturns.length > 0 && (
              <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-600 dark:text-slate-400 font-semibold">
                    Monthly Compounded Returns Matrix (%)
                  </span>
                  {onInspectTradeBlotter && (experiment.trades?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={onInspectTradeBlotter}
                      className="text-[11px] text-blue-700 dark:text-blue-300 hover:underline font-semibold"
                    >
                      Inspect {experiment.trades?.length} Simulated Trades →
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                    <thead>
                      <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                        <th className="py-2.5 pr-2 text-left whitespace-nowrap">Year</th>
                        {MONTH_LABELS.map((m) => (
                          <th key={m} className="py-2.5 px-1 text-right whitespace-nowrap">
                            {m}
                          </th>
                        ))}
                        <th className="py-2.5 pl-2 text-right whitespace-nowrap">YTD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {analytics.monthlyReturns.map((row) => (
                        <tr key={row.year}>
                          <td className="py-2.5 pr-2 font-semibold text-slate-800 dark:text-slate-200">
                            {row.year}
                          </td>
                          {row.months.map((val, idx) => (
                            <td
                              key={idx}
                              className={`py-2.5 px-1 text-right ${
                                val === null
                                  ? 'text-slate-400 dark:text-slate-600'
                                  : val >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-rose-600 dark:text-rose-400 font-medium'
                              }`}
                            >
                              {val === null ? '—' : `${val >= 0 ? '+' : ''}${val.toFixed(1)}`}
                            </td>
                          ))}
                          <td
                            className={`py-2.5 pl-2 text-right font-bold ${
                              row.ytdPct >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {row.ytdPct >= 0 ? '+' : ''}
                            {row.ytdPct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-10 text-center border border-dashed border-blue-500/25 rounded-xl text-xs text-slate-600 dark:text-slate-400 space-y-3">
            <FlaskConical className="w-8 h-8 text-blue-700 dark:text-blue-400 mx-auto" />
            <div>
              Configure hypothesis parameters and fee/slippage assumptions, then click{' '}
              <strong className="text-blue-700 dark:text-blue-300">Run Walk-Forward Backtest</strong>{' '}
              to generate the full IS/OOS tear sheet.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
