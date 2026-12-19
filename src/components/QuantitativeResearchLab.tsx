import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type { MarketAsset } from '../types/atlas';
import type {
  MaVariant,
  QrlExperimentLifecycleStatus,
  QrlExperimentRecord,
  QrlHedgingSuiteReport,
  QrlMaResearchReport,
  QrlMultiYearForecastReport,
  QrlNyBreakoutReport,
} from '../domain/qrlResearchEngine';
import type {
  DealingRangeAssessment,
  FrictionCalibrationResult,
  ProcessRuleAdherenceGrade,
  ThreeBinaryGatesResult,
} from '../domain/executionStructureFramework';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  FlaskConical,
  GitBranch,
  Layers,
  Play,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { AlgorithmsCrosswalkPanel } from './AlgorithmsCrosswalkPanel';
import { MathIntelligencePanel } from './mcc/MathAndStrategyIntelPanels';
import { useMccTelemetry } from '../hooks/useMccTelemetry';

type QrlSubsectionId =
  | 'OVERVIEW'
  | 'MARKET_DATA'
  | 'MA_LAB'
  | 'REGIME_INTEL'
  | 'HEDGING_BASKET'
  | 'STAT_VALIDATION'
  | 'MONTE_CARLO'
  | 'COST_WATERFALL'
  | 'RISK_RESEARCH'
  | 'STRATEGY_COMPARE'
  | 'EXPERIMENT_REGISTRY'
  | 'RESEARCH_REPORTS'
  | 'HISTORICAL_FORECAST'
  | 'ALGORITHMS_CROSSWALK';

const SUBSECTIONS: Array<{ id: QrlSubsectionId; label: string }> = [
  { id: 'OVERVIEW', label: '01. Research Overview' },
  { id: 'MARKET_DATA', label: '02. Market Data Lab' },
  { id: 'MA_LAB', label: '03. Moving Average Lab' },
  { id: 'REGIME_INTEL', label: '04. Market Regime' },
  { id: 'HEDGING_BASKET', label: '05. Hedging & Basket (A-F)' },
  { id: 'STAT_VALIDATION', label: '06. Statistical Validation' },
  { id: 'MONTE_CARLO', label: '07. Monte Carlo Lab' },
  { id: 'COST_WATERFALL', label: '08. Cost Waterfall' },
  { id: 'RISK_RESEARCH', label: '09. Risk & 3-Gate Audit' },
  { id: 'STRATEGY_COMPARE', label: '10. Strategy Comparison' },
  { id: 'EXPERIMENT_REGISTRY', label: '11. Experiment Registry' },
  { id: 'RESEARCH_REPORTS', label: '12. Research Reports' },
  { id: 'HISTORICAL_FORECAST', label: '13. 2006–Date Event Forecast' },
  { id: 'ALGORITHMS_CROSSWALK', label: '14. 18-Dir Algorithms & Kernel' },
];

interface QuantitativeResearchLabProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  subSectionTrigger?: { key?: string; ts: number } | null;
}

interface DatasetSummary {
  datasetId: string;
  symbol: string;
  source: string;
  fetchedAtIso: string;
  checksum: string;
  barCount: number;
  startDate: string;
  endDate: string;
  yearsCovered?: number;
  coversFrom2006?: boolean;
}

interface PreTradeAuditResponse {
  gates: ThreeBinaryGatesResult;
  dealingRange: DealingRangeAssessment;
  friction: FrictionCalibrationResult;
  processGrade: ProcessRuleAdherenceGrade;
}

