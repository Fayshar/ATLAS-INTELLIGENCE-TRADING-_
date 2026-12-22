import React, { useEffect, useRef, useState } from 'react';
import { MarketAsset, Strategy } from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  runStrategyResearchExperiment,
  type BacktestExperimentResult,
  type DatasetProvenance,
} from '../domain/strategyBacktester';
import {
  computeStrategyProjectedPnL,
  type PerformanceAttributionSummary,
} from '../domain/strategyOrchestrator';
import { StrategyValidationPanel } from './StrategyValidationPanel';
import { DualLaneForensicPanel } from './DualLaneForensicPanel';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import { StrategyCandidatesPanel } from './mcc/MathAndStrategyIntelPanels';
import { BacktestWorkbench } from './backtesting/BacktestWorkbench';
import { SimulatedTradeBlotter } from './backtesting/SimulatedTradeBlotter';
import { BacktestComparePanel } from './backtesting/BacktestComparePanel';
import { MonteCarloFanPanel } from './backtesting/MonteCarloFanPanel';
import { SensitivityHeatmapPanel } from './backtesting/SensitivityHeatmapPanel';
import { ProbabilisticDnaEvolutionLab } from './backtesting/ProbabilisticDnaEvolutionLab';
import {
  FlaskConical,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  History,
  Plus,
  RefreshCw,
} from 'lucide-react';

