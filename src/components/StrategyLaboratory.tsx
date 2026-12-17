import React, { useEffect, useState } from 'react';
import { MarketAsset, Strategy } from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type { BacktestExperimentResult, DatasetProvenance } from '../domain/strategyBacktester';
import {
  computeStrategyProjectedPnL,
  type PerformanceAttributionSummary,
} from '../domain/strategyOrchestrator';
import { resolvePineSweepPocStrategyKind } from '../domain/liquiditySweepPocStrategies';
import { StrategyValidationPanel } from './StrategyValidationPanel';
import { DualLaneForensicPanel } from './DualLaneForensicPanel';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import { StrategyCandidatesPanel } from './mcc/MathAndStrategyIntelPanels';
import {
  FlaskConical,
  Play,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  XCircle,
  Layers,
  Grid3X3,
  History,
  Plus,
  Database,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';

type LabSubTab =
  | 'BACKTEST_EQUITY'
  | 'CANDIDATE_QUEUE'
  | 'PORTFOLIOS_VALIDATION'
  | 'DUAL_LANE_ENGINES'
  | 'FORENSIC_AUDIT'
  | 'MONTE_CARLO'
  | 'SENSITIVITY_GRID'
  | 'EXPERIMENT_LEDGER'
  | 'ATTRIBUTION';

interface StrategyLaboratoryProps {
  strategies: Strategy[];
  assets?: MarketAsset[];
  onUpdateStrategyStage: (id: string, stage: 'BACKTEST' | 'PAPER' | 'LIVE') => void;
  onToggleStrategyStatus: (id: string) => void;
  onCreateStrategyHypothesis?: (strat: Strategy) => void;
  onRecordResearchAudit?: (action: string, details: string) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

export const StrategyLaboratory: React.FC<StrategyLaboratoryProps> = ({
  strategies,
  assets = [],
  onUpdateStrategyStage,
  onToggleStrategyStatus,
  onCreateStrategyHypothesis,
  onRecordResearchAudit,
  subViewTrigger = null,
}) => {
  const { sessionVersion, isAuthenticated } = useAuth();
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>(strategies[0]?.id ?? 'STRAT-1');
  const [showProjectedOverlay, setShowProjectedOverlay] = useState<boolean>(true);
  const [liveVolBySymbol, setLiveVolBySymbol] = useState<Record<string, { atrPct: number; regime: string }>>({});
  const [liveAssetsSnapshot, setLiveAssetsSnapshot] = useState<MarketAsset[]>(assets);
  const selectedStrategy =
    strategies.find((s) => s.id === selectedStrategyId) ?? strategies[0];

  const [subTab, setSubTab] = useState<LabSubTab>('BACKTEST_EQUITY');

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (!key) return;
    if (key === 'DUAL_LANE' || key === 'DUAL_LANE_ENGINES') {
      setSubTab('DUAL_LANE_ENGINES');
    } else if (
      key === 'BACKTEST_EQUITY' ||
      key === 'CANDIDATE_QUEUE' ||
      key === 'PORTFOLIOS_VALIDATION' ||
      key === 'FORENSIC_AUDIT' ||
      key === 'MONTE_CARLO' ||
      key === 'SENSITIVITY_GRID' ||
      key === 'EXPERIMENT_LEDGER' ||
      key === 'ATTRIBUTION'
    ) {
      setSubTab(key);
    }
  }, [subViewTrigger]);
  const mcc = useMccTelemetry({
    symbol: selectedStrategy?.targetAsset ?? 'BTC/USD',
    timeframe: '15M',
    pollIntervalMs: subTab === 'CANDIDATE_QUEUE' ? 4000 : 0,
  });
  const [lookbackDays, setLookbackDays] = useState<number>(selectedStrategy?.parameters?.lookbackDays ?? 90);
  const [stopLossBps, setStopLossBps] = useState<number>(selectedStrategy?.parameters?.stopLossBps ?? 45);
  const [takeProfitBps, setTakeProfitBps] = useState<number>(selectedStrategy?.parameters?.takeProfitBps ?? 90);
  const [maxLeverage, setMaxLeverage] = useState<number>(selectedStrategy?.parameters?.maxLeverage ?? 2.0);
  const [kellyMultiplier, setKellyMultiplier] = useState<number>(
    selectedStrategy?.parameters?.kellyMultiplier ?? 0.35
  );
  const [feeBps, setFeeBps] = useState<number>(3.5);
  const [slippageBps, setSlippageBps] = useState<number>(2.0);

  const [isRunningBacktest, setIsRunningBacktest] = useState<boolean>(false);
  const [backtestError, setBacktestError] = useState<string | null>(null);
  const [experiment, setExperiment] = useState<BacktestExperimentResult | null>(null);
  const [experimentHistory, setExperimentHistory] = useState<
    Array<{
      experimentId: string;
      timestamp: string;
      strategyName: string;
      strategyType: string;
      asset: string;
      provenance?: DatasetProvenance;
      metrics: BacktestExperimentResult['metrics'];
      walkForward: BacktestExperimentResult['walkForward'];
      promotionReadiness: BacktestExperimentResult['promotionReadiness'];
    }>
  >([]);
  const [datasets, setDatasets] = useState<
    Array<{
      datasetId: string;
      symbol: string;
      source: string;
      barCount: number;
      startDate: string;
      endDate: string;
      checksum: string;
    }>
  >([]);
  const [isSyncingDatasets, setIsSyncingDatasets] = useState<boolean>(false);
  const [forceSynthetic, setForceSynthetic] = useState<boolean>(false);
  const [attribution, setAttribution] = useState<PerformanceAttributionSummary | null>(null);
  const [loadingAttribution, setLoadingAttribution] = useState<boolean>(false);

  const fetchAttribution = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setAttribution(null);
      setLoadingAttribution(false);
      return;
    }
    setLoadingAttribution(true);
    try {
      const res = await authorizedFetch('/api/portfolio/attribution');
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setAttribution(null);
        return;
      }
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (!isCancelled?.() && data.success && data.attribution) {
        setAttribution(data.attribution as PerformanceAttributionSummary);
      }
    } catch {
      // Unauthenticated or unavailable
    } finally {
      if (!isCancelled?.()) setLoadingAttribution(false);
    }
  };

  const [promotionDialog, setPromotionDialog] = useState<{
    strategy: Strategy;
    targetStage: 'PAPER' | 'LIVE';
  } | null>(null);

  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [newName, setNewName] = useState<string>('');
  const [newType, setNewType] = useState<Strategy['type']>('STAT_ARB');
  const [newAsset, setNewAsset] = useState<string>('BTC/USD');

  const fetchExperiments = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setExperimentHistory([]);
      return;
    }
    try {
      const res = await authorizedFetch('/api/strategy/experiments');
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setExperimentHistory([]);
        return;
      }
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (!isCancelled?.() && data.success && Array.isArray(data.experiments)) {
        setExperimentHistory(data.experiments);
      }
    } catch {
      // Ignore startup background errors
    }
  };

  const fetchDatasets = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setDatasets([]);
      return;
    }
    try {
      const res = await authorizedFetch('/api/strategy/datasets');
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setDatasets([]);
        return;
      }
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (!isCancelled?.() && data.success && Array.isArray(data.datasets)) {
        setDatasets(data.datasets);
      }
    } catch {
      // Ignore startup background errors
    }
  };

  const handleSyncDatasets = async () => {
    setIsSyncingDatasets(true);
    setBacktestError(null);
    try {
      const targetSym = selectedStrategy?.targetAsset ?? 'BTC/USD';
      const res = await authorizedFetch('/api/strategy/datasets/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbols: [targetSym, 'BTC/USD', 'ETH/USD', 'EUR/USD', 'NVDA', 'SPY'] }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || 'Historical dataset sync failed');
      }
      if (Array.isArray(data.datasets)) {
        setDatasets(data.datasets);
      }
      onRecordResearchAudit?.(
        'HISTORICAL_DATASETS_SYNCED',
        `Synced ${data.syncedSymbols?.length ?? 0} real OHLCV datasets from public market endpoints`
      );
    } catch (err) {
      setBacktestError(err instanceof Error ? err.message : 'Historical dataset sync failed');
    } finally {
      setIsSyncingDatasets(false);
    }
  };

  const fetchMarketVolatility = async () => {
    try {
      const res = await fetch('/api/market/snapshot');
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (data.success) {
        if (data.arateMetricsBySymbol && typeof data.arateMetricsBySymbol === 'object') {
          setLiveVolBySymbol(data.arateMetricsBySymbol as Record<string, { atrPct: number; regime: string }>);
        }
        if (Array.isArray(data.assets) && assets.length === 0) {
          setLiveAssetsSnapshot(data.assets as MarketAsset[]);
        }
      }
    } catch {
      // Ignore background volatility fetch failure
    }
  };

  useEffect(() => {
    if (assets.length > 0) {
      setLiveAssetsSnapshot(assets);
    }
  }, [assets]);

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    void fetchExperiments(isCancelled);
    void fetchDatasets(isCancelled);
    void fetchAttribution(isCancelled);
    return () => {
      cancelled = true;
    };
  }, [sessionVersion, isAuthenticated]);

  useEffect(() => {
    void fetchMarketVolatility();
    const timer = setInterval(() => {
      void fetchMarketVolatility();
    }, 6000);
    return () => clearInterval(timer);
  }, []);

  const handleSelectStrategy = (strat: Strategy) => {
    setSelectedStrategyId(strat.id);
    setLookbackDays(strat.parameters.lookbackDays);
    setStopLossBps(strat.parameters.stopLossBps);
    setTakeProfitBps(strat.parameters.takeProfitBps);
    setMaxLeverage(strat.parameters.maxLeverage);
    setKellyMultiplier(strat.parameters.kellyMultiplier);
    setBacktestError(null);
  };

  const handleRunBacktest = async (overrideSl?: number, overrideTp?: number) => {
    if (!selectedStrategy) {
      setBacktestError('No strategy selected for backtest execution.');
      return;
    }
    const sl = overrideSl ?? stopLossBps;
    const tp = overrideTp ?? takeProfitBps;
    setIsRunningBacktest(true);
    setBacktestError(null);
    try {
      const res = await authorizedFetch('/api/strategy/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategyId: selectedStrategy.id,
          strategyName: selectedStrategy.name,
          strategyType: selectedStrategy.type,
          asset: selectedStrategy.targetAsset,
          lookbackDays,
          stopLossBps: sl,
          takeProfitBps: tp,
          maxLeverage,
          kellyMultiplier,
          feeBps,
          slippageBps,
          forceSynthetic,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || 'Backtest simulation failed');
      }
      setExperiment(data as BacktestExperimentResult);
      await fetchExperiments();
      onRecordResearchAudit?.(
        'BACKTEST_EXECUTED',
        `${selectedStrategy.name} (${selectedStrategy.targetAsset}) · Sharpe ${data.metrics.sharpeRatio}, OOS Sharpe ${data.walkForward.outOfSampleSharpe}, MaxDD -${data.metrics.maxDrawdownPct}%`
      );
    } catch (err) {
      setBacktestError(err instanceof Error ? err.message : 'Backtest service unreachable');
    } finally {
      setIsRunningBacktest(false);
    }
  };

  const handleCreateHypothesis = () => {
    if (!newName.trim() || !onCreateStrategyHypothesis) return;
    const id = `STRAT-${Date.now().toString().slice(-5)}`;
    const created: Strategy = {
      id,
      name: newName.trim(),
      type: newType,
      stage: 'BACKTEST',
      targetAsset: newAsset,
      capitalAllocated: 500000,
      pnlTotal: 0,
      pnlPercent: 0,
      sharpe: 0,
      maxDrawdown: 0,
      winRate: 0,
      status: 'PAUSED',
      parameters: {
        lookbackDays: 90,
        stopLossBps: 45,
        takeProfitBps: 90,
        maxLeverage: 2.0,
        kellyMultiplier: 0.35,
      },
    };
    onCreateStrategyHypothesis(created);
    handleSelectStrategy(created);
    setNewName('');
    setShowNewModal(false);
  };

  const totalModelAllocatedCapital = strategies
    .filter((s) => s.stage === 'LIVE')
    .reduce((acc, s) => acc + s.capitalAllocated, 0);

  const isSplitDate =
    experiment?.equityCurve[experiment.walkForward.inSampleDays]?.date ?? undefined;

  const sharpeHeatClass = (sharpe: number) => {
    if (sharpe >= 2.2) return 'bg-emerald-950/90 text-emerald-300 border-emerald-700/60';
    if (sharpe >= 1.4) return 'bg-emerald-950/45 text-emerald-400 border-emerald-900/50';
    if (sharpe >= 0.7) return 'bg-[#071124] text-slate-200 border-cyan-500/15';
    return 'bg-rose-950/60 text-rose-300 border-rose-900/50';
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="p-4 atlas-glass-panel-glow rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FlaskConical className="w-5 h-5 text-cyan-400 shrink-0" />
              <h2 className="text-base font-bold text-slate-100">
                Strategy Research &amp; Backtesting Laboratory
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Deterministic walk-forward backtester (70% IS / 30% OOS), fee &amp; slippage modeling, 1,000-path bootstrap Monte Carlo, and parameter sensitivity grid.
            </p>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono text-slate-400 tabular-nums flex-wrap">
            <span>Models: <strong className="text-slate-100">{strategies.length}</strong></span>
            <span>·</span>
            <span>OHLCV Datasets: <strong className="text-cyan-300">{datasets.length}</strong></span>
            <span>·</span>
            <span>Live Capital: <strong className="text-amber-300">$0.00M (L0 Locked)</strong></span>
            <span>·</span>
            <span>Simulated Allocation: <strong className="text-slate-200">${(totalModelAllocatedCapital / 1e6).toFixed(2)}M</strong></span>
            <button
              type="button"
              onClick={() => setShowProjectedOverlay((v) => !v)}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
                showProjectedOverlay
                  ? 'bg-cyan-500/18 border-cyan-400/35 text-cyan-200'
                  : 'atlas-glass-subnode text-slate-300 hover:text-slate-100'
              }`}
            >
              <span>Projected PnL Overlay: {showProjectedOverlay ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSyncDatasets()}
              disabled={isSyncingDatasets}
              className="px-3 py-1.5 atlas-glass-subnode hover:border-emerald-400/40 text-emerald-300 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingDatasets ? 'animate-spin' : ''}`} />
              <span>{isSyncingDatasets ? 'Syncing Candles...' : 'Sync Historical Candles'}</span>
            </button>
            {onCreateStrategyHypothesis && (
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="px-3 py-1.5 atlas-btn-primary rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Hypothesis</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-tab bar */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-cyan-500/12">
          <div className="atlas-segmented-group rounded-lg overflow-x-auto max-w-full">
            {(
              [
                { id: 'BACKTEST_EQUITY', label: 'Backtest & Equity Lab' },
                { id: 'CANDIDATE_QUEUE', label: 'Live Candidate Queue' },
                { id: 'PORTFOLIOS_VALIDATION', label: 'Portfolios & Validation' },
                { id: 'DUAL_LANE_ENGINES', label: 'System A & B Dual Lanes' },
                { id: 'FORENSIC_AUDIT', label: 'Forensic 15-Scenario Audit' },
                { id: 'MONTE_CARLO', label: 'Monte Carlo Distribution' },
                { id: 'SENSITIVITY_GRID', label: 'Parameter Sensitivity Grid' },
                { id: 'EXPERIMENT_LEDGER', label: 'Experiment Ledger & Gate' },
                { id: 'ATTRIBUTION', label: 'Performance Attribution' },
              ] as { id: LabSubTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  subTab === tab.id
                    ? 'bg-cyan-500/18 text-cyan-200 font-semibold border border-cyan-400/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {experiment && (
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums flex-wrap">
              <span
                className={`text-[11px] font-semibold ${
                  experiment.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {experiment.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                  ? `HISTORICAL OHLCV (${experiment.provenance.barCount}d)`
                  : 'SYNTHETIC PRNG'}
              </span>
              <span>·</span>
              <span>Run: <strong className="text-slate-200">{experiment.experimentId}</strong></span>
              <span>·</span>
              <span>OOS Sharpe: <strong className={experiment.walkForward.outOfSampleSharpe >= 0.85 ? 'text-emerald-400' : 'text-amber-300'}>{experiment.walkForward.outOfSampleSharpe.toFixed(2)}</strong></span>
              <span>·</span>
              <span>Gate: <strong className={experiment.promotionReadiness.eligible ? 'text-emerald-400' : 'text-amber-300'}>{experiment.promotionReadiness.eligible ? 'ELIGIBLE' : 'REVIEW'}</strong></span>
            </div>
          )}
        </div>
      </div>

      {/* Strategy Selector Strip with Dynamic Projected PnL Overlay */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {strategies.map((strat) => {
          const isSelected = selectedStrategy.id === strat.id;
          const activeAssets = assets.length > 0 ? assets : liveAssetsSnapshot;
          const targetMarketAsset = activeAssets.find((a) => a.symbol === strat.targetAsset);
          const liveAtrPct = liveVolBySymbol[strat.targetAsset]?.atrPct;
          const pnlEst = computeStrategyProjectedPnL({
            strategy: strat,
            asset: targetMarketAsset,
            liveAtrPct,
          });
          const formatCompactUsd = (val: number) => {
            const sign = val >= 0 ? '+' : '-';
            const abs = Math.abs(val);
            return abs >= 1000 ? `${sign}$${(abs / 1000).toFixed(1)}k` : `${sign}$${abs.toLocaleString()}`;
          };

          return (
            <div
              key={strat.id}
              onClick={() => handleSelectStrategy(strat)}
              className={`relative overflow-hidden rounded-xl cursor-pointer transition-all group flex flex-col justify-between ${
                isSelected
                  ? 'atlas-glass-panel-glow border-cyan-400/50'
                  : 'atlas-kpi-card hover:border-cyan-500/35'
              }`}
            >
              <div className="p-3.5">
                <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                  <span
                    className={`font-semibold ${
                      strat.stage === 'LIVE'
                        ? 'text-emerald-400'
                        : strat.stage === 'PAPER'
                        ? 'text-amber-300'
                        : 'text-cyan-300'
                    }`}
                  >
                    {strat.stage}
                  </span>
                  <span className="text-slate-400">{strat.status}</span>
                </div>
                <div className="text-xs font-semibold text-slate-100 truncate mb-1">{strat.name}</div>
                <div className="text-xs font-mono text-slate-400 truncate mb-2">
                  {strat.targetAsset} · {strat.type}
                </div>
                <div className="flex items-center justify-between text-xs font-mono pt-2 border-t border-cyan-500/10 tabular-nums">
                  <span className="text-slate-400">Sharpe {strat.sharpe.toFixed(2)}</span>
                  <span className="text-slate-200 font-semibold">Win {strat.winRate}%</span>
                </div>
              </div>

              {/* Projected PnL Dynamic Overlay */}
              {showProjectedOverlay && (
                <div className="px-3.5 py-2.5 atlas-recessed-surface border-x-0 border-b-0 rounded-none border-t border-cyan-500/20 text-xs font-mono tabular-nums space-y-1 transition-colors">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Projected 30d PnL</span>
                    <span className="text-cyan-300">
                      Vol {pnlEst.effectiveVolPct}% ({pnlEst.volSource === 'ARATE_ATR' ? 'ATR' : '24h'})
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`text-sm font-bold ${
                        pnlEst.projected30dUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatCompactUsd(pnlEst.projected30dUsd)} ({pnlEst.projected30dPct >= 0 ? '+' : ''}
                      {pnlEst.projected30dPct}%)
                    </span>
                    <span className="text-[11px] text-slate-400">R:R {pnlEst.payoffRatio}x</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>±1σ Band</span>
                    <span>
                      {formatCompactUsd(pnlEst.lowBandUsd)} .. {formatCompactUsd(pnlEst.highBandUsd)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {backtestError && (
        <div className="p-3 bg-rose-950/40 border border-rose-500/35 rounded-xl text-xs font-mono text-rose-300">
          Backtest error: {backtestError}
        </div>
      )}

      {/* SUBTAB 0: Instrument Strategy Portfolios, Statistical Validation & Shadow Research */}
      {subTab === 'PORTFOLIOS_VALIDATION' && (
        <StrategyValidationPanel onRecordResearchAudit={onRecordResearchAudit} />
      )}

      {/* SUBTAB 0B: Migrated Strategy Candidate Queue */}
      {subTab === 'CANDIDATE_QUEUE' && (
        <StrategyCandidatesPanel
          projection={mcc.projection}
          selectedSymbol={selectedStrategy?.targetAsset ?? 'BTC/USD'}
        />
      )}

      {/* SUBTAB 1: Backtest & Equity Lab */}
      {subTab === 'BACKTEST_EQUITY' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column (4 cols): Parameter & Cost Calibration */}
          <div className="lg:col-span-4 p-4 atlas-glass-panel rounded-xl space-y-4">
            <div className="flex items-center justify-between border-b border-cyan-500/12 pb-3 gap-2">
              <div className="min-w-0">
                <div className="text-xs font-mono text-slate-400">Calibrating Hypothesis</div>
                <h3 className="text-sm font-semibold text-slate-100 truncate">
                  {selectedStrategy.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onToggleStrategyStatus(selectedStrategy.id)}
                className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  selectedStrategy.status === 'ACTIVE'
                    ? 'bg-emerald-500/18 text-emerald-300 border-emerald-400/40'
                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                }`}
              >
                {selectedStrategy.status}
              </button>
            </div>

            <div className="space-y-3 text-xs font-mono tabular-nums">
              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>Lookback Horizon</span>
                  <span className="text-cyan-300 font-semibold">{lookbackDays} days</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={365}
                  step={5}
                  value={lookbackDays}
                  onChange={(e) => setLookbackDays(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>Stop Loss Threshold</span>
                  <span className="text-rose-400 font-semibold">{stopLossBps} bps</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={180}
                  step={5}
                  value={stopLossBps}
                  onChange={(e) => setStopLossBps(Number(e.target.value))}
                  className="w-full accent-rose-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>Take Profit Target</span>
                  <span className="text-emerald-400 font-semibold">{takeProfitBps} bps</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={320}
                  step={5}
                  value={takeProfitBps}
                  onChange={(e) => setTakeProfitBps(Number(e.target.value))}
                  className="w-full accent-emerald-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>Max Gross Leverage</span>
                  <span className="text-amber-300 font-semibold">{maxLeverage.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={8.0}
                  step={0.5}
                  value={maxLeverage}
                  onChange={(e) => setMaxLeverage(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-slate-300 mb-1">
                  <span>Kelly Sizing Fraction</span>
                  <span className="text-slate-200 font-semibold">{kellyMultiplier.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={kellyMultiplier}
                  onChange={(e) => setKellyMultiplier(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-slate-400 mb-1">Fee (bps/side)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={feeBps}
                    onChange={(e) => setFeeBps(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 atlas-input rounded-lg text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Slippage (bps)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={slippageBps}
                    onChange={(e) => setSlippageBps(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 atlas-input rounded-lg text-slate-100"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-cyan-500/12 space-y-3">
              <div className="p-3 atlas-recessed-surface rounded-lg space-y-1.5 text-[11px] font-mono">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1">
                    <Database className="w-3 h-3 text-cyan-400" />
                    Dataset Mode
                  </span>
                  <button
                    type="button"
                    onClick={() => setForceSynthetic((v) => !v)}
                    className={`px-2 py-0.5 rounded-md border font-semibold transition-colors ${
                      forceSynthetic
                        ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                        : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    }`}
                  >
                    {forceSynthetic ? 'FORCE SYNTHETIC PRNG' : 'AUTO HISTORICAL OHLCV'}
                  </button>
                </div>
                <div className="text-slate-400">
                  {datasets.find((d) => d.symbol === selectedStrategy.targetAsset)
                    ? `Synced: ${datasets.find((d) => d.symbol === selectedStrategy.targetAsset)!.barCount}d (${datasets.find((d) => d.symbol === selectedStrategy.targetAsset)!.source})`
                    : `No synced OHLCV yet for ${selectedStrategy.targetAsset} — click Sync Historical Candles`}
                </div>
              </div>

              {(() => {
                const pineKind = resolvePineSweepPocStrategyKind({
                  strategyId: selectedStrategy.id,
                  strategyName: selectedStrategy.name,
                });
                if (!pineKind) return null;
                return (
                  <div className="p-3 atlas-recessed-surface border-cyan-500/25 rounded-lg space-y-1 text-[11px] font-mono">
                    <div className="flex items-center justify-between text-cyan-300 font-semibold">
                      <span>Pine v6 Engine Active</span>
                      <span>{pineKind === 'ROLLING_POC' ? 'SWEEP + POC' : 'ATR(100)x0.2 POC'}</span>
                    </div>
                    {pineKind === 'ROLLING_POC' ? (
                      <div className="text-slate-400 space-y-0.5">
                        <div>• Swing Pivot(10,10) Sweep &amp; Reclaim + Vol ≥1.3x SMA(20)</div>
                        <div>• Rolling POC (100 bars × 40 bins) TP Magnet</div>
                        <div>• SL Pad: 0.25×ATR(14) · Min R:R 1.5 · Time Stop 40 bars</div>
                      </div>
                    ) : (
                      <div className="text-slate-400 space-y-0.5">
                        <div>• Prior 100-Bar Pool Sweep &amp; Reclaim + Vol ≥1.2x SMA(20)</div>
                        <div>• ATR(100)×0.20 Bin POC (120 bars, max 80 bins, ≤5.0×ATR)</div>
                        <div>• SL Pad: 0.20×ATR(100) · Min R:R 1.2 · Time Stop 50 bars</div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <button
                type="button"
                onClick={() => void handleRunBacktest()}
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
              <div className="p-3 atlas-recessed-surface rounded-lg space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Lifecycle Stage:</span>
                  <span className="font-semibold text-slate-100">{selectedStrategy.stage}</span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  {selectedStrategy.stage === 'BACKTEST' && (
                    <button
                      type="button"
                      onClick={() =>
                        setPromotionDialog({ strategy: selectedStrategy, targetStage: 'PAPER' })
                      }
                      className="px-3 py-1 bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25 rounded-lg whitespace-nowrap shrink-0 transition-colors"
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
                    <span className="text-amber-300 font-semibold">
                      Simulated Allocation Only (Live Execution Locked)
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column (8 cols): Recharts Equity & Drawdown + Tear Sheet */}
          <div className="lg:col-span-8 p-4 atlas-glass-panel rounded-xl space-y-4 min-w-0">
            <div className="flex items-center justify-between border-b border-cyan-500/12 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Walk-Forward Equity Trajectory &amp; Tear Sheet
                </h3>
              </div>
              {experiment && (
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  IS {experiment.walkForward.inSampleDays}d · OOS {experiment.walkForward.outOfSampleDays}d · {experiment.metrics.totalTrades} trades
                </span>
              )}
            </div>

            {experiment ? (
              <div className="space-y-4">
                {/* 8-Metric Tear Sheet */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <div className="text-slate-400">Net Return</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        experiment.metrics.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {experiment.metrics.totalReturnPct >= 0 ? '+' : ''}
                      {experiment.metrics.totalReturnPct}%
                    </div>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <div className="text-slate-400">Sharpe / Sortino</div>
                    <div className="text-sm font-bold text-slate-100 mt-0.5">
                      {experiment.metrics.sharpeRatio.toFixed(2)} / {experiment.metrics.sortinoRatio.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <div className="text-slate-400">Max Drawdown</div>
                    <div className="text-sm font-bold text-rose-400 mt-0.5">
                      -{experiment.metrics.maxDrawdownPct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <div className="text-slate-400">Profit Factor</div>
                    <div className="text-sm font-bold text-cyan-300 mt-0.5">
                      {experiment.metrics.profitFactor.toFixed(2)} ({experiment.metrics.winRatePct}%)
                    </div>
                  </div>
                </div>

                {/* Recharts Equity vs Benchmark Chart */}
                <div className="p-3.5 atlas-recessed-surface rounded-xl space-y-2 min-w-0">
                  <div className="flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums">
                    <span>Strategy Equity vs Benchmark (70% IS / 30% OOS Split)</span>
                    <span className="text-emerald-400 font-semibold">
                      Final ${experiment.metrics.finalEquity.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-56 w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={experiment.equityCurve}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                        <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={24} />
                        <YAxis
                          domain={['auto', 'auto']}
                          tick={{ fill: '#94a3b8', fontSize: 10 }}
                          tickFormatter={(v) => `$${(Number(v) / 1000).toFixed(0)}k`}
                          width={56}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0b1220',
                            borderColor: 'rgba(34, 211, 238, 0.28)',
                            borderRadius: '8px',
                            fontSize: '11px',
                            fontFamily: 'monospace',
                          }}
                        />
                        {isSplitDate && (
                          <ReferenceLine
                            x={isSplitDate}
                            stroke="#f59e0b"
                            strokeDasharray="4 4"
                            label={{ value: 'OOS Start', fill: '#f59e0b', fontSize: 10, position: 'insideTopRight' }}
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
                        />
                        <Line
                          type="monotone"
                          dataKey="equity"
                          name="Strategy Equity ($)"
                          stroke="#10b981"
                          dot={false}
                          strokeWidth={2}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Underwater Drawdown Chart */}
                <div className="p-3.5 atlas-recessed-surface rounded-xl space-y-2 min-w-0">
                  <div className="flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums">
                    <span>Underwater Drawdown Profile (%)</span>
                    <span>
                      Fees ${experiment.metrics.grossFeesUsd.toLocaleString()} · Slippage ${experiment.metrics.slippageCostUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-32 w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={experiment.equityCurve}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                        <XAxis dataKey="date" hide />
                        <YAxis
                          tick={{ fill: '#fb7185', fontSize: 10 }}
                          tickFormatter={(v) => `-${v}%`}
                          width={48}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0b1220',
                            borderColor: 'rgba(34, 211, 238, 0.28)',
                            borderRadius: '8px',
                            fontSize: '11px',
                            fontFamily: 'monospace',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="drawdownPct"
                          name="Drawdown %"
                          stroke="#f43f5e"
                          fill="#f43f5e"
                          fillOpacity={0.22}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Walk-Forward Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums p-3.5 atlas-recessed-surface rounded-lg">
                  <div>
                    <span className="text-slate-400 block">In-Sample Sharpe</span>
                    <span className="text-slate-200 font-semibold">{experiment.walkForward.inSampleSharpe.toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Out-of-Sample Sharpe</span>
                    <span className="text-cyan-300 font-semibold">{experiment.walkForward.outOfSampleSharpe.toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">OOS Retention Ratio</span>
                    <span className="text-slate-200 font-semibold">{experiment.walkForward.oosRetentionRatio.toFixed(2)}x</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Expectancy / Trade</span>
                    <span className="text-emerald-400 font-semibold">
                      {experiment.metrics.expectancyBps >= 0 ? '+' : ''}
                      {experiment.metrics.expectancyBps.toFixed(2)} bps
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-10 text-center atlas-recessed-surface rounded-xl border-dashed border-cyan-500/20 text-xs text-slate-400 space-y-3">
                <FlaskConical className="w-8 h-8 text-cyan-400/70 mx-auto" />
                <div>
                  Configure hypothesis parameters and fee/slippage assumptions, then click{' '}
                  <strong className="text-cyan-300">Run Walk-Forward Backtest</strong> to generate the full IS/OOS tear sheet.
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: Monte Carlo Distribution */}
      {subTab === 'MONTE_CARLO' && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-cyan-500/12 pb-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                1,000-Path Bootstrap Monte Carlo Tail Distribution
              </h3>
            </div>
            {!experiment && (
              <button
                type="button"
                onClick={() => void handleRunBacktest()}
                className="px-3 py-1.5 text-xs font-semibold atlas-btn-primary rounded-lg whitespace-nowrap shrink-0"
              >
                Run Backtest First
              </button>
            )}
          </div>

          {experiment ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 p-4 atlas-recessed-surface rounded-xl min-w-0 space-y-2">
                <div className="text-xs font-mono text-slate-400">
                  Simulated Terminal Return Frequency ({experiment.monteCarlo.iterations} Bootstrap Paths)
                </div>
                <div className="h-64 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={experiment.monteCarlo.histogram}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                      <XAxis dataKey="bucket" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={40} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0b1220',
                          borderColor: 'rgba(34, 211, 238, 0.28)',
                          borderRadius: '8px',
                          fontSize: '11px',
                          fontFamily: 'monospace',
                        }}
                      />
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

              <div className="lg:col-span-4 space-y-2.5 text-xs font-mono tabular-nums">
                {[
                  { label: 'P95 Upside Tail', val: `${experiment.monteCarlo.p95ReturnPct}%`, cls: 'text-emerald-400' },
                  { label: 'P75 Upper Quartile', val: `${experiment.monteCarlo.p75ReturnPct}%`, cls: 'text-emerald-300' },
                  { label: 'P50 Median Path', val: `${experiment.monteCarlo.p50ReturnPct}%`, cls: 'text-slate-100' },
                  { label: 'P25 Lower Quartile', val: `${experiment.monteCarlo.p25ReturnPct}%`, cls: 'text-amber-300' },
                  { label: 'P05 Stress Tail', val: `${experiment.monteCarlo.p05ReturnPct}%`, cls: 'text-rose-400' },
                  { label: 'P95 Worst Drawdown', val: `-${experiment.monteCarlo.p95MaxDrawdownPct}%`, cls: 'text-rose-400' },
                  { label: 'Ruin Risk (≥20% DD)', val: `${experiment.monteCarlo.ruinProbabilityPct}%`, cls: experiment.monteCarlo.ruinProbabilityPct <= 2.5 ? 'text-emerald-400' : 'text-rose-400' },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="p-3 atlas-recessed-surface rounded-lg flex justify-between"
                  >
                    <span className="text-slate-400">{row.label}</span>
                    <span className={`font-bold ${row.cls}`}>{row.val}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-slate-400 font-mono atlas-recessed-surface rounded-xl">
              Execute a walk-forward backtest run to populate the 1,000-path Monte Carlo fan distribution.
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: Parameter Sensitivity Grid */}
      {subTab === 'SENSITIVITY_GRID' && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-cyan-500/12 pb-3">
            <div className="flex items-center gap-2">
              <Grid3X3 className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                5×5 Stop-Loss × Take-Profit Sharpe Sensitivity Heatmap
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Click any cell to apply parameters &amp; re-run
            </span>
          </div>

          {experiment ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr>
                    <th className="p-2 text-left text-slate-400 border border-cyan-500/15 bg-[#050d1e]">
                      SL \ TP (bps)
                    </th>
                    {experiment.sensitivityGrid.takeProfits.map((tp) => (
                      <th
                        key={tp}
                        className="p-2 text-center text-slate-300 border border-cyan-500/15 bg-[#050d1e]"
                      >
                        TP {tp}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {experiment.sensitivityGrid.stopLosses.map((sl) => (
                    <tr key={sl}>
                      <td className="p-2 font-semibold text-slate-300 border border-cyan-500/15 bg-[#050d1e] whitespace-nowrap">
                        SL {sl} bps
                      </td>
                      {experiment.sensitivityGrid.takeProfits.map((tp) => {
                        const cell = experiment.sensitivityGrid.cells.find(
                          (c) => c.stopLossBps === sl && c.takeProfitBps === tp
                        );
                        if (!cell) return null;
                        const isCenter = sl === stopLossBps && tp === takeProfitBps;
                        return (
                          <td key={`${sl}-${tp}`} className="p-1 border border-cyan-500/10">
                            <button
                              type="button"
                              onClick={() => {
                                setStopLossBps(sl);
                                setTakeProfitBps(tp);
                                setSubTab('BACKTEST_EQUITY');
                                void handleRunBacktest(sl, tp);
                              }}
                              className={`w-full p-2 rounded-lg border text-center transition-colors ${sharpeHeatClass(
                                cell.sharpeRatio
                              )} ${isCenter ? 'ring-1 ring-cyan-400' : 'hover:border-cyan-500/70'}`}
                            >
                              <div className="font-bold">SR {cell.sharpeRatio.toFixed(2)}</div>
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
            <div className="p-8 text-center text-xs text-slate-400 font-mono atlas-recessed-surface rounded-xl">
              Execute a backtest run first to compute the 25-point Stop-Loss / Take-Profit Sharpe plateau.
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: Experiment Ledger & Promotion Gate */}
      {subTab === 'EXPERIMENT_LEDGER' && (
        <div className="space-y-6">
          {experiment && (
            <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Institutional Promotion Readiness Gate ({selectedStrategy.name})
                </h3>
                <span
                  className={`text-xs font-mono font-bold ${
                    experiment.promotionReadiness.eligible ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {experiment.promotionReadiness.eligible
                    ? 'ALL GATES PASSED'
                    : 'REQUIRES CALIBRATION'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                {experiment.promotionReadiness.checks.map((chk) => (
                  <div
                    key={chk.rule}
                    className="p-3 atlas-recessed-surface rounded-lg space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      {chk.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <span className="text-slate-400">Req {chk.required}</span>
                    </div>
                    <div className="text-slate-200 font-semibold">{chk.rule}</div>
                    <div className={chk.passed ? 'text-emerald-400' : 'text-rose-400'}>
                      Actual: {chk.actual}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Server Experiment Ledger ({experimentHistory.length} runs recorded)
                </h3>
              </div>
            </div>

            {experimentHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="border-b border-cyan-500/12 text-slate-400 text-left">
                      <th className="py-2 pr-4">Experiment ID</th>
                      <th className="py-2 pr-4">Strategy · Asset</th>
                      <th className="py-2 pr-4">Dataset Provenance</th>
                      <th className="py-2 pr-4 text-right">IS Sharpe</th>
                      <th className="py-2 pr-4 text-right">OOS Sharpe</th>
                      <th className="py-2 pr-4 text-right">Return</th>
                      <th className="py-2 pr-4 text-right">Max DD</th>
                      <th className="py-2 text-right">Gate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cyan-500/10 tabular-nums">
                    {experimentHistory.map((row) => (
                      <tr key={row.experimentId} className="hover:bg-cyan-500/5 transition-colors">
                        <td className="py-2.5 pr-4 text-cyan-300 font-semibold">{row.experimentId}</td>
                        <td className="py-2.5 pr-4 text-slate-200">
                          {row.strategyName} · <span className="text-slate-400">{row.asset}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-[11px]">
                          <span
                            className={`font-semibold ${
                              row.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                                ? 'text-emerald-300'
                                : 'text-amber-300'
                            }`}
                          >
                            {row.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                              ? `HISTORICAL (${row.provenance.barCount}d · Causal)`
                              : 'SYNTHETIC PRNG'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-300">
                          {row.walkForward.inSampleSharpe.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-100 font-semibold">
                          {row.walkForward.outOfSampleSharpe.toFixed(2)}
                        </td>
                        <td
                          className={`py-2.5 pr-4 text-right font-semibold ${
                            row.metrics.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {row.metrics.totalReturnPct >= 0 ? '+' : ''}
                          {row.metrics.totalReturnPct}%
                        </td>
                        <td className="py-2.5 pr-4 text-right text-rose-400">
                          -{row.metrics.maxDrawdownPct.toFixed(2)}%
                        </td>
                        <td
                          className={`py-2.5 text-right font-semibold ${
                            row.promotionReadiness.eligible ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          {row.promotionReadiness.eligible ? 'ELIGIBLE' : 'REVIEW'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-6 text-center text-xs font-mono text-slate-400 atlas-recessed-surface rounded-xl">
                No experiments recorded yet in this server session. Run a backtest to log provenance.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 5: Performance Attribution (OMS -> ATTR -> Model Validation) */}
      {subTab === 'ATTRIBUTION' && (
        <div className="space-y-6">
          <div className="p-4 atlas-glass-panel rounded-xl space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-cyan-500/12 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-100">
                  Performance Attribution &amp; Model Validation Feedback (OMS → ATTR → ML)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Decomposes realized &amp; mark-to-market P&amp;L, commissions, and execution slippage across Strategy, ARATE Regime, and Instrument.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchAttribution()}
                disabled={loadingAttribution}
                className="px-3 py-1.5 text-xs font-mono rounded-lg atlas-glass-subnode text-slate-200 hover:text-cyan-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAttribution ? 'animate-spin' : ''}`} />
                <span>Refresh Attribution</span>
              </button>
            </div>

            {attribution ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <span className="text-slate-400 block">Realized P&amp;L</span>
                    <span className={`text-sm font-bold ${attribution.totalRealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${attribution.totalRealizedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <span className="text-slate-400 block">Unrealized P&amp;L</span>
                    <span className={`text-sm font-bold ${attribution.totalUnrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${attribution.totalUnrealizedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <span className="text-slate-400 block">Commissions</span>
                    <span className="text-sm font-bold text-amber-400">-${attribution.totalFeesUsd.toLocaleString()}</span>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <span className="text-slate-400 block">Slippage Cost</span>
                    <span className="text-sm font-bold text-amber-300">-${attribution.estimatedSlippageCostUsd.toLocaleString()}</span>
                  </div>
                  <div className="p-3 atlas-recessed-surface rounded-lg">
                    <span className="text-slate-400 block">Net Attributed</span>
                    <span className={`text-sm font-bold ${attribution.netAttributedPnlUsd >= 0 ? 'text-cyan-300' : 'text-rose-400'}`}>
                      ${attribution.netAttributedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="p-3 atlas-recessed-surface border-cyan-500/25 rounded-lg text-xs font-mono text-cyan-200">
                  Model Validation Feedback: {attribution.feedbackToModelValidation}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {[
                    { title: 'Attribution by Strategy', rows: attribution.byStrategy },
                    { title: 'Attribution by ARATE Regime', rows: attribution.byRegime },
                  ].map((tbl) => (
                    <div key={tbl.title} className="p-3.5 atlas-recessed-surface rounded-xl space-y-2">
                      <div className="text-xs font-bold font-mono text-slate-200">{tbl.title}</div>
                      {tbl.rows.length === 0 ? (
                        <div className="text-xs font-mono text-slate-400 py-3">No fills or open lots attributed yet.</div>
                      ) : (
                        <table className="w-full text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="border-b border-cyan-500/12 text-slate-400 text-left">
                              <th className="py-1.5 pr-2">Bucket</th>
                              <th className="py-1.5 pr-2 text-right">Trades</th>
                              <th className="py-1.5 pr-2 text-right">Net P&amp;L</th>
                              <th className="py-1.5 text-right">Health</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-cyan-500/10">
                            {tbl.rows.map((r) => (
                              <tr key={r.key} className="hover:bg-cyan-500/5 transition-colors">
                                <td className="py-1.5 pr-2 text-slate-200">{r.key}</td>
                                <td className="py-1.5 pr-2 text-right text-slate-400">{r.tradesCount}</td>
                                <td className={`py-1.5 pr-2 text-right font-semibold ${r.netPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                  ${r.netPnlUsd.toLocaleString()}
                                </td>
                                <td className="py-1.5 text-right text-cyan-300">{r.modelHealthFlag}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs font-mono text-slate-400 atlas-recessed-surface rounded-xl">
                Sign in with an Analyst, Trader, or Owner account to load server-side Performance Attribution.
              </div>
            )}
          </div>
        </div>
      )}

      {(subTab === 'DUAL_LANE_ENGINES' || subTab === 'FORENSIC_AUDIT') && (
        <DualLaneForensicPanel
          mode={subTab}
          selectedAssetSymbol={selectedStrategy?.targetAsset ?? 'BTC/USD'}
          onRecordAudit={onRecordResearchAudit}
        />
      )}

      {/* Promotion Confirmation Modal */}
      {promotionDialog && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full atlas-glass-panel-glow rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              <h4 className="text-sm font-bold text-slate-100">
                Confirm Lifecycle Promotion to {promotionDialog.targetStage}
              </h4>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Promoting <strong className="text-slate-100">{promotionDialog.strategy.name}</strong> into{' '}
              <strong className="text-amber-300">{promotionDialog.targetStage}</strong> enforces Risk Guardian exposure limits and hard stop caps.
            </p>

            <div className="p-3.5 atlas-recessed-surface rounded-lg text-xs font-mono space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-400">
                <span>Allocated Capital:</span>
                <span className="text-slate-100">
                  ${promotionDialog.strategy.capitalAllocated.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Stop Loss Hard Cap:</span>
                <span className="text-rose-400">
                  {stopLossBps} bps
                </span>
              </div>
              {experiment && (
                <div className="flex justify-between text-slate-400">
                  <span>Latest Backtest Gate:</span>
                  <span
                    className={
                      experiment.promotionReadiness.eligible
                        ? 'text-emerald-400 font-semibold'
                        : 'text-amber-300 font-semibold'
                    }
                  >
                    {experiment.promotionReadiness.eligible ? 'PASSED' : 'OVERRIDE REVIEW'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPromotionDialog(null)}
                className="px-3 py-1.5 text-xs atlas-glass-subnode rounded-lg text-slate-300 hover:text-slate-100 whitespace-nowrap shrink-0 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateStrategyStage(promotionDialog.strategy.id, promotionDialog.targetStage);
                  setPromotionDialog(null);
                }}
                className="px-4 py-1.5 text-xs font-semibold atlas-btn-primary rounded-lg whitespace-nowrap shrink-0"
              >
                Authorize Promotion
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Research Hypothesis Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full atlas-glass-panel-glow rounded-xl p-5 space-y-4">
            <h4 className="text-sm font-bold text-slate-100">Register New Strategy Hypothesis</h4>

            <div className="space-y-3 text-xs font-mono">
              <div>
                <label className="block text-slate-400 mb-1">Strategy Name</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. BTC/ETH Cross-Exchange Basis"
                  className="w-full px-3 py-2 atlas-input rounded-lg text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Archetype</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as Strategy['type'])}
                    className="w-full px-3 py-2 atlas-input rounded-lg text-slate-100"
                  >
                    <option value="STAT_ARB">STAT_ARB</option>
                    <option value="MARKET_MAKING">MARKET_MAKING</option>
                    <option value="VOL_ARB">VOL_ARB</option>
                    <option value="MOMENTUM">MOMENTUM</option>
                    <option value="PREDICTION_ARB">PREDICTION_ARB</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Target Instrument</label>
                  <select
                    value={newAsset}
                    onChange={(e) => setNewAsset(e.target.value)}
                    className="w-full px-3 py-2 atlas-input rounded-lg text-slate-100"
                  >
                    <option value="BTC/USD">BTC/USD</option>
                    <option value="ETH/USD">ETH/USD</option>
                    <option value="EUR/USD">EUR/USD</option>
                    <option value="NVDA">NVDA</option>
                    <option value="SPY">SPY</option>
                    <option value="GOLD">GOLD</option>
                    <option value="PRED-FED-RATE">PRED-FED-RATE</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-3 py-1.5 text-xs atlas-glass-subnode rounded-lg text-slate-300 hover:text-slate-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateHypothesis}
                disabled={!newName.trim()}
                className="px-4 py-1.5 text-xs font-semibold atlas-btn-primary rounded-lg disabled:opacity-50"
              >
                Create in Backtest
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