export const QuantitativeResearchLab: React.FC<QuantitativeResearchLabProps> = ({
  selectedAsset,
  subSectionTrigger = null,
}) => {
  const { user, sessionVersion, openAuthModal } = useAuth();
  const [activeSection, setActiveSection] = useState<QrlSubsectionId>('OVERVIEW');

  useEffect(() => {
    const key = subSectionTrigger?.key;
    if (key && SUBSECTIONS.some((s) => s.id === key)) {
      setActiveSection(key as QrlSubsectionId);
    }
  }, [subSectionTrigger]);
  const [symbol, setSymbol] = useState<string>(selectedAsset.symbol || 'XAUUSD');
  const [expSearch, setExpSearch] = useState<string>('');
  const [expStatusFilter, setExpStatusFilter] = useState<'ALL' | QrlExperimentLifecycleStatus>('ALL');
  const [timeframe, setTimeframe] = useState<'5M' | '1D'>('5M');
  const mcc = useMccTelemetry({
    symbol,
    timeframe: timeframe === '1D' ? '1D' : '5M',
    pollIntervalMs: activeSection === 'OVERVIEW' ? 5000 : 0,
  });
  const [maVariant, setMaVariant] = useState<MaVariant>('SMA');
  const [fastPeriod, setFastPeriod] = useState<number>(44);
  const [slowPeriod, setSlowPeriod] = useState<number>(332);
  const [numRandomSims, setNumRandomSims] = useState<number>(10000);
  const [bracketOffsetPct, setBracketOffsetPct] = useState<number>(0.1);

  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [maReport, setMaReport] = useState<QrlMaResearchReport | null>(null);
  const [hedgingSuite, setHedgingSuite] = useState<QrlHedgingSuiteReport | null>(null);
  const [nyReport, setNyReport] = useState<QrlNyBreakoutReport | null>(null);
  const [historicalForecast, setHistoricalForecast] = useState<QrlMultiYearForecastReport | null>(
    null
  );
  const [experiments, setExperiments] = useState<QrlExperimentRecord[]>([]);
  const [loadingOverview, setLoadingOverview] = useState<boolean>(false);
  const [runningTask, setRunningTask] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'OK' | 'ERR'; message: string } | null>(null);

  // Interactive 3-Gate + DRT + Friction calculator state
  const [gateSide, setGateSide] = useState<'BUY' | 'SELL'>('BUY');
  const [gateEntry, setGateEntry] = useState<number>(2645);
  const [gateStop, setGateStop] = useState<number>(2635);
  const [gateTarget, setGateTarget] = useState<number>(2675);
  const [gateEntryType, setGateEntryType] = useState<'CONFIRMATION_LTF' | 'BLIND_ZONE_TOUCH_LIMIT'>(
    'CONFIRMATION_LTF'
  );
  const [gateLtfConfirmed, setGateLtfConfirmed] = useState<boolean>(true);
  const [gateWidenStop, setGateWidenStop] = useState<boolean>(false);
  const [gateHoldNights, setGateHoldNights] = useState<number>(0);
  const [gateWedRollover, setGateWedRollover] = useState<boolean>(false);
  const [preTradeAudit, setPreTradeAudit] = useState<PreTradeAuditResponse | null>(null);

  const loadOverview = useCallback(async () => {
    if (!user) {
      setLoadingOverview(false);
      return;
    }
    setLoadingOverview(true);
    try {
      const res = await authorizedFetch('/api/qrl/overview');
      const data = await safeParseJson<{
        success?: boolean;
        datasets?: DatasetSummary[];
        maReports?: QrlMaResearchReport[];
        hedgingSuites?: QrlHedgingSuiteReport[];
        nyBreakoutReports?: QrlNyBreakoutReport[];
        historicalForecasts?: QrlMultiYearForecastReport[];
        experiments?: QrlExperimentRecord[];
      }>(res);
      if (data?.success) {
        setDatasets(data.datasets ?? []);
        if (data.maReports && data.maReports.length > 0) setMaReport(data.maReports[0]);
        if (data.hedgingSuites && data.hedgingSuites.length > 0)
          setHedgingSuite(data.hedgingSuites[0]);
        if (data.nyBreakoutReports && data.nyBreakoutReports.length > 0)
          setNyReport(data.nyBreakoutReports[0]);
        if (data.historicalForecasts && data.historicalForecasts.length > 0)
          setHistoricalForecast(data.historicalForecasts[0]);
        setExperiments(data.experiments ?? []);
      }
    } catch {
      // Guest or offline fallback stays graceful
    } finally {
      setLoadingOverview(false);
    }
  }, [user]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, sessionVersion]);

  const runMaResearch = async () => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask('MA');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/qrl/ma-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          maVariant,
          fastPeriod,
          slowPeriod,
          numRandomSimulations: numRandomSims,
          lotSize: 0.25,
          days: 14,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        report?: QrlMaResearchReport;
        experiment?: QrlExperimentRecord;
      }>(res);
      if (!res.ok || !data?.success || !data.report) {
        setFeedback({ type: 'ERR', message: data?.reason || 'MA research execution failed.' });
        return;
      }
      setMaReport(data.report);
      if (data.experiment) {
        setExperiments((prev) => [data.experiment!, ...prev.slice(0, 59)]);
      }
      setFeedback({
        type: 'OK',
        message: `Completed ${symbol} ${maVariant}(${fastPeriod}/${slowPeriod}) with ${numRandomSims.toLocaleString()} random-direction runs (p=${data.report.randomizedBenchmark.empiricalPValueNetProfit}).`,
      });
    } finally {
      setRunningTask(null);
    }
  };

  const runHedgingSuite = async () => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask('HEDGE');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/qrl/hedging-sim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          baseLotSize: 0.1,
          maxPositionsPerBasket: 4,
          maxGrossExposureLots: 0.6,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        suite?: QrlHedgingSuiteReport;
      }>(res);
      if (!res.ok || !data?.success || !data.suite) {
        setFeedback({ type: 'ERR', message: data?.reason || 'Hedging simulation failed.' });
        return;
      }
      setHedgingSuite(data.suite);
      setFeedback({
        type: 'OK',
        message: `Models A-F stress suite completed. Bounded baseline: ${data.suite.recommendedResearchBaseline}.`,
      });
    } finally {
      setRunningTask(null);
    }
  };

  const runNyBreakout = async () => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask('NYB');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/qrl/ny-breakout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: 'XAUUSD',
          bracketOffsetPct,
          days: 14,
          lotSize: 0.25,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        report?: QrlNyBreakoutReport;
        experiment?: QrlExperimentRecord;
      }>(res);
      if (!res.ok || !data?.success || !data.report) {
        setFeedback({ type: 'ERR', message: data?.reason || 'NY 08:20 breakout run failed.' });
        return;
      }
      setNyReport(data.report);
      if (data.experiment) {
        setExperiments((prev) => [data.experiment!, ...prev.slice(0, 59)]);
      }
      setFeedback({
        type: 'OK',
        message: `XAUUSD 08:20 NY Breakout evaluated across ${data.report.sessionsAnalyzed} sessions.`,
      });
    } finally {
      setRunningTask(null);
    }
  };

  const runHistoricalEventForecast = async (syncRemote = false) => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask('HIST2006');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/qrl/historical-forecast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          fromDate: '2006-01-01',
          syncRemote,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        report?: QrlMultiYearForecastReport;
        experiment?: QrlExperimentRecord;
        datasets?: DatasetSummary[];
      }>(res);
      if (!res.ok || !data?.success || !data.report) {
        setFeedback({
          type: 'ERR',
          message: data?.reason || '2006–present historical event forecast failed.',
        });
        return;
      }
      setHistoricalForecast(data.report);
      if (data.datasets) setDatasets(data.datasets);
      if (data.experiment) {
        setExperiments((prev) => [data.experiment!, ...prev.slice(0, 59)]);
      }
      setActiveSection('HISTORICAL_FORECAST');
      const m21 = data.report.horizonForecasts[1];
      setFeedback({
        type: 'OK',
        message: `Studied ${data.report.totalClosedBarsStudied.toLocaleString()} daily bars (${data.report.spanStartDate} → ${data.report.spanEndDate}) · 21D Upward Prob=${m21?.upwardProbabilityPct ?? 0}% · OOS Brier=${data.report.walkForwardValidation.brierScoreDirection21d ?? 'N/A'}.`,
      });
    } finally {
      setRunningTask(null);
    }
  };

  const syncDatasetsFrom2006 = async () => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask('SYNC2006');
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/strategy/datasets/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromDate: '2006-01-01' }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        syncedSymbols?: string[];
        datasets?: DatasetSummary[];
      }>(res);
      if (!res.ok || !data?.success) {
        setFeedback({
          type: 'ERR',
          message: data?.reason || 'Multi-year 2006–present dataset sync failed.',
        });
        return;
      }
      if (data.datasets) setDatasets(data.datasets);
      setFeedback({
        type: 'OK',
        message:
          data.syncedSymbols && data.syncedSymbols.length > 0
            ? `Synced 2006–present daily datasets for ${data.syncedSymbols.join(', ')}.`
            : 'Sync completed (existing persisted historical datasets retained).',
      });
    } finally {
      setRunningTask(null);
    }
  };

  const evaluatePreTradeGates = async () => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask('PRETRADE');
    try {
      const res = await authorizedFetch('/api/qrl/pretrade-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          side: gateSide,
          entryPrice: gateEntry,
          stopLossPrice: gateStop,
          takeProfitPrice: gateTarget,
          quantityUnits: 25,
          spreadPrice: 0.3,
          commissionRoundTripUsd: 1.75,
          expectedHoldNights: gateHoldNights,
          dailySwapUsdPerNight: 4.5,
          includesWednesdayRollover: gateWedRollover,
          entryType: gateEntryType,
          hasLtfShiftOrBodyConfirmation: gateLtfConfirmed,
          widenStopAttempted: gateWidenStop,
          swingLow: Math.min(gateEntry, gateStop) - 18,
          swingHigh: Math.max(gateEntry, gateTarget) + 12,
        }),
      });
      const data = await safeParseJson<PreTradeAuditResponse & { success?: boolean }>(res);
      if (res.ok && data?.success) {
        setPreTradeAudit({
          gates: data.gates,
          dealingRange: data.dealingRange,
          friction: data.friction,
          processGrade: data.processGrade,
        });
      }
    } finally {
      setRunningTask(null);
    }
  };

  const handleTransitionExperiment = async (
    experimentId: string,
    toStatus: QrlExperimentLifecycleStatus
  ) => {
    if (!user) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningTask(experimentId);
    setFeedback(null);
    try {
      const res = await authorizedFetch('/api/qrl/registry/transition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experimentId,
          toStatus,
          reason: `Operator governance review -> ${toStatus}`,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        reason?: string;
        experiment?: QrlExperimentRecord;
      }>(res);
      if (!res.ok || !data?.success || !data.experiment) {
        setFeedback({ type: 'ERR', message: data?.reason || 'Registry transition rejected.' });
        return;
      }
      setExperiments((prev) =>
        prev.map((e) => (e.experimentId === experimentId ? data.experiment! : e))
      );
      setFeedback({ type: 'OK', message: `${experimentId} transitioned to ${toStatus}.` });
    } finally {
      setRunningTask(null);
    }
  };

  const handleDownloadJsonReport = () => {
    const payload = {
      generatedAtUtc: new Date().toISOString(),
      liveTradingEnabled: false,
      maReport,
      hedgingSuite,
      nyReport,
      historicalForecast,
      experiments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `atlas-qrl-report-${symbol.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeHeadline = useMemo(() => {
    if (!maReport) return 'No QRL experiment run yet — launch MA44/MA332 or NY 08:20 validation.';
    return `${maReport.symbol} ${maReport.maVariant}(${maReport.fastPeriod}/${maReport.slowPeriod}) · Net $${maReport.metrics.netProfitUsd.toLocaleString()} · p=${maReport.randomizedBenchmark.empiricalPValueNetProfit}`;
  }, [maReport]);

  return (
    <div className="space-y-6">
      {/* Header Surface */}
      <div className="atlas-glass-panel-glow rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Quantitative Research Laboratory</span>
            <span aria-hidden="true">·</span>
            <span>Read-Only Simulation Isolation</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-emerald-400">Live Trading Disabled</span>
          </div>
          <h2 className="text-xl font-bold text-slate-100">
            ATLAS Quantitative Research Laboratory
          </h2>
          <p className="text-xs text-slate-400 font-mono tabular-nums">{activeHeadline}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Target research symbol"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="atlas-input px-3 py-2 text-xs font-mono rounded-lg text-slate-100"
          >
            <option value="XAUUSD">XAUUSD (Gold Spot)</option>
            <option value="EUR/USD">EUR/USD</option>
            <option value="BTC/USD">BTC/USD</option>
            <option value={selectedAsset.symbol}>{selectedAsset.symbol} (Selected)</option>
          </select>

          <button
            type="button"
            disabled={runningTask !== null}
            onClick={() => void runMaResearch()}
            className="atlas-btn-primary px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{runningTask === 'MA' ? 'Running 10k Sims...' : 'Run MA44/332 Research'}</span>
          </button>

          <button
            type="button"
            disabled={runningTask !== null}
            onClick={() => void runHedgingSuite()}
            className="atlas-glass-subnode px-4 py-2 text-xs font-semibold text-slate-100 hover:border-blue-500/45 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{runningTask === 'HEDGE' ? 'Simulating A-F...' : 'Run Hedging Models A-F'}</span>
          </button>

          <button
            type="button"
            disabled={runningTask !== null}
            onClick={() => void runNyBreakout()}
            className="atlas-glass-subnode px-4 py-2 text-xs font-semibold text-slate-100 hover:border-blue-500/45 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{runningTask === 'NYB' ? 'Running 08:20 NY...' : 'Run 08:20 NY Breakout'}</span>
          </button>

          <button
            type="button"
            disabled={runningTask !== null}
            onClick={() => void runHistoricalEventForecast(false)}
            className="px-4 py-2 text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/35 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>
              {runningTask === 'HIST2006'
                ? 'Studying 2006–Date...'
                : 'Run 2006–Date Event Forecast'}
            </span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-mono backdrop-blur-md ${
            feedback.type === 'OK'
              ? 'bg-emerald-950/35 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-950/35 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* 13-Subsection Navigation Strip */}
      <div className="atlas-segmented-group rounded-xl p-1.5 flex flex-wrap gap-1">
        {SUBSECTIONS.map((sub) => {
          const active = activeSection === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setActiveSection(sub.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-100 border border-transparent'
              }`}
            >
              {sub.label}
            </button>
          );
        })}
      </div>

      {/* 01. RESEARCH OVERVIEW */}
      {activeSection === 'OVERVIEW' && (
        <div className="space-y-6">
          <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
            <div className="p-4 space-y-1">
              <span className="text-xs text-slate-400">MA44/MA332 Net Profit</span>
              <div
                className={`text-xl font-bold font-mono ${
                  (maReport?.metrics.netProfitUsd ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {maReport ? `$${maReport.metrics.netProfitUsd.toLocaleString()}` : 'Not Run'}
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {maReport
                  ? `UGX ${maReport.metrics.netProfitUgx.toLocaleString()} · PF ${maReport.metrics.profitFactor}`
                  : 'Click Run MA44/332 Research'}
              </div>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-xs text-slate-400">10,000-Run Random Null p-Value</span>
              <div className="text-xl font-bold font-mono text-blue-300">
                {maReport ? maReport.randomizedBenchmark.empiricalPValueNetProfit.toFixed(4) : '—'}
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {maReport
                  ? maReport.randomizedBenchmark.beatsRandomAtAlpha05
                    ? 'Beats Random Null (p < 0.05)'
                    : 'Not Significant vs Random'
                  : 'QRL-003 Hypothesis Gate'}
              </div>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-xs text-slate-400">6-Stage Cost Drag</span>
              <div className="text-xl font-bold font-mono text-blue-300">
                {maReport ? `$${maReport.costWaterfall.totalCostDragUsd.toLocaleString()}` : '—'}
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {maReport
                  ? maReport.costWaterfall.profitabilityFlippedNegative
                    ? 'ALERT: Costs flipped PnL negative'
                    : `${maReport.costWaterfall.costDragPctOfGross}% of gross profit`
                  : 'Spread + Comm + Slippage + Swap'}
              </div>
            </div>

            <div className="p-4 space-y-1">
              <span className="text-xs text-slate-400">08:20 NY Breakout Net</span>
              <div
                className={`text-xl font-bold font-mono ${
                  (nyReport?.overallMetrics.netProfitUsd ?? 0) >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
              >
                {nyReport ? `$${nyReport.overallMetrics.netProfitUsd.toLocaleString()}` : 'Not Run'}
              </div>
              <div className="text-xs text-slate-500 font-mono">
                {nyReport
                  ? `${nyReport.sessionsAnalyzed} NY sessions · WR ${nyReport.overallMetrics.winRatePct}%`
                  : 'Click Run 08:20 NY Breakout'}
              </div>
            </div>
          </div>

          <div className="atlas-glass-panel rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50">
            <div className="p-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">
                Research Isolation &amp; Governance Architecture
              </h3>
              <button
                type="button"
                onClick={() => void loadOverview()}
                disabled={loadingOverview}
                className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs text-slate-300">
              <div className="p-4 space-y-1">
                <div className="font-semibold text-slate-100">Causal Closed-Candle Integrity</div>
                <p className="text-slate-400">
                  Every indicator and trigger validates barStartEpochMs + timeframeDurationMs &lt;=
                  evalClock. Zero future high/low leakage.
                </p>
              </div>
              <div className="p-4 space-y-1">
                <div className="font-semibold text-slate-100">Strict Bounded Hedging</div>
                <p className="text-slate-400">
                  Models A–F enforce hard position counts, gross lot caps, and basket stop-losses.
                  Unbounded martingale sizing is structurally prohibited.
                </p>
              </div>
              <div className="p-4 space-y-1">
                <div className="font-semibold text-slate-100">Non-Auto-Promotion Registry</div>
                <p className="text-slate-400">
                  Experiments transition manually through the 9-state research lifecycle and cannot
                  dispatch orders to live broker connections.
                </p>
              </div>
            </div>
          </div>

          <MathIntelligencePanel
            projection={mcc.projection}
            onDispatchCommand={mcc.dispatchCommand}
          />
        </div>
      )}

      {/* 02. MARKET DATA LAB */}
      {activeSection === 'MARKET_DATA' && (
        <div className="space-y-5">
          {maReport ? (
            <div className="atlas-glass-panel rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50">
              <div className="p-5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                    <Database className="w-4 h-4 text-blue-400" />
                    <span>Active Dataset Quality &amp; Contract Specification</span>
                  </h3>
                  <div className="text-xs text-slate-400 font-mono mt-1">
                    {maReport.dataQuality.datasetId} · {maReport.dataQuality.dataOrigin} ·{' '}
                    {maReport.dataQuality.integrityStatus}
                  </div>
                </div>
                <div className="text-xs font-mono tabular-nums text-emerald-400">
                  Integrity Score: {maReport.dataQuality.integrityScorePct}%
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                <div className="p-4">
                  <div className="text-slate-500">Bars Verified</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">
                    {maReport.dataQuality.causalClosedBarsCount} / {maReport.dataQuality.totalBars}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-slate-500">Missing Gaps</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">
                    {maReport.dataQuality.missingGapCount}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-slate-500">Duplicates</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">
                    {maReport.dataQuality.duplicateTimestampCount}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-slate-500">Outliers (&gt;4.5σ)</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">
                    {maReport.dataQuality.outlierBarCount}
                  </div>
                </div>
                <div className="p-4 col-span-2 md:col-span-1">
                  <div className="text-slate-500">Contract Size</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">
                    {maReport.dataQuality.contractSpec.contractSizeUnits} units/lot
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-400 space-y-1 font-mono">
                {maReport.dataQuality.findings.map((f, idx) => (
                  <div key={idx}>• {f}</div>
                ))}
                <div className="text-slate-500 pt-1">
                  Dataset SHA-256: {maReport.dataQuality.datasetSha256}
                </div>
              </div>
            </div>
          ) : (
            <div className="atlas-glass-panel rounded-xl p-6 text-xs text-slate-400">
              Run MA44/332 Research to inspect causal data quality telemetry and contract specs.
            </div>
          )}

          <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100">
                Persisted Historical Datasets ({datasets.length})
              </h3>
              <button
                type="button"
                disabled={runningTask !== null}
                onClick={() => void syncDatasetsFrom2006()}
                className="atlas-glass-subnode px-3 py-1.5 text-xs font-semibold text-blue-300 hover:border-blue-500/45 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${runningTask === 'SYNC2006' ? 'animate-spin' : ''}`}
                />
                <span>
                  {runningTask === 'SYNC2006'
                    ? 'Syncing 2006–Date...'
                    : 'Sync 2006–Date Datasets'}
                </span>
              </button>
            </div>
            {datasets.length === 0 ? (
              <p className="text-xs text-slate-400">
                No daily historical datasets cached yet. Click Sync 2006–Date Datasets or run 2006–Date
                Event Forecast to calibrate.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                    <tr>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Symbol</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Source</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Bars</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Date Range</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Years</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">2006+ Span</th>
                      <th className="py-2.5 whitespace-nowrap">Checksum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {datasets.map((ds) => (
                      <tr key={ds.datasetId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 pr-4 text-slate-100 font-semibold">{ds.symbol}</td>
                        <td className="py-2.5 pr-4 text-slate-400">{ds.source}</td>
                        <td className="py-2.5 pr-4 text-right text-slate-200">{ds.barCount}</td>
                        <td className="py-2.5 pr-4 text-slate-400">
                          {ds.startDate} → {ds.endDate}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-200">
                          {ds.yearsCovered ?? '—'}
                        </td>
                        <td
                          className={`py-2.5 pr-4 ${
                            ds.coversFrom2006 ? 'text-emerald-400' : 'text-blue-300'
                          }`}
                        >
                          {ds.coversFrom2006 ? 'VERIFIED 2006+' : 'PARTIAL'}
                        </td>
                        <td className="py-2.5 text-slate-500">{ds.checksum.slice(0, 14)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 03. MOVING AVERAGE LAB */}
      {activeSection === 'MA_LAB' && (
        <div className="space-y-5">
          <div className="atlas-glass-panel rounded-xl p-5 grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3 text-xs font-mono">
            <div>
              <label className="text-slate-400 block mb-1">Timeframe</label>
              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as '5M' | '1D')}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100"
              >
                <option value="5M">5M Intraday</option>
                <option value="1D">1D Daily</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">MA Type</label>
              <select
                value={maVariant}
                onChange={(e) => setMaVariant(e.target.value as MaVariant)}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100"
              >
                <option value="SMA">SMA</option>
                <option value="EMA">EMA</option>
                <option value="WMA">WMA</option>
                <option value="HMA">HMA</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Fast Period</label>
              <input
                type="number"
                value={fastPeriod}
                onChange={(e) => setFastPeriod(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Slow Period</label>
              <input
                type="number"
                value={slowPeriod}
                onChange={(e) => setSlowPeriod(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Random Null Runs</label>
              <input
                type="number"
                value={numRandomSims}
                onChange={(e) => setNumRandomSims(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void runMaResearch()}
                disabled={runningTask !== null}
                className="atlas-btn-primary w-full py-2 px-3 font-semibold rounded-lg"
              >
                Execute Sweep
              </button>
            </div>
          </div>

          {maReport && (
            <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-100">
                Systematic Parameter Sensitivity Around {maReport.fastPeriod}/{maReport.slowPeriod}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                    <tr>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Pair</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Trades</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Win Rate</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Net Profit</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Profit Factor</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Sharpe</th>
                      <th className="py-2.5 text-right whitespace-nowrap">Max DD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {maReport.parameterSweep.map((row) => (
                      <tr key={`${row.fastPeriod}-${row.slowPeriod}`} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 pr-4 font-semibold text-slate-100">
                          {row.variant}({row.fastPeriod}/{row.slowPeriod})
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-300">{row.trades}</td>
                        <td className="py-2.5 pr-4 text-right text-slate-300">{row.winRatePct}%</td>
                        <td
                          className={`py-2.5 pr-4 text-right font-semibold ${
                            row.netProfitUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          ${row.netProfitUsd.toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-slate-200">{row.profitFactor}</td>
                        <td className="py-2.5 pr-4 text-right text-blue-300">{row.sharpeRatio}</td>
                        <td className="py-2.5 text-right text-blue-300">{row.maxDrawdownPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 04. MARKET REGIME INTELLIGENCE (QRL-001) */}
      {activeSection === 'REGIME_INTEL' && (
        <div className="atlas-glass-panel rounded-xl p-5 space-y-5">
          {maReport ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-blue-400" />
                    <span>QRL-001 Market Regime Classification</span>
                  </h3>
                  <div className="text-xs text-slate-400 font-mono mt-1">
                    {maReport.latestRegime.symbol} · Evaluated {maReport.latestRegime.timestampUtc}
                  </div>
                </div>
                <div className="text-xs font-mono text-blue-300 tabular-nums">
                  Confidence: {maReport.latestRegime.confidencePct}%
                </div>
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                <div className="p-4 space-y-1">
                  <div className="text-xs text-slate-500">Directional Bias (Separated)</div>
                  <div className="text-lg font-bold font-mono text-slate-100">
                    {maReport.latestRegime.directionalBias}
                  </div>
                </div>
                <div className="p-4 space-y-1">
                  <div className="text-xs text-slate-500">Confirmed Entry Signal (Separated)</div>
                  <div className="text-lg font-bold font-mono text-blue-300">
                    {maReport.latestRegime.confirmedEntrySignal}
                  </div>
                </div>
                <div className="p-4 space-y-1">
                  <div className="text-xs text-slate-500">8-State Market Regime</div>
                  <div className="text-lg font-bold font-mono text-blue-300">
                    {maReport.latestRegime.regimeClassification}
                  </div>
                </div>
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                <div className="p-4 space-y-2">
                  <div className="text-slate-200 font-bold">Evidence & Supporting Measurements</div>
                  {maReport.latestRegime.evidence.map((item, i) => (
                    <div key={i} className="text-slate-400">• {item}</div>
                  ))}
                  {maReport.latestRegime.supportingMeasurements.map((item, i) => (
                    <div key={i} className="text-emerald-400">+ {item}</div>
                  ))}
                </div>
                <div className="p-4 space-y-2">
                  <div className="text-slate-200 font-bold">Conflicts & Invalidating Conditions</div>
                  {maReport.latestRegime.conflictingMeasurements.map((item, i) => (
                    <div key={i} className="text-blue-300">! {item}</div>
                  ))}
                  {maReport.latestRegime.invalidatingConditions.map((item, i) => (
                    <div key={i} className="text-rose-400">× {item}</div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-400">
              Run MA44/332 Research to generate QRL-001 regime decomposition.
            </p>
          )}
        </div>
      )}

      {/* 05. HEDGING & BASKET RESEARCH (MODELS A-F) */}
      {activeSection === 'HEDGING_BASKET' && (
        <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                QRL-002 Adaptive Hedging & Basket Risk Research (Models A–F)
              </h3>
              <div className="text-xs text-slate-400 font-mono mt-1">
                {hedgingSuite
                  ? `${hedgingSuite.suiteId} · Max Positions ${hedgingSuite.guardrails.maxPositionsPerBasket} · Max Gross ${hedgingSuite.guardrails.maxGrossExposureLots} lots · Unbounded Martingale Strictly Forbidden`
                  : 'Bounded basket stress evaluation'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void runHedgingSuite()}
              disabled={runningTask !== null}
              className="atlas-btn-primary px-3 py-1.5 text-xs font-semibold rounded-lg"
            >
              Simulate Models A–F
            </button>
          </div>

          {hedgingSuite ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                  <tr>
                    <th className="py-2.5 pr-4 whitespace-nowrap">Model</th>
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">Max Pos</th>
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">Gross / Net Lots</th>
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">Net PnL</th>
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">Max DD</th>
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">MAE / MFE</th>
                    <th className="py-2.5 pr-4 text-right whitespace-nowrap">Margin Peak</th>
                    <th className="py-2.5 whitespace-nowrap">Stress Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {hedgingSuite.models.map((m) => (
                    <tr key={m.modelId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 pr-4 text-slate-100 font-semibold">{m.modelLabel}</td>
                      <td className="py-2.5 pr-4 text-right text-slate-300">{m.maxPositionsUsed}</td>
                      <td className="py-2.5 pr-4 text-right text-slate-300">
                        {m.maxGrossExposureLots} / {m.maxNetExposureLots}
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-semibold ${
                          m.netProfitUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        ${m.netProfitUsd.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-blue-300">{m.maxDrawdownPct}%</td>
                      <td className="py-2.5 pr-4 text-right text-slate-400">
                        -${m.maeUsd.toFixed(0)} / +${m.mfeUsd.toFixed(0)}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-300">
                        {m.marginUtilizationPeakPct}%
                      </td>
                      <td
                        className={`py-2.5 font-semibold ${
                          m.marginExhaustionStressPassed ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {m.marginExhaustionStressPassed ? 'PASS' : 'ELEVATED'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Click Simulate Models A–F to run basket tests.</p>
          )}
        </div>
      )}

      {/* 06. STATISTICAL VALIDATION (10,000 RANDOMIZED BENCHMARK) */}
      {activeSection === 'STAT_VALIDATION' && (
        <div className="space-y-5">
          {maReport ? (
            <>
              <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-400" />
                  <span>
                    QRL-003 Randomized Directional Benchmark (N ={' '}
                    {maReport.randomizedBenchmark.numSimulations.toLocaleString()})
                  </span>
                </h3>
                <p className="text-xs font-mono text-slate-300">
                  {maReport.randomizedBenchmark.conclusion}
                </p>

                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  <div className="p-3">
                    <div className="text-slate-500">Observed Net</div>
                    <div className="text-sm font-bold text-slate-100">
                      ${maReport.randomizedBenchmark.observedNetProfitUsd.toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Random Mean</div>
                    <div className="text-sm font-bold text-slate-300">
                      ${maReport.randomizedBenchmark.randomMeanNetProfitUsd.toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Random p05 / p95</div>
                    <div className="text-sm font-bold text-slate-300">
                      ${maReport.randomizedBenchmark.randomPercentilesNetProfitUsd.p05} / $
                      {maReport.randomizedBenchmark.randomPercentilesNetProfitUsd.p95}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Empirical p (Net)</div>
                    <div className="text-sm font-bold text-blue-300">
                      {maReport.randomizedBenchmark.empiricalPValueNetProfit.toFixed(4)}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Empirical p (Sharpe)</div>
                    <div className="text-sm font-bold text-blue-300">
                      {maReport.randomizedBenchmark.empiricalPValueSharpe.toFixed(4)}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Z-Score vs Null</div>
                    <div className="text-sm font-bold text-slate-100">
                      {maReport.randomizedBenchmark.zScoreVsRandomNull}σ
                    </div>
                  </div>
                </div>
              </div>

              <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-100">Full 20-Metric Performance Profile</h3>
                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-5 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  {[
                    ['Total Trades', maReport.metrics.totalTrades],
                    ['Win Rate', `${maReport.metrics.winRatePct}%`],
                    ['Profit Factor', maReport.metrics.profitFactor],
                    ['Expectancy ($)', `$${maReport.metrics.expectancyUsd}`],
                    ['Expectancy (R)', `${maReport.metrics.expectancyR}R`],
                    ['Sharpe Ratio', maReport.metrics.sharpeRatio],
                    ['Sortino Ratio', maReport.metrics.sortinoRatio],
                    ['Calmar Ratio', maReport.metrics.calmarRatio],
                    ['Recovery Factor', maReport.metrics.recoveryFactor],
                    ['Max Drawdown', `$${maReport.metrics.maxDrawdownUsd} (${maReport.metrics.maxDrawdownPct}%)`],
                    ['Avg Win / Loss', `$${maReport.metrics.averageWinUsd} / -$${maReport.metrics.averageLossUsd}`],
                    ['Consec Wins / Losses', `${maReport.metrics.maxConsecutiveWins} / ${maReport.metrics.maxConsecutiveLosses}`],
                    ['Avg Hold (Bars)', maReport.metrics.averageHoldBars],
                    ['Exposure Time', `${maReport.metrics.exposureTimePct}%`],
                    ['Risk of Ruin', `${maReport.metrics.riskOfRuinPct}%`],
                  ].map(([k, v]) => (
                    <div key={String(k)} className="p-3">
                      <div className="text-slate-500">{k}</div>
                      <div className="text-sm font-bold text-slate-100">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="atlas-glass-panel rounded-xl p-6 text-xs text-slate-400">
              Run MA44/332 Research to view the 10,000-run randomized benchmark and empirical p-values.
            </div>
          )}
        </div>
      )}

      {/* 07. MONTE CARLO LAB */}
      {activeSection === 'MONTE_CARLO' && (
        <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-100">
            Bootstrap Monte Carlo Resampling Laboratory
          </h3>
          {maReport ? (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
              <div className="p-3">
                <div className="text-slate-500">Iterations</div>
                <div className="text-sm font-bold text-slate-100">
                  {maReport.monteCarlo.iterations.toLocaleString()}
                </div>
              </div>
              <div className="p-3">
                <div className="text-slate-500">5th Pct Net</div>
                <div className="text-sm font-bold text-rose-400">
                  ${maReport.monteCarlo.p05NetProfitUsd.toLocaleString()}
                </div>
              </div>
              <div className="p-3">
                <div className="text-slate-500">50th Pct Net</div>
                <div className="text-sm font-bold text-slate-100">
                  ${maReport.monteCarlo.p50NetProfitUsd.toLocaleString()}
                </div>
              </div>
              <div className="p-3">
                <div className="text-slate-500">95th Pct Net</div>
                <div className="text-sm font-bold text-emerald-400">
                  ${maReport.monteCarlo.p95NetProfitUsd.toLocaleString()}
                </div>
              </div>
              <div className="p-3">
                <div className="text-slate-500">95th Pct Max DD</div>
                <div className="text-sm font-bold text-blue-300">
                  {maReport.monteCarlo.p95MaxDrawdownPct}%
                </div>
              </div>
              <div className="p-3">
                <div className="text-slate-500">Prob. of Profit</div>
                <div className="text-sm font-bold text-blue-300">
                  {maReport.monteCarlo.probabilityOfProfitPct}%
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Run MA44/332 Research to populate Monte Carlo paths.</p>
          )}
        </div>
      )}

      {/* 08. 6-STAGE EXECUTION COST WATERFALL */}
      {activeSection === 'COST_WATERFALL' && (
        <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <Scale className="w-4 h-4 text-blue-400" />
            <span>6-Stage Sequential Execution Cost Attribution Waterfall</span>
          </h3>
          {maReport ? (
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                    <tr>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Stage</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Description</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Stage Cost Deducted</th>
                      <th className="py-2.5 text-right whitespace-nowrap">Cumulative PnL (USD)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {[
                      ['Stage 1', 'Gross Strategy PnL (Before Costs)', '$0.00', maReport.costWaterfall.stage1GrossPnlUsd],
                      ['Stage 2', 'After Broker Commissions', `-$${maReport.costWaterfall.totalCommissionsUsd}`, maReport.costWaterfall.stage2AfterCommissionsUsd],
                      ['Stage 3', 'After Bid/Ask Spreads', `-$${maReport.costWaterfall.totalSpreadCostUsd}`, maReport.costWaterfall.stage3AfterSpreadsUsd],
                      ['Stage 4', 'After Execution Slippage', `-$${maReport.costWaterfall.totalSlippageCostUsd}`, maReport.costWaterfall.stage4AfterSlippageUsd],
                      ['Stage 5', 'After Overnight Swap (Incl. Wed 3x)', `-$${maReport.costWaterfall.totalSwapCarryUsd}`, maReport.costWaterfall.stage5AfterSwapCarryUsd],
                      ['Stage 6', 'Net Realizable After All Costs', `-$${maReport.costWaterfall.totalCostDragUsd}`, maReport.costWaterfall.stage6NetAllCostsUsd],
                    ].map(([st, desc, cost, cum]) => (
                      <tr key={String(st)} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 pr-4 font-semibold text-slate-200">{st}</td>
                        <td className="py-2.5 pr-4 text-slate-400">{desc}</td>
                        <td className="py-2.5 pr-4 text-right text-blue-300">{cost}</td>
                        <td
                          className={`py-2.5 text-right font-bold ${
                            Number(cum) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          ${Number(cum).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400 space-y-1">
                <div>
                  UGX Equivalent Net: UGX {maReport.costWaterfall.stage6NetAllCostsUgx.toLocaleString()} ·
                  Total Friction Drag: UGX {maReport.costWaterfall.totalCostDragUgx.toLocaleString()}
                </div>
                <div>Assumptions: {maReport.costWaterfall.explicitCostAssumptions.spreadAssumption} · {maReport.costWaterfall.explicitCostAssumptions.commissionAssumption} · {maReport.costWaterfall.explicitCostAssumptions.swapAssumption}</div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Run MA44/332 Research to inspect the 6-stage cost waterfall.</p>
          )}
        </div>
      )}

      {/* 09. RISK RESEARCH & 3-GATE + DRT + FRICTION INSPECTOR */}
      {activeSection === 'RISK_RESEARCH' && (
        <div className="atlas-glass-panel rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-blue-400" />
                <span>3 Binary Pre-Trade Gates · DRT Quadrants · Friction Calibration (c_R)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Blind limit touch orders are strictly blocked. Process adherence is graded independent of outcome PnL.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void evaluatePreTradeGates()}
              disabled={runningTask === 'PRETRADE'}
              className="atlas-btn-primary px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              {runningTask === 'PRETRADE' ? 'Auditing...' : 'Evaluate 3-Gate Audit'}
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <label className="text-slate-400 block mb-1">Side</label>
              <select
                value={gateSide}
                onChange={(e) => setGateSide(e.target.value as 'BUY' | 'SELL')}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100"
              >
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Entry Price</label>
              <input
                type="number"
                value={gateEntry}
                onChange={(e) => setGateEntry(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Invalidation Stop</label>
              <input
                type="number"
                value={gateStop}
                onChange={(e) => setGateStop(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Opposing Liq Target</label>
              <input
                type="number"
                value={gateTarget}
                onChange={(e) => setGateTarget(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Trigger Mode (Gate 2)</label>
              <select
                value={gateEntryType}
                onChange={(e) =>
                  setGateEntryType(e.target.value as 'CONFIRMATION_LTF' | 'BLIND_ZONE_TOUCH_LIMIT')
                }
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100"
              >
                <option value="CONFIRMATION_LTF">LTF Confirmation Shift</option>
                <option value="BLIND_ZONE_TOUCH_LIMIT">Blind Zone Touch Limit</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Hold Nights (5PM NY)</label>
              <input
                type="number"
                min={0}
                value={gateHoldNights}
                onChange={(e) => setGateHoldNights(Number(e.target.value))}
                className="atlas-input w-full px-2.5 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>
            <label className="flex items-center gap-2 pt-5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={gateLtfConfirmed}
                onChange={(e) => setGateLtfConfirmed(e.target.checked)}
                className="accent-blue-500"
              />
              <span>LTF Body Confirm</span>
            </label>
            <label className="flex items-center gap-2 pt-5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={gateWidenStop || gateWedRollover}
                onChange={(e) => {
                  setGateWedRollover(e.target.checked);
                  setGateWidenStop(false);
                }}
                className="accent-blue-500"
              />
              <span>Wed 3x Swap Rollover</span>
            </label>
          </div>

          {preTradeAudit && (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
              <div className="p-4 space-y-2">
                <div className="font-bold text-slate-100">
                  Decision: {preTradeAudit.gates.executionDecision}
                </div>
                <div className={preTradeAudit.gates.gate1DirectionPassed ? 'text-emerald-400' : 'text-rose-400'}>
                  1. Direction: {preTradeAudit.gates.gate1DirectionPassed ? 'PASS' : 'FAIL'}
                </div>
                <div className={preTradeAudit.gates.gate2ConfirmationPassed ? 'text-emerald-400' : 'text-rose-400'}>
                  2. Confirmation: {preTradeAudit.gates.gate2ConfirmationPassed ? 'PASS' : 'BLOCKED'}
                </div>
                <div className={preTradeAudit.gates.gate3InvalidationPassed ? 'text-emerald-400' : 'text-rose-400'}>
                  3. Invalidation: {preTradeAudit.gates.gate3InvalidationPassed ? 'PASS' : 'FAIL'}
                </div>
              </div>

              <div className="p-4 space-y-1.5">
                <div className="font-bold text-slate-100">Friction & DRT Calibration</div>
                <div className="text-slate-300">
                  c_R Share: {preTradeAudit.friction.riskUnitFrictionShareCr} (Limit &lt;= 0.10)
                </div>
                <div className="text-slate-300">
                  Break-Even Win Rate p_BE: {(preTradeAudit.friction.breakEvenWinRatePbe * 100).toFixed(1)}%
                </div>
                <div className="text-slate-300">
                  Net Expectancy: {preTradeAudit.friction.netExpectancyR}R
                </div>
                <div className="text-blue-300">
                  DRT Quadrant: {preTradeAudit.dealingRange.quadrant} ({preTradeAudit.dealingRange.rangePositionPct}%)
                </div>
              </div>

              <div className="p-4 space-y-1.5">
                <div className="font-bold text-slate-100">
                  Outcome-Independent Process Grade: {preTradeAudit.processGrade.letterGrade} (
                  {preTradeAudit.processGrade.totalScore}/100)
                </div>
                <div className="text-slate-400">
                  Context {preTradeAudit.processGrade.contextScore}/25 · Trigger{' '}
                  {preTradeAudit.processGrade.triggerScore}/25 · Risk{' '}
                  {preTradeAudit.processGrade.riskScore}/25 · Friction{' '}
                  {preTradeAudit.processGrade.frictionScore}/25
                </div>
                {preTradeAudit.processGrade.findings.map((f, idx) => (
                  <div key={idx} className="text-blue-300">• {f}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 10. STRATEGY COMPARISON & NY 08:20 BREAKOUT */}
      {activeSection === 'STRATEGY_COMPARE' && (
        <div className="space-y-5">
          <div className="atlas-glass-panel rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Test Spec 2: XAUUSD 08:20 NY Breakout (±{bracketOffsetPct}% · Exit 13:30 NY)
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                Compares News vs Non-News, 1x/2x/3x Spread Stress, and Gap-Through vs Intra-Bar Fills
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.05"
                value={bracketOffsetPct}
                onChange={(e) => setBracketOffsetPct(Number(e.target.value))}
                className="atlas-input w-20 px-2.5 py-1.5 text-xs font-mono rounded-lg text-slate-100 tabular-nums"
              />
              <button
                type="button"
                onClick={() => void runNyBreakout()}
                disabled={runningTask !== null}
                className="atlas-btn-primary px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
              >
                Run NY Breakout Cohort Study
              </button>
            </div>
          </div>

          {nyReport ? (
            <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                    <tr>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Cohort</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Trades</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Win Rate</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Gross PnL</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Total Costs</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">Net USD</th>
                      <th className="py-2.5 text-right whitespace-nowrap">Net UGX</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {Object.values(nyReport.cohorts).map((c) => (
                      <tr key={c.cohortName} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 pr-4 text-slate-100 font-semibold">{c.cohortName}</td>
                        <td className="py-2.5 pr-4 text-right text-slate-300">{c.triggeredTrades}</td>
                        <td className="py-2.5 pr-4 text-right text-slate-300">{c.winRatePct}%</td>
                        <td className="py-2.5 pr-4 text-right text-slate-300">
                          ${c.grossProfitUsd.toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-blue-300">
                          -${c.totalCostsUsd.toLocaleString()}
                        </td>
                        <td
                          className={`py-2.5 pr-4 text-right font-bold ${
                            c.netProfitUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          ${c.netProfitUsd.toLocaleString()}
                        </td>
                        <td className="py-2.5 text-right text-slate-400">
                          UGX {c.netProfitUgx.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="text-xs font-mono text-slate-400 space-y-1 pt-2 border-t border-slate-300/70 dark:border-slate-700/60">
                <div className="font-semibold text-slate-200">
                  DST-Aware Timezone Verification (America/New_York → UTC → Africa/Kampala EAT)
                </div>
                {nyReport.timezoneExamples.map((tz) => (
                  <div key={tz.dateStr}>
                    {tz.dateStr} ({tz.isEdt ? 'EDT UTC-4' : 'EST UTC-5'}): Trigger {tz.triggerEatKampala} · Forced Exit {tz.exitEatKampala}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="atlas-glass-panel rounded-xl p-6 text-xs text-slate-400">
              Click Run NY Breakout Cohort Study to generate News vs Non-News and Spread Stress metrics.
            </div>
          )}
        </div>
      )}

      {/* 11. EXPERIMENT REGISTRY (9-STATE LIFECYCLE) */}
      {activeSection === 'EXPERIMENT_REGISTRY' && (() => {
        const q = expSearch.trim().toLowerCase();
        const filteredExps = experiments.filter((exp) => {
          if (expStatusFilter !== 'ALL' && exp.status !== expStatusFilter) return false;
          if (!q) return true;
          return (
            exp.title.toLowerCase().includes(q) ||
            exp.experimentId.toLowerCase().includes(q) ||
            exp.status.toLowerCase().includes(q)
          );
        });
        return (
          <div className="atlas-glass-panel rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-300/70 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-blue-400" />
                  <span>Experiment Discovery Registry (9-State Non-Auto-Promotion Lifecycle)</span>
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={expSearch}
                    onChange={(e) => setExpSearch(e.target.value)}
                    placeholder="Filter experiments..."
                    aria-label="Filter experiments"
                    className="atlas-input pl-8 pr-3 py-1 text-xs font-mono rounded-lg w-48"
                  />
                </div>
                <div className="atlas-segmented-group flex flex-wrap items-center gap-1 p-1 rounded-lg text-[11px] font-mono">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'BACKTESTED', label: 'Backtested' },
                      { id: 'VALIDATING', label: 'Validating' },
                      { id: 'FORWARD_TESTING', label: 'Forward Sim' },
                      { id: 'APPROVED_FOR_SIMULATION', label: 'Approved' },
                      { id: 'REJECTED', label: 'Rejected' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setExpStatusFilter(st.id)}
                      className={`px-2 py-0.5 rounded transition-colors whitespace-nowrap shrink-0 ${
                        expStatusFilter === st.id
                          ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredExps.length === 0 ? (
              <p className="p-6 text-xs text-slate-400 font-mono">
                {experiments.length === 0
                  ? 'No QRL experiments recorded yet. Run MA44/332 or 08:20 NY Breakout to log one.'
                  : 'No experiments match the active search or status filter.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {filteredExps.map((exp) => (
                  <div
                    key={exp.experimentId}
                    className="px-4 py-3 hover:bg-slate-500/[0.04] transition-colors flex flex-col md:flex-row md:items-center md:justify-between gap-3 text-xs font-mono"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-100 font-bold">{exp.title}</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-blue-300">{exp.status}</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-400">{exp.experimentId}</span>
                      </div>
                      <div className="text-slate-400 tabular-nums">
                        Net ${exp.evidenceSummary.netProfitUsd} · Sharpe {exp.evidenceSummary.sharpeRatio} · PF{' '}
                        {exp.evidenceSummary.profitFactor} · Trades {exp.evidenceSummary.sampleTrades}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {exp.status === 'BACKTESTED' && (
                        <button
                          type="button"
                          onClick={() => void handleTransitionExperiment(exp.experimentId, 'VALIDATING')}
                          className="atlas-glass-subnode px-2.5 py-1 text-blue-300 hover:border-blue-500/50 rounded-md whitespace-nowrap shrink-0"
                        >
                          Validate
                        </button>
                      )}
                      {exp.status === 'VALIDATING' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleTransitionExperiment(exp.experimentId, 'OUT_OF_SAMPLE_TESTED')
                          }
                          className="atlas-glass-subnode px-2.5 py-1 text-blue-300 hover:border-blue-500/50 rounded-md whitespace-nowrap shrink-0"
                        >
                          Mark OOS Tested
                        </button>
                      )}
                      {exp.status === 'OUT_OF_SAMPLE_TESTED' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleTransitionExperiment(exp.experimentId, 'FORWARD_TESTING')
                          }
                          className="atlas-glass-subnode px-2.5 py-1 text-emerald-300 hover:border-emerald-400/50 rounded-md whitespace-nowrap shrink-0"
                        >
                          Forward Sim
                        </button>
                      )}
                      {exp.status === 'FORWARD_TESTING' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleTransitionExperiment(exp.experimentId, 'APPROVED_FOR_SIMULATION')
                          }
                          className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 rounded-md whitespace-nowrap shrink-0"
                        >
                          Approve Simulation
                        </button>
                      )}
                      {exp.status !== 'REJECTED' && exp.status !== 'ARCHIVED' && (
                        <button
                          type="button"
                          onClick={() => void handleTransitionExperiment(exp.experimentId, 'REJECTED')}
                          className="atlas-glass-subnode px-2.5 py-1 hover:bg-rose-950/60 hover:border-rose-500/40 text-rose-400 rounded-md whitespace-nowrap shrink-0"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* 12. RESEARCH REPORTS */}
      {activeSection === 'RESEARCH_REPORTS' && (
        <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-blue-400" />
                <span>Reproducible QRL Manifests & Export</span>
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                Cryptographic SHA-256 experiment hashes guarantee deterministic replay.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadJsonReport}
              className="atlas-btn-primary px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export QRL Report JSON</span>
            </button>
          </div>

          <div className="border-t border-slate-300/70 dark:border-slate-700/60 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
            <div className="p-4 space-y-1.5">
              <div className="text-slate-200 font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>MA44/MA332 Manifest</span>
              </div>
              <div className="text-slate-400">
                Report ID: {maReport?.reportId ?? 'Not Generated'}
              </div>
              <div className="text-slate-500 break-all">
                SHA-256: {maReport?.manifestSha256 ?? '—'}
              </div>
            </div>
            <div className="p-4 space-y-1.5">
              <div className="text-slate-200 font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>NY 08:20 Breakout Manifest</span>
              </div>
              <div className="text-slate-400">
                Report ID: {nyReport?.reportId ?? 'Not Generated'}
              </div>
              <div className="text-slate-500 break-all">
                SHA-256: {nyReport?.manifestSha256 ?? '—'}
              </div>
            </div>
            <div className="p-4 space-y-1.5">
              <div className="text-slate-200 font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>2006–Date Event Forecast Manifest</span>
              </div>
              <div className="text-slate-400">
                Report ID: {historicalForecast?.reportId ?? 'Not Generated'}
              </div>
              <div className="text-slate-500 break-all">
                SHA-256: {historicalForecast?.manifestSha256 ?? '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 13. 2006–DATE MULTI-YEAR HISTORICAL STUDY & MATHEMATICAL EVENT PREDICTION */}
      {activeSection === 'HISTORICAL_FORECAST' && (
        <div className="space-y-5">
          <div className="atlas-glass-panel rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-emerald-400" />
                <span>
                  QRL-004 Multi-Decade Historical Study (2006–Present) &amp; Event Prediction Engine
                </span>
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                Causal Markov State Transitions · 6-Feature Kernel k-NN Historical Analogs ·
                Seasonal Priors · Walk-Forward Out-of-Sample Brier Calibration
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningTask !== null}
                onClick={() => void runHistoricalEventForecast(false)}
                className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/35 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {runningTask === 'HIST2006' ? 'Computing...' : `Study ${symbol} (2006–Date)`}
                </span>
              </button>
              <button
                type="button"
                disabled={runningTask !== null}
                onClick={() => void runHistoricalEventForecast(true)}
                className="atlas-glass-subnode px-3.5 py-1.5 text-xs font-semibold text-blue-300 hover:border-blue-500/45 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Exchange Feed &amp; Re-Study</span>
              </button>
            </div>
          </div>

          {!historicalForecast ? (
            <div className="atlas-glass-panel rounded-xl p-6 text-xs text-slate-400 space-y-2">
              <div className="font-semibold text-slate-200">
                No 2006–Present Historical Study Run Yet
              </div>
              <p>
                Launch Study {symbol} (2006–Date) to analyze all closed historical daily sessions
                from 2006 through today, decompose annual macro epochs, extract declustered
                k-nearest historical twins, and compute calibrated 5D / 21D / 63D event
                probabilities.
              </p>
            </div>
          ) : (
            <>
              {/* Summary Telemetry Strip */}
              <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">Span &amp; Closed Bars Studied</span>
                  <div className="text-xl font-bold font-mono text-slate-100">
                    {historicalForecast.yearsStudiedCount} yrs ·{' '}
                    {historicalForecast.totalClosedBarsStudied.toLocaleString()} bars
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {historicalForecast.spanStartDate} → {historicalForecast.spanEndDate} ·{' '}
                    {historicalForecast.coversFrom2006 ? '2006+ Full Span' : 'Partial Span'}
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">21D Upward Event Probability</span>
                  <div
                    className={`text-xl font-bold font-mono ${
                      (historicalForecast.horizonForecasts[1]?.upwardProbabilityPct ?? 50) >= 55
                        ? 'text-emerald-400'
                        : (historicalForecast.horizonForecasts[1]?.upwardProbabilityPct ?? 50) <= 45
                        ? 'text-rose-400'
                        : 'text-blue-300'
                    }`}
                  >
                    {historicalForecast.horizonForecasts[1]?.upwardProbabilityPct ?? 0}%
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    95% Wilson CI [{historicalForecast.horizonForecasts[1]?.upwardWilsonCi95.lowerPct}%–
                    {historicalForecast.horizonForecasts[1]?.upwardWilsonCi95.upperPct}%]
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">21D &ge;5% Tail Drawdown Risk</span>
                  <div
                    className={`text-xl font-bold font-mono ${
                      (historicalForecast.horizonForecasts[1]?.tailDrawdownEvent5PctProb ?? 0) >= 35
                        ? 'text-rose-400'
                        : 'text-blue-300'
                    }`}
                  >
                    {historicalForecast.horizonForecasts[1]?.tailDrawdownEvent5PctProb ?? 0}%
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    Vol Expansion Prob:{' '}
                    {historicalForecast.horizonForecasts[1]?.volExpansionEventProb ?? 0}%
                  </div>
                </div>

                <div className="p-4 space-y-1">
                  <span className="text-xs text-slate-400">Walk-Forward OOS Calibration</span>
                  <div className="text-xl font-bold font-mono text-blue-300">
                    {historicalForecast.walkForwardValidation.brierScoreDirection21d !== null
                      ? `Brier ${historicalForecast.walkForwardValidation.brierScoreDirection21d}`
                      : 'Insufficient History'}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    OOS Hit Rate:{' '}
                    {historicalForecast.walkForwardValidation.oosHitRate21dPct !== null
                      ? `${historicalForecast.walkForwardValidation.oosHitRate21dPct}%`
                      : '—'}{' '}
                    ({historicalForecast.walkForwardValidation.oosSamplesEvaluated} checkpoints)
                  </div>
                </div>
              </div>

              {/* Epistemic Provenance + Synthesis Statement + Current Signature + Markov Next-State Row */}
              <div className="atlas-glass-panel rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3 text-xs font-mono">
                  <div className="text-slate-200 font-semibold">
                    {historicalForecast.symbol} · Outlook:{' '}
                    <span className="text-blue-300">
                      {historicalForecast.predictedEventOutlook.primaryDirectionalBias}
                    </span>{' '}
                    · Risk Focus:{' '}
                    <span className="text-blue-300">
                      {historicalForecast.predictedEventOutlook.dominantEventRisk}
                    </span>
                  </div>
                  <div
                    className={
                      historicalForecast.dataOrigin === 'REAL_HISTORICAL_DATASET'
                        ? 'text-emerald-400'
                        : 'text-blue-300'
                    }
                  >
                    {historicalForecast.dataOrigin} · Advisory Only (No Live Auto-Execution)
                  </div>
                </div>

                <p className="text-xs text-slate-300 font-mono leading-relaxed">
                  {historicalForecast.predictedEventOutlook.synthesisStatement}
                </p>

                <p className="text-xs text-slate-500 font-mono">
                  {historicalForecast.walkForwardValidation.honestCaveat}
                </p>

                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                  <div className="p-3">
                    <div className="text-slate-500">Current State</div>
                    <div className="font-bold text-blue-300 mt-0.5">
                      {historicalForecast.currentSignature.currentState}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">20D Z-Score / RSI14</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.zScore20}σ ·{' '}
                      {historicalForecast.currentSignature.rsi14}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Vol Ratio (21/252D)</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.volRegimeRatio}x
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">Kaufman ER (20D)</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.kaufmanEr20}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">60D Momentum</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.momentum60dPct}%
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-slate-500">252D High DD</div>
                    <div className="font-bold text-slate-100 mt-0.5">
                      {historicalForecast.currentSignature.drawdownFrom252dHighPct}%
                    </div>
                  </div>
                </div>

                {/* Current State 21-Day Markov Transition Probabilities */}
                <div className="space-y-2">
                  <div className="text-xs font-mono text-slate-400">
                    Empirical 21-Day Markov Next-State Distribution (from{' '}
                    {historicalForecast.currentSignature.currentState})
                  </div>
                  <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                    {historicalForecast.markovTransition.states.map((st) => (
                      <div key={st} className="p-2.5">
                        <div className="text-slate-500">{st}</div>
                        <div className="text-sm font-bold text-slate-100 mt-0.5">
                          {historicalForecast.markovTransition.currentStateRowPct[st]}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Multi-Horizon Kernel Event Forecast Table */}
              <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-slate-100">
                  Multi-Horizon Mathematical Event Probabilities &amp; Quantile Envelope
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono tabular-nums">
                    <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                      <tr>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Horizon</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Analogs</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Upward Prob</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">95% Wilson CI</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">p10 Tail</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">p50 Median</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">p90 Upside</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">EV %</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">&ge;5% DD Risk</th>
                        <th className="py-2.5 text-right whitespace-nowrap">Vol Exp Prob</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {historicalForecast.horizonForecasts.map((hf) => (
                        <tr key={hf.horizonDays} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 pr-4 text-slate-100 font-semibold">
                            {hf.horizonLabel}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-300">
                            {hf.kernelAnalogCount}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-blue-300 font-semibold">
                            {hf.upwardProbabilityPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-400">
                            [{hf.upwardWilsonCi95.lowerPct}%, {hf.upwardWilsonCi95.upperPct}%]
                          </td>
                          <td className="py-2.5 pr-4 text-right text-rose-400">{hf.p10ReturnPct}%</td>
                          <td
                            className={`py-2.5 pr-4 text-right font-semibold ${
                              hf.p50ReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {hf.p50ReturnPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-emerald-300">
                            {hf.p90ReturnPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-200">
                            {hf.expectedValuePct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-blue-300">
                            {hf.tailDrawdownEvent5PctProb}%
                          </td>
                          <td className="py-2.5 text-right text-slate-300">
                            {hf.volExpansionEventProb}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Top Declustered Historical Analogs (2006–Date) */}
              <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                <h4 className="text-sm font-bold text-slate-100">
                  Top Declustered Historical Analogs (2006–Present · &ge;21-Bar Separation)
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono tabular-nums">
                    <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                      <tr>
                        <th className="py-2.5 pr-3 whitespace-nowrap">#</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Match Date</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Macro Epoch</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Similarity</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">Z20 / RSI14</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">+5D</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">+21D</th>
                        <th className="py-2.5 pr-4 text-right whitespace-nowrap">+63D</th>
                        <th className="py-2.5 text-right whitespace-nowrap">21D Max DD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {historicalForecast.topHistoricalAnalogs.map((an) => (
                        <tr key={an.analogIndex} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 pr-3 text-slate-500">{an.analogIndex}</td>
                          <td className="py-2.5 pr-4 text-slate-100 font-semibold">{an.dateUtc}</td>
                          <td className="py-2.5 pr-4 text-slate-400">{an.macroEpochLabel}</td>
                          <td className="py-2.5 pr-4 text-right text-blue-300">
                            {an.similarityPct}%
                          </td>
                          <td className="py-2.5 pr-4 text-right text-slate-300">
                            {an.zScore20AtMatch}σ / {an.rsi14AtMatch}
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right ${
                              (an.forwardReturn5dPct ?? 0) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {an.forwardReturn5dPct !== null ? `${an.forwardReturn5dPct}%` : '—'}
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right font-semibold ${
                              (an.forwardReturn21dPct ?? 0) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {an.forwardReturn21dPct !== null ? `${an.forwardReturn21dPct}%` : '—'}
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right ${
                              (an.forwardReturn63dPct ?? 0) >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {an.forwardReturn63dPct !== null ? `${an.forwardReturn63dPct}%` : '—'}
                          </td>
                          <td className="py-2.5 text-right text-rose-400">
                            {an.forwardMaxDrawdown21dPct !== null
                              ? `${an.forwardMaxDrawdown21dPct}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Year-by-Year Structural Study Ledger + Monthly Seasonality */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
                <div className="xl:col-span-2 atlas-glass-panel rounded-xl p-5 space-y-3">
                  <h4 className="text-sm font-bold text-slate-100">
                    Annual Macro Study Ledger ({historicalForecast.studiedYears[0]}–
                    {historicalForecast.studiedYears[historicalForecast.studiedYears.length - 1]})
                  </h4>
                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left sticky top-0 bg-slate-100/95 dark:bg-slate-950/95 backdrop-blur-sm">
                        <tr>
                          <th className="py-2.5 pr-3 whitespace-nowrap">Year</th>
                          <th className="py-2.5 pr-4 whitespace-nowrap">Macro Epoch</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Days</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Return</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Ann Vol</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Max DD</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Sharpe</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Tail &gt;2.5σ</th>
                          <th className="py-2.5 whitespace-nowrap">Dominant State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {historicalForecast.annualStudyLedger.map((yr) => (
                          <tr key={yr.year} className="hover:bg-blue-500/5 transition-colors">
                            <td className="py-2.5 pr-3 text-slate-100 font-semibold">{yr.year}</td>
                            <td className="py-2.5 pr-4 text-slate-400">{yr.macroEpochLabel}</td>
                            <td className="py-2.5 pr-3 text-right text-slate-300">
                              {yr.tradingDays}
                            </td>
                            <td
                              className={`py-2.5 pr-3 text-right font-semibold ${
                                yr.annualReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {yr.annualReturnPct}%
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-300">
                              {yr.annualizedVolPct}%
                            </td>
                            <td className="py-2.5 pr-3 text-right text-rose-400">
                              {yr.maxDrawdownPct}%
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-200">
                              {yr.sharpeRatio}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-blue-300">
                              {yr.tailShockDaysCount}
                            </td>
                            <td className="py-2.5 text-blue-300">{yr.dominantState}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
                  <h4 className="text-sm font-bold text-slate-100">
                    Monthly Seasonality (2006–Date)
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="text-slate-500 border-b border-slate-300/70 dark:border-slate-700/60 text-left">
                        <tr>
                          <th className="py-2.5 pr-3 whitespace-nowrap">Month</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Yrs</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Win Rate</th>
                          <th className="py-2.5 pr-3 text-right whitespace-nowrap">Mean Ret</th>
                          <th className="py-2.5 text-right whitespace-nowrap">Mean Vol</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {historicalForecast.monthlySeasonality.map((ms) => (
                          <tr key={ms.monthIndex} className="hover:bg-blue-500/5 transition-colors">
                            <td className="py-2.5 pr-3 text-slate-100 font-semibold">
                              {ms.monthLabel}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-slate-400">
                              {ms.yearsObserved}
                            </td>
                            <td className="py-2.5 pr-3 text-right text-blue-300">
                              {ms.positiveWinRatePct}%
                            </td>
                            <td
                              className={`py-2.5 pr-3 text-right ${
                                ms.meanMonthlyReturnPct >= 0
                                  ? 'text-emerald-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {ms.meanMonthlyReturnPct}%
                            </td>
                            <td className="py-2.5 text-right text-slate-300">
                              {ms.meanAnnualizedVolPct}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 14. 18-Directory Algorithms Crosswalk & Unified Kernel */}
      {activeSection === 'ALGORITHMS_CROSSWALK' && <AlgorithmsCrosswalkPanel />}
    </div>
  );
};