type LabSubTab =
  | 'BACKTEST_EQUITY'
  | 'TRADE_BLOTTER'
  | 'MONTE_CARLO'
  | 'SENSITIVITY_GRID'
  | 'COMPARE_RUNS'
  | 'EXPERIMENT_LEDGER'
  | 'CANDIDATE_QUEUE'
  | 'PORTFOLIOS_VALIDATION'
  | 'DUAL_LANE_ENGINES'
  | 'FORENSIC_AUDIT'
  | 'ATTRIBUTION'
  | 'DNA_EVOLUTION';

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
  const [strategySearch, setStrategySearch] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<'ALL' | 'BACKTEST' | 'PAPER' | 'LIVE'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED'>('ALL');
  const [stratSortBy, setStratSortBy] = useState<'name' | 'sharpe' | 'winRate' | 'projected'>('sharpe');
  const [stratSortDir, setStratSortDir] = useState<'asc' | 'desc'>('desc');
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
      key === 'TRADE_BLOTTER' ||
      key === 'COMPARE_RUNS' ||
      key === 'CANDIDATE_QUEUE' ||
      key === 'PORTFOLIOS_VALIDATION' ||
      key === 'FORENSIC_AUDIT' ||
      key === 'MONTE_CARLO' ||
      key === 'SENSITIVITY_GRID' ||
      key === 'EXPERIMENT_LEDGER' ||
      key === 'ATTRIBUTION' ||
      key === 'DNA_EVOLUTION'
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
  const [initialCapital, setInitialCapital] = useState<number>(1000000);
  const [walkForwardSplitPct, setWalkForwardSplitPct] = useState<number>(70);

  const [isRunningBacktest, setIsRunningBacktest] = useState<boolean>(false);
  const [backtestError, setBacktestError] = useState<string | null>(null);
  const [executionOrigin, setExecutionOrigin] = useState<'SERVER_LEDGER' | 'LOCAL_SANDBOX' | null>(null);
  const [experiment, setExperiment] = useState<BacktestExperimentResult | null>(null);
  const [capturedRuns, setCapturedRuns] = useState<BacktestExperimentResult[]>([]);
  const [compareBaselineId, setCompareBaselineId] = useState<string | null>(null);
  const [compareCandidateId, setCompareCandidateId] = useState<string | null>(null);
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

  const newNameInputRef = useRef<HTMLInputElement | null>(null);
  const promotionCancelRef = useRef<HTMLButtonElement | null>(null);
  useDialogA11y(showNewModal, () => setShowNewModal(false), newNameInputRef);
  useDialogA11y(Boolean(promotionDialog), () => setPromotionDialog(null), promotionCancelRef);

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

  const recordCapturedRun = (result: BacktestExperimentResult) => {
    setExperiment(result);
    setCapturedRuns((prev) => {
      const next = [result, ...prev.filter((r) => r.experimentId !== result.experimentId)].slice(
        0,
        15
      );
      return next;
    });
    setCompareCandidateId(result.experimentId);
    setCompareBaselineId((prev) => prev ?? result.experimentId);
  };

  useEffect(() => {
    if (experiment !== null || !selectedStrategy) return;
    const activeAssets = assets.length > 0 ? assets : liveAssetsSnapshot;
    const spotPrice = activeAssets.find((a) => a.symbol === selectedStrategy.targetAsset)?.price;
    const initialRun = runStrategyResearchExperiment({
      strategyId: selectedStrategy.id,
      strategyName: selectedStrategy.name,
      strategyType: selectedStrategy.type,
      asset: selectedStrategy.targetAsset,
      spotPrice,
      initialCapital,
      lookbackDays,
      stopLossBps,
      takeProfitBps,
      maxLeverage,
      kellyMultiplier,
      feeBps,
      slippageBps,
      walkForwardSplitPct,
      forceSynthetic: true,
    });
    setExecutionOrigin('LOCAL_SANDBOX');
    recordCapturedRun(initialRun);
    // Populate an immediate deterministic baseline tear sheet on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

    if (!isAuthenticated) {
      const activeAssets = assets.length > 0 ? assets : liveAssetsSnapshot;
      const spotPrice = activeAssets.find((a) => a.symbol === selectedStrategy.targetAsset)?.price;
      const localResult = runStrategyResearchExperiment({
        strategyId: selectedStrategy.id,
        strategyName: selectedStrategy.name,
        strategyType: selectedStrategy.type,
        asset: selectedStrategy.targetAsset,
        spotPrice,
        initialCapital,
        lookbackDays,
        stopLossBps: sl,
        takeProfitBps: tp,
        maxLeverage,
        kellyMultiplier,
        feeBps,
        slippageBps,
        walkForwardSplitPct,
        forceSynthetic: true,
      });
      setExecutionOrigin('LOCAL_SANDBOX');
      recordCapturedRun(localResult);
      setExperimentHistory((prev) => [
        {
          experimentId: localResult.experimentId,
          timestamp: localResult.timestamp,
          strategyName: localResult.strategyName,
          strategyType: localResult.strategyType,
          asset: localResult.asset,
          provenance: localResult.provenance,
          metrics: localResult.metrics,
          walkForward: localResult.walkForward,
          promotionReadiness: localResult.promotionReadiness,
        },
        ...prev.filter((r) => r.experimentId !== localResult.experimentId).slice(0, 19),
      ]);
      setIsRunningBacktest(false);
      return;
    }

    try {
      const res = await authorizedFetch('/api/strategy/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategyId: selectedStrategy.id,
          strategyName: selectedStrategy.name,
          strategyType: selectedStrategy.type,
          asset: selectedStrategy.targetAsset,
          initialCapital,
          lookbackDays,
          stopLossBps: sl,
          takeProfitBps: tp,
          maxLeverage,
          kellyMultiplier,
          feeBps,
          slippageBps,
          walkForwardSplitPct,
          forceSynthetic,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || 'Backtest simulation failed');
      }
      const result = data as BacktestExperimentResult;
      setExecutionOrigin('SERVER_LEDGER');
      recordCapturedRun(result);
      await fetchExperiments();
      onRecordResearchAudit?.(
        'BACKTEST_EXECUTED',
        `${selectedStrategy.name} (${selectedStrategy.targetAsset}) · Sharpe ${result.metrics.sharpeRatio}, OOS Sharpe ${result.walkForward.outOfSampleSharpe}, MaxDD -${result.metrics.maxDrawdownPct}%`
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

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="p-4 atlas-glass-panel-glow rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2">
              <FlaskConical className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Strategy Research &amp; Backtesting Laboratory
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Deterministic walk-forward backtester (custom IS/OOS split), bar-by-bar simulated trade blotter, fee &amp; slippage drag, 1,000-path bootstrap Monte Carlo, and 5×5 sensitivity grid.
            </p>
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums flex-wrap">
            <span>Models: <strong className="text-slate-900 dark:text-slate-100">{strategies.length}</strong></span>
            <span>·</span>
            <span>OHLCV Datasets: <strong className="text-blue-700 dark:text-blue-300">{datasets.length}</strong></span>
            <span>·</span>
            <span>Live Capital: <strong className="text-blue-700 dark:text-blue-300">$0.00M (L0 Locked)</strong></span>
            <span>·</span>
            <span>Simulated Allocation: <strong className="text-slate-900 dark:text-slate-200">${(totalModelAllocatedCapital / 1e6).toFixed(2)}M</strong></span>
            <button
              type="button"
              onClick={() => setShowProjectedOverlay((v) => !v)}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
                showProjectedOverlay
                  ? 'bg-blue-500/18 border-blue-500/40 text-blue-800 dark:text-blue-200'
                  : 'atlas-glass-subnode text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span>Projected PnL Overlay: {showProjectedOverlay ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSyncDatasets()}
              disabled={isSyncingDatasets}
              className="px-3 py-1.5 atlas-glass-subnode hover:border-emerald-500/45 text-emerald-700 dark:text-emerald-300 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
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
        <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-slate-300/70 dark:border-slate-700/60">
          <div className="atlas-segmented-group rounded-lg overflow-x-auto max-w-full">
            {(
              [
                { id: 'BACKTEST_EQUITY', label: 'Backtest & Equity Lab' },
                { id: 'DNA_EVOLUTION', label: 'DNA Evolution Lab' },
                { id: 'TRADE_BLOTTER', label: 'Simulated Trade Blotter' },
                { id: 'MONTE_CARLO', label: 'Monte Carlo Distribution' },
                { id: 'SENSITIVITY_GRID', label: 'Sensitivity Grid' },
                { id: 'COMPARE_RUNS', label: 'Compare Runs' },
                { id: 'EXPERIMENT_LEDGER', label: 'Ledger & Gate' },
                { id: 'CANDIDATE_QUEUE', label: 'Candidate Queue' },
                { id: 'PORTFOLIOS_VALIDATION', label: 'Portfolios & Validation' },
                { id: 'DUAL_LANE_ENGINES', label: 'Dual Lanes' },
                { id: 'FORENSIC_AUDIT', label: '15-Scenario Audit' },
                { id: 'ATTRIBUTION', label: 'Attribution' },
              ] as { id: LabSubTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  subTab === tab.id
                    ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {experiment && (
            <div className="flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums flex-wrap">
              <span
                className={`text-[11px] font-semibold ${
                  experiment.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-blue-700 dark:text-blue-300'
                }`}
              >
                {experiment.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                  ? `HISTORICAL OHLCV (${experiment.provenance.barCount}d)`
                  : executionOrigin === 'LOCAL_SANDBOX'
                  ? 'SANDBOX SYNTHETIC'
                  : 'SYNTHETIC PRNG'}
              </span>
              <span>·</span>
              <span>Run: <strong className="text-slate-900 dark:text-slate-200">{experiment.experimentId}</strong></span>
              <span>·</span>
              <span>OOS Sharpe: <strong className={experiment.walkForward.outOfSampleSharpe >= 0.85 ? 'text-emerald-700 dark:text-emerald-400' : 'text-blue-700 dark:text-blue-300'}>{experiment.walkForward.outOfSampleSharpe.toFixed(2)}</strong></span>
              <span>·</span>
              <span>Gate: <strong className={experiment.promotionReadiness.eligible ? 'text-emerald-700 dark:text-emerald-400' : 'text-blue-700 dark:text-blue-300'}>{experiment.promotionReadiness.eligible ? 'ELIGIBLE' : 'REVIEW'}</strong></span>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Searchable Strategy Catalog Table */}
      <div className="atlas-glass-panel rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2 text-xs font-mono flex-wrap">
            <span className="font-bold text-slate-900 dark:text-slate-200 uppercase tracking-wider">Strategy Hypothesis Catalog</span>
            <div className="atlas-segmented-group flex items-center gap-1 p-0.5 rounded-md">
              {(['ALL', 'BACKTEST', 'PAPER', 'LIVE'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                    stageFilter === st
                      ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="atlas-segmented-group flex items-center gap-1 p-0.5 rounded-md">
              {(['ALL', 'ACTIVE', 'PAUSED'] as const).map((sf) => (
                <button
                  key={sf}
                  type="button"
                  onClick={() => setStatusFilter(sf)}
                  className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                    statusFilter === sf
                      ? 'bg-blue-500/20 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {sf}
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={strategySearch}
            onChange={(e) => setStrategySearch(e.target.value)}
            placeholder="Filter strategy, symbol, or archetype..."
            aria-label="Filter strategies"
            className="atlas-input px-3 py-1.5 text-xs font-mono rounded-lg w-64 max-w-full"
          />
        </div>

        <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
          {(() => {
            const activeAssets = assets.length > 0 ? assets : liveAssetsSnapshot;
            const q = strategySearch.trim().toLowerCase();
            const enriched = strategies
              .map((strat) => {
                const targetMarketAsset = activeAssets.find((a) => a.symbol === strat.targetAsset);
                const liveAtrPct = liveVolBySymbol[strat.targetAsset]?.atrPct;
                const pnlEst = computeStrategyProjectedPnL({
                  strategy: strat,
                  asset: targetMarketAsset,
                  liveAtrPct,
                });
                return { strat, pnlEst };
              })
              .filter(({ strat }) => {
                const stageOk = stageFilter === 'ALL' || strat.stage === stageFilter;
                const statusOk = statusFilter === 'ALL' || strat.status === statusFilter;
                const qOk =
                  !q ||
                  strat.name.toLowerCase().includes(q) ||
                  strat.targetAsset.toLowerCase().includes(q) ||
                  strat.type.toLowerCase().includes(q);
                return stageOk && statusOk && qOk;
              })
              .sort((a, b) => {
                const dir = stratSortDir === 'asc' ? 1 : -1;
                if (stratSortBy === 'name') return a.strat.name.localeCompare(b.strat.name) * dir;
                if (stratSortBy === 'sharpe') return (a.strat.sharpe - b.strat.sharpe) * dir;
                if (stratSortBy === 'winRate') return (a.strat.winRate - b.strat.winRate) * dir;
                return (a.pnlEst.projected30dUsd - b.pnlEst.projected30dUsd) * dir;
              });

            const toggleStratSort = (col: typeof stratSortBy) => {
              if (stratSortBy === col) setStratSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
              else {
                setStratSortBy(col);
                setStratSortDir(col === 'name' ? 'asc' : 'desc');
              }
            };

            const formatCompactUsd = (val: number) => {
              const sign = val >= 0 ? '+' : '-';
              const abs = Math.abs(val);
              return abs >= 1000 ? `${sign}$${(abs / 1000).toFixed(1)}k` : `${sign}$${abs.toLocaleString()}`;
            };

            return (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="border-b border-slate-300/70 dark:border-slate-700/60 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 sticky top-0 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button type="button" onClick={() => toggleStratSort('name')} className="hover:text-blue-700 dark:hover:text-blue-300">
                        Strategy {stratSortBy === 'name' ? (stratSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Asset · Archetype</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Stage</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => toggleStratSort('sharpe')} className="hover:text-blue-300">
                        Sharpe {stratSortBy === 'sharpe' ? (stratSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => toggleStratSort('winRate')} className="hover:text-blue-300">
                        Win % {stratSortBy === 'winRate' ? (stratSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    {showProjectedOverlay && (
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => toggleStratSort('projected')} className="hover:text-blue-300">
                          Projected 30d PnL {stratSortBy === 'projected' ? (stratSortDir === 'asc' ? '↑' : '↓') : ''}
                        </button>
                      </th>
                    )}
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {enriched.length === 0 ? (
                    <tr>
                      <td colSpan={showProjectedOverlay ? 7 : 6} className="py-6 text-center text-slate-400">
                        No strategies match your filters.
                      </td>
                    </tr>
                  ) : (
                    enriched.map(({ strat, pnlEst }) => {
                      const isSelected = selectedStrategy.id === strat.id;
                      return (
                        <tr
                          key={strat.id}
                          onClick={() => handleSelectStrategy(strat)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">{strat.name}</td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                            {strat.targetAsset} · {strat.type}
                          </td>
                          <td
                            className={`py-2.5 px-3 font-semibold ${
                              strat.stage === 'LIVE'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : strat.stage === 'PAPER'
                                ? 'text-blue-700 dark:text-blue-300'
                                : 'text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {strat.stage}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-800 dark:text-slate-200">
                            {strat.sharpe.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-800 dark:text-slate-200 font-semibold">
                            {strat.winRate}%
                          </td>
                          {showProjectedOverlay && (
                            <td className="py-2.5 px-3 text-right">
                              <span
                                className={`font-bold ${
                                  pnlEst.projected30dUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatCompactUsd(pnlEst.projected30dUsd)} ({pnlEst.projected30dPct >= 0 ? '+' : ''}
                                {pnlEst.projected30dPct}%)
                              </span>
                              <span className="block text-[10px] text-slate-500">
                                ±1σ {formatCompactUsd(pnlEst.lowBandUsd)}..{formatCompactUsd(pnlEst.highBandUsd)} · R:R {pnlEst.payoffRatio}x
                              </span>
                            </td>
                          )}
                          <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => onToggleStrategyStatus(strat.id)}
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold transition-colors ${
                                strat.status === 'ACTIVE'
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                                  : 'atlas-glass-subnode text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {strat.status}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            );
          })()}
        </div>
      </div>

      {backtestError && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/35 rounded-xl text-xs font-mono text-rose-700 dark:text-rose-300">
          Backtest error: {backtestError}
        </div>
      )}

      {experiment?.provenance?.dataSource === 'INSUFFICIENT_SAMPLE' && (
        <div className="p-4 bg-blue-500/10 border border-blue-500/35 rounded-xl flex items-center justify-between flex-wrap gap-3 text-xs font-mono">
          <div className="text-blue-800 dark:text-blue-200">
            <strong>Fail-Closed Historical Guard:</strong> No synced historical OHLCV dataset found on the server for{' '}
            <strong>{selectedStrategy?.targetAsset}</strong>. Sync candles or enable Synthetic PRNG simulation.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSyncDatasets()}
              disabled={isSyncingDatasets}
              className="px-3 py-1.5 atlas-glass-subnode rounded-lg text-emerald-700 dark:text-emerald-300 font-semibold"
            >
              Sync Historical Candles
            </button>
            <button
              type="button"
              onClick={() => {
                setForceSynthetic(true);
                void handleRunBacktest();
              }}
              className="px-3 py-1.5 atlas-btn-primary rounded-lg font-semibold"
            >
              Switch to Synthetic PRNG
            </button>
          </div>
        </div>
      )}

      {/* SUBTAB 0: Instrument Strategy Portfolios, Statistical Validation & Shadow Research */}
      {subTab === 'PORTFOLIOS_VALIDATION' && (
        <StrategyValidationPanel onRecordResearchAudit={onRecordResearchAudit} />
      )}

      {/* SUBTAB 0C: Shadow-Only Probabilistic DNA Evolution Lab */}
      {subTab === 'DNA_EVOLUTION' && (
        <ProbabilisticDnaEvolutionLab
          defaultAsset={selectedStrategy?.targetAsset ?? 'BTC/USD'}
          defaultStrategyType={selectedStrategy?.type ?? 'MOMENTUM'}
          availableAssets={
            liveAssetsSnapshot.length > 0
              ? liveAssetsSnapshot.map((a) => a.symbol)
              : undefined
          }
          onRecordResearchAudit={onRecordResearchAudit}
        />
      )}

      {/* SUBTAB 0B: Migrated Strategy Candidate Queue */}
      {subTab === 'CANDIDATE_QUEUE' && (
        <StrategyCandidatesPanel
          projection={mcc.projection}
          selectedSymbol={selectedStrategy?.targetAsset ?? 'BTC/USD'}
        />
      )}

      {/* SUBTAB 1: Backtest & Equity Lab */}
      {subTab === 'BACKTEST_EQUITY' && selectedStrategy && (
        <BacktestWorkbench
          selectedStrategy={selectedStrategy}
          lookbackDays={lookbackDays}
          onLookbackDaysChange={setLookbackDays}
          stopLossBps={stopLossBps}
          onStopLossBpsChange={setStopLossBps}
          takeProfitBps={takeProfitBps}
          onTakeProfitBpsChange={setTakeProfitBps}
          maxLeverage={maxLeverage}
          onMaxLeverageChange={setMaxLeverage}
          kellyMultiplier={kellyMultiplier}
          onKellyMultiplierChange={setKellyMultiplier}
          feeBps={feeBps}
          onFeeBpsChange={setFeeBps}
          slippageBps={slippageBps}
          onSlippageBpsChange={setSlippageBps}
          initialCapital={initialCapital}
          onInitialCapitalChange={setInitialCapital}
          walkForwardSplitPct={walkForwardSplitPct}
          onWalkForwardSplitPctChange={setWalkForwardSplitPct}
          forceSynthetic={forceSynthetic}
          onToggleForceSynthetic={() => setForceSynthetic((v) => !v)}
          datasets={datasets}
          isRunningBacktest={isRunningBacktest}
          isGuestPreviewMode={!isAuthenticated}
          experiment={experiment}
          baselineExperimentId={compareBaselineId ?? undefined}
          onRunBacktest={handleRunBacktest}
          onToggleStrategyStatus={onToggleStrategyStatus}
          onOpenPromoteDialog={(strategy, targetStage) =>
            setPromotionDialog({ strategy, targetStage })
          }
          onPinBaseline={(exp) => {
            setCompareBaselineId(exp.experimentId);
          }}
          onInspectTradeBlotter={() => setSubTab('TRADE_BLOTTER')}
          onApplyPreset={(preset) => {
            setLookbackDays(preset.lookbackDays);
            setStopLossBps(preset.stopLossBps);
            setTakeProfitBps(preset.takeProfitBps);
            setMaxLeverage(preset.maxLeverage);
            setKellyMultiplier(preset.kellyMultiplier);
            setFeeBps(preset.feeBps);
            setSlippageBps(preset.slippageBps);
            setWalkForwardSplitPct(preset.walkForwardSplitPct);
          }}
        />
      )}

      {/* SUBTAB: Simulated Trade Blotter */}
      {subTab === 'TRADE_BLOTTER' && (
        <SimulatedTradeBlotter
          experiment={experiment}
          onRunBacktest={() => void handleRunBacktest()}
        />
      )}

      {/* SUBTAB 2: Monte Carlo Distribution */}
      {subTab === 'MONTE_CARLO' && (
        <MonteCarloFanPanel
          experiment={experiment}
          onRunBacktest={() => void handleRunBacktest()}
        />
      )}

      {/* SUBTAB 3: Parameter Sensitivity Grid */}
      {subTab === 'SENSITIVITY_GRID' && (
        <SensitivityHeatmapPanel
          experiment={experiment}
          stopLossBps={stopLossBps}
          takeProfitBps={takeProfitBps}
          onApplyCell={(sl, tp) => {
            setStopLossBps(sl);
            setTakeProfitBps(tp);
            setSubTab('BACKTEST_EQUITY');
            void handleRunBacktest(sl, tp);
          }}
          onRunBacktest={() => void handleRunBacktest()}
        />
      )}

      {/* SUBTAB: Side-by-Side Experiment Comparison */}
      {subTab === 'COMPARE_RUNS' && (
        <BacktestComparePanel
          runs={capturedRuns}
          baselineId={compareBaselineId}
          candidateId={compareCandidateId}
          onSelectBaseline={setCompareBaselineId}
          onSelectCandidate={setCompareCandidateId}
          onRunBacktest={() => void handleRunBacktest()}
        />
      )}

      {/* SUBTAB 4: Experiment Ledger & Promotion Gate */}
      {subTab === 'EXPERIMENT_LEDGER' && (
        <div className="space-y-6">
          {experiment && (
            <div className="atlas-glass-panel rounded-xl overflow-hidden">
              <div className="flex items-center justify-between flex-wrap gap-2 px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Institutional Promotion Readiness Gate ({selectedStrategy.name})
                </h3>
                <span
                  className={`text-xs font-mono font-bold ${
                    experiment.promotionReadiness.eligible
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {experiment.promotionReadiness.eligible
                    ? 'ALL GATES PASSED'
                    : 'REQUIRES CALIBRATION'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                {experiment.promotionReadiness.checks.map((chk) => (
                  <div
                    key={chk.rule}
                    className="p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      {chk.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                      <span className="text-slate-500 dark:text-slate-400">Req {chk.required}</span>
                    </div>
                    <div className="text-slate-900 dark:text-slate-200 font-semibold">{chk.rule}</div>
                    <div className={chk.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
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
                <History className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Experiment Provenance Ledger ({experimentHistory.length} runs recorded)
                </h3>
              </div>
            </div>

            {experimentHistory.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 text-left">
                      <th className="py-2.5 pr-4 whitespace-nowrap">Experiment ID</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Strategy · Asset</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Dataset Provenance</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">IS Sharpe</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">OOS Sharpe</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Return</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Max DD</th>
                      <th className="py-2.5 text-right whitespace-nowrap">Gate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                    {experimentHistory.map((row) => (
                      <tr key={row.experimentId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 pr-4 text-blue-700 dark:text-blue-300 font-semibold">{row.experimentId}</td>
                        <td className="py-2.5 pr-4 text-slate-900 dark:text-slate-200">
                          {row.strategyName} · <span className="text-slate-500 dark:text-slate-400">{row.asset}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-[11px]">
                          <span
                            className={`font-semibold ${
                              row.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-blue-700 dark:text-blue-300'
                            }`}
                          >
                            {row.provenance?.dataSource === 'PERSISTED_HISTORICAL_OHLCV'
                              ? `HISTORICAL (${row.provenance.barCount}d · Causal)`
                              : 'SYNTHETIC PRNG'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-700 dark:text-slate-300">
                          {row.walkForward.inSampleSharpe.toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-900 dark:text-slate-100 font-semibold">
                          {row.walkForward.outOfSampleSharpe.toFixed(2)}
                        </td>
                        <td
                          className={`py-2.5 pr-4 text-right font-semibold ${
                            row.metrics.totalReturnPct >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {row.metrics.totalReturnPct >= 0 ? '+' : ''}
                          {row.metrics.totalReturnPct}%
                        </td>
                        <td className="py-2.5 pr-4 text-right text-rose-600 dark:text-rose-400">
                          -{row.metrics.maxDrawdownPct.toFixed(2)}%
                        </td>
                        <td
                          className={`py-2.5 text-right font-semibold ${
                            row.promotionReadiness.eligible
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-blue-700 dark:text-blue-300'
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
              <div className="py-6 border-t border-slate-300/70 dark:border-slate-700/60 text-center text-xs font-mono text-slate-500 dark:text-slate-400">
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
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Performance Attribution &amp; Model Validation Feedback (OMS → ATTR → ML)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Decomposes realized &amp; mark-to-market P&amp;L, commissions, and execution slippage across Strategy, ARATE Regime, and Instrument.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchAttribution()}
                disabled={loadingAttribution}
                className="px-3 py-1.5 text-xs font-mono rounded-lg atlas-glass-subnode text-slate-800 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAttribution ? 'animate-spin' : ''}`} />
                <span>Refresh Attribution</span>
              </button>
            </div>

            {attribution ? (
              <div className="space-y-4">
                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  <div className="p-3.5">
                    <span className="text-slate-500 dark:text-slate-400 block">Realized P&amp;L</span>
                    <span className={`text-sm font-bold ${attribution.totalRealizedPnlUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      ${attribution.totalRealizedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-slate-500 dark:text-slate-400 block">Unrealized P&amp;L</span>
                    <span className={`text-sm font-bold ${attribution.totalUnrealizedPnlUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      ${attribution.totalUnrealizedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-slate-500 dark:text-slate-400 block">Commissions</span>
                    <span className="text-sm font-bold text-blue-700 dark:text-blue-400">-${attribution.totalFeesUsd.toLocaleString()}</span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-slate-500 dark:text-slate-400 block">Slippage Cost</span>
                    <span className="text-sm font-bold text-blue-600 dark:text-blue-300">-${attribution.estimatedSlippageCostUsd.toLocaleString()}</span>
                  </div>
                  <div className="p-3.5">
                    <span className="text-slate-500 dark:text-slate-400 block">Net Attributed</span>
                    <span className={`text-sm font-bold ${attribution.netAttributedPnlUsd >= 0 ? 'text-blue-700 dark:text-blue-300' : 'text-rose-600 dark:text-rose-400'}`}>
                      ${attribution.netAttributedPnlUsd.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="border-y border-slate-300/70 dark:border-slate-700/60 py-2.5 text-xs font-mono text-blue-800 dark:text-blue-200">
                  Model Validation Feedback: {attribution.feedbackToModelValidation}
                </div>

                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50">
                  {[
                    { title: 'Attribution by Strategy', rows: attribution.byStrategy },
                    { title: 'Attribution by ARATE Regime', rows: attribution.byRegime },
                  ].map((tbl) => (
                    <div key={tbl.title} className="p-4 space-y-2">
                      <div className="text-xs font-bold font-mono text-slate-900 dark:text-slate-200">{tbl.title}</div>
                      {tbl.rows.length === 0 ? (
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 py-3">No fills or open lots attributed yet.</div>
                      ) : (
                        <table className="w-full text-xs font-mono tabular-nums">
                          <thead>
                            <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 text-left">
                              <th className="py-2.5 pr-2 whitespace-nowrap">Bucket</th>
                              <th className="py-2.5 pr-2 text-right whitespace-nowrap">Trades</th>
                              <th className="py-2.5 pr-2 text-right whitespace-nowrap">Net P&amp;L</th>
                              <th className="py-2.5 text-right whitespace-nowrap">Health</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                            {tbl.rows.map((r) => (
                              <tr key={r.key} className="hover:bg-blue-500/5 transition-colors">
                                <td className="py-2.5 pr-2 text-slate-900 dark:text-slate-200">{r.key}</td>
                                <td className="py-2.5 pr-2 text-right text-slate-600 dark:text-slate-400">{r.tradesCount}</td>
                                <td className={`py-2.5 pr-2 text-right font-semibold ${r.netPnlUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                  ${r.netPnlUsd.toLocaleString()}
                                </td>
                                <td className="py-2.5 text-right text-blue-700 dark:text-blue-300">{r.modelHealthFlag}</td>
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
              <div className="py-6 border-t border-slate-300/70 dark:border-slate-700/60 text-center text-xs font-mono text-slate-500 dark:text-slate-400">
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
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="atlas-promotion-dialog-title"
          onClick={() => setPromotionDialog(null)}
        >
          <div
            className="max-w-md w-full atlas-glass-panel-glow rounded-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-blue-500 dark:text-blue-400" />
              <h4
                id="atlas-promotion-dialog-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                Confirm Lifecycle Promotion to {promotionDialog.targetStage}
              </h4>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              Promoting <strong className="text-slate-900 dark:text-slate-100">{promotionDialog.strategy.name}</strong> into{' '}
              <strong className="text-blue-700 dark:text-blue-300">{promotionDialog.targetStage}</strong> enforces Risk Guardian exposure limits and hard stop caps.
            </p>

            <div className="border-y border-slate-300/70 dark:border-slate-700/60 py-3 text-xs font-mono space-y-1.5 tabular-nums">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Allocated Capital:</span>
                <span className="text-slate-900 dark:text-slate-100">
                  ${promotionDialog.strategy.capitalAllocated.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Stop Loss Hard Cap:</span>
                <span className="text-rose-600 dark:text-rose-400">
                  {stopLossBps} bps
                </span>
              </div>
              {experiment && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Latest Backtest Gate:</span>
                  <span
                    className={
                      experiment.promotionReadiness.eligible
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-blue-700 dark:text-blue-300 font-semibold'
                    }
                  >
                    {experiment.promotionReadiness.eligible ? 'PASSED' : 'OVERRIDE REVIEW'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                ref={promotionCancelRef}
                type="button"
                onClick={() => setPromotionDialog(null)}
                className="px-3 py-1.5 text-xs atlas-glass-subnode rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0 transition-colors"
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
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="atlas-new-hypothesis-title"
          onClick={() => setShowNewModal(false)}
        >
          <div
            className="max-w-md w-full atlas-glass-panel-glow rounded-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h4
              id="atlas-new-hypothesis-title"
              className="text-sm font-bold text-slate-900 dark:text-slate-100"
            >
              Register New Strategy Hypothesis
            </h4>

            <div className="space-y-3 text-xs font-mono">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Strategy Name</label>
                <input
                  ref={newNameInputRef}
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. BTC/ETH Cross-Exchange Basis"
                  className="w-full px-3 py-2 atlas-input rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Archetype</label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as Strategy['type'])}
                    className="w-full px-3 py-2 atlas-input rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    <option value="STAT_ARB">STAT_ARB</option>
                    <option value="MARKET_MAKING">MARKET_MAKING</option>
                    <option value="VOL_ARB">VOL_ARB</option>
                    <option value="MOMENTUM">MOMENTUM</option>
                    <option value="PREDICTION_ARB">PREDICTION_ARB</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Target Instrument</label>
                  <select
                    value={newAsset}
                    onChange={(e) => setNewAsset(e.target.value)}
                    className="w-full px-3 py-2 atlas-input rounded-lg text-slate-900 dark:text-slate-100"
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
                className="px-3 py-1.5 text-xs atlas-glass-subnode rounded-lg text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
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
