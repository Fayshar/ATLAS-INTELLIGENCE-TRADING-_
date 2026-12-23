import React, { useEffect, useMemo, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useOptionalAuth } from '../contexts/AuthContext';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import type { FinancialPeriodFilter } from '../domain/mccTelemetry';
import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  Unlock,
  PieChart,
  Activity,
  Flame,
  RefreshCw,
  TrendingUp,
  Grid3X3,
  SlidersHorizontal,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { HourlyPnLPoint, MarketAsset } from '../types/atlas';
import {
  REFERENCE_CORRELATION_LABELS as CORRELATION_LABELS,
  REFERENCE_CORRELATION_MATRIX as BASE_CORRELATION_MATRIX,
} from '../data/referenceCatalog';
import {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
  StressScenarioId,
  StressTestScenarioResult,
} from '../domain/paperTradingEngine';
import type {
  RiskRejectionRecord,
  ShortLivedAuthorizationToken,
} from '../domain/riskAuthorization';
import type { OutboxEventRecord } from '../domain/eventOutboxCatalog';
import { RiskGuardianPillarsPanel } from './RiskGuardianPillarsPanel';
import { EconomicCalendarPanel } from './EconomicCalendarPanel';
import { HourlyPnLD3Chart } from './HourlyPnLD3Chart';
import { FinancialTreasuryPanel } from './mcc/FinancialTreasuryPanel';
import { RiskGatesAndMacroPanel } from './mcc/RiskGatesAndMacroPanel';
import { CapitalExposureWorkspace } from './CapitalExposureWorkspace';

interface RiskDeskProps {
  killSwitchActive: boolean;
  onToggleKillSwitch: (action: 'TRIGGER' | 'RESET', reason?: string) => void;
  dailyPnL: number;
  hourlyPnLSeries: HourlyPnLPoint[];
  assets: MarketAsset[];
  positions: PaperPosition[];
  portfolioSnapshot: PortfolioRiskSnapshot;
  riskLimits: PaperRiskLimits;
  paperFills?: PaperFillRecord[];
  onUpdateRiskLimits: (
    next: Partial<PaperRiskLimits>
  ) => Promise<{ success: boolean; reason?: string } | void>;
  onNavigateToExecution: () => void;
  onNavigateToForensics?: () => void;
  selectedSymbol?: string;
  subViewTrigger?: { key?: string; ts: number } | null;
}

type RiskDeskSubTab = 'GUARDRAILS' | 'CAPITAL_TREASURY' | 'SURVIVAL_CEI_GATES';

export const RiskDesk: React.FC<RiskDeskProps> = ({
  killSwitchActive,
  onToggleKillSwitch,
  dailyPnL,
  hourlyPnLSeries,
  assets,
  positions,
  portfolioSnapshot,
  riskLimits,
  paperFills = [],
  onUpdateRiskLimits,
  onNavigateToExecution,
  onNavigateToForensics,
  selectedSymbol = 'BTC/USD',
  subViewTrigger = null,
}) => {
  const auth = useOptionalAuth();
  const sessionVersion = auth?.sessionVersion ?? 0;
  const isAuthenticated = auth?.isAuthenticated ?? false;
  const openAuthModal = auth?.openAuthModal ?? (() => {});
  const [activeSubTab, setActiveSubTab] = useState<RiskDeskSubTab>('GUARDRAILS');
  const [period, setPeriod] = useState<FinancialPeriodFilter>('ALL_TIME');
  const [accountScope, setAccountScope] = useState<string>('ALL_ACCOUNTS');
  const [customFromUtc, setCustomFromUtc] = useState<string>('');
  const [customToUtc, setCustomToUtc] = useState<string>('');

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (!key) return;
    if (key === 'GUARDRAILS' || key === 'CAPITAL_TREASURY' || key === 'SURVIVAL_CEI_GATES') {
      setActiveSubTab(key);
      return;
    }
    if (
      key === 'CEI_BUCKETS' ||
      key === 'KELLY_SIZING' ||
      key === 'CONCENTRATION' ||
      key === 'STOP_GEOMETRY' ||
      key === 'VOL_SHOCK' ||
      key === 'CONTINUOUS_MONITOR'
    ) {
      setActiveSubTab('SURVIVAL_CEI_GATES');
      return;
    }
    setActiveSubTab('GUARDRAILS');
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        const anchorId =
          key === 'KILL_SWITCH'
            ? 'risk-kill-switch'
            : key === 'VAR_ENVELOPE'
            ? 'risk-var-envelope'
            : key === 'HOURLY_PNL'
            ? 'risk-hourly-pnl'
            : key === 'EVENT_CALENDAR' || key === 'DECISION_TAXONOMY'
            ? 'risk-event-calendar'
            : key === 'GRANTS' || key === 'COMMANDS'
            ? 'risk-auth-grants'
            : key === 'RG_SUBSYSTEMS'
            ? 'risk-pillars'
            : null;
        if (anchorId) {
          document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    }
  }, [subViewTrigger]);

  const mcc = useMccTelemetry({
    symbol: selectedSymbol || assets[0]?.symbol || 'BTC/USD',
    timeframe: '15M',
    period,
    accountScope,
    customFromUtc,
    customToUtc,
    pollIntervalMs: activeSubTab === 'GUARDRAILS' ? 0 : 4000,
  });
  const [safetyCoverOpen, setSafetyCoverOpen] = useState<boolean>(false);
  const [stressResult, setStressResult] = useState<StressTestScenarioResult | null>(null);
  const [runningStressId, setRunningStressId] = useState<StressScenarioId | null>(null);
  const [riskFeedback, setRiskFeedback] = useState<string | null>(null);
  const [pnlChartMode, setPnlChartMode] = useState<'DELTA' | 'HWM'>('DELTA');
  const [hoveredCorrCell, setHoveredCorrCell] = useState<{ row: number; col: number } | null>(null);
  const [riskHeatMetric, setRiskHeatMetric] = useState<'PNL' | 'VAR' | 'LEVERAGE'>('PNL');
  const [hoveredRiskCell, setHoveredRiskCell] = useState<{ row: number; col: number } | null>(null);

  // Editable Risk Guardrail Limits State
  const [editingLimits, setEditingLimits] = useState<boolean>(false);
  const [varCapInput, setVarCapInput] = useState<string>(String(riskLimits.var99LimitUsd));
  const [levCapInput, setLevCapInput] = useState<string>(String(riskLimits.maxGrossLeverage));
  const [dailyStopInput, setDailyStopInput] = useState<string>(String(riskLimits.dailyLossLimitUsd));
  const [ticketCapInput, setTicketCapInput] = useState<string>(
    String(riskLimits.singleTicketLimitUsd)
  );
  const [concCapInput, setConcCapInput] = useState<string>(String(riskLimits.maxConcentrationPct));
  const [savingLimits, setSavingLimits] = useState<boolean>(false);
  const [authHistory, setAuthHistory] = useState<ShortLivedAuthorizationToken[]>([]);
  const [rejHistory, setRejHistory] = useState<RiskRejectionRecord[]>([]);
  const [outboxHistory, setOutboxHistory] = useState<OutboxEventRecord[]>([]);
  const [loadingAuthAudit, setLoadingAuthAudit] = useState<boolean>(false);

  useEffect(() => {
    if (!editingLimits) {
      setVarCapInput(String(riskLimits.var99LimitUsd));
      setLevCapInput(String(riskLimits.maxGrossLeverage));
      setDailyStopInput(String(riskLimits.dailyLossLimitUsd));
      setTicketCapInput(String(riskLimits.singleTicketLimitUsd));
      setConcCapInput(String(riskLimits.maxConcentrationPct));
    }
  }, [riskLimits, editingLimits]);

  const fetchAuthorizations = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setAuthHistory([]);
      setRejHistory([]);
      setOutboxHistory([]);
      setLoadingAuthAudit(false);
      return;
    }
    setLoadingAuthAudit(true);
    try {
      const res = await authorizedFetch('/api/risk/authorizations');
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setAuthHistory([]);
        setRejHistory([]);
        setOutboxHistory([]);
        return;
      }
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (!isCancelled?.() && data.success) {
        if (Array.isArray(data.authorizations)) setAuthHistory(data.authorizations);
        if (Array.isArray(data.rejections)) setRejHistory(data.rejections);
        if (Array.isArray(data.outboxEvents)) setOutboxHistory(data.outboxEvents);
      }
    } catch {
      // Unauthenticated or unavailable
    } finally {
      if (!isCancelled?.()) setLoadingAuthAudit(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void fetchAuthorizations(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [sessionVersion, isAuthenticated]);

  const var99Current = portfolioSnapshot.var99Usd;
  const var99Limit = riskLimits.var99LimitUsd;
  const varPct = Math.min(100, portfolioSnapshot.varUtilizationPct).toFixed(1);

  const leverageCurrent = portfolioSnapshot.grossLeverage;
  const leverageMax = riskLimits.maxGrossLeverage;
  const leveragePct = Math.min(100, portfolioSnapshot.leverageUtilizationPct).toFixed(1);

  const dailyLossLimit = riskLimits.dailyLossLimitUsd;
  const currentDailyLoss = dailyPnL < 0 ? Math.abs(dailyPnL) : 0;
  const dailyLossPct = Math.min(100, (currentDailyLoss / Math.max(1, dailyLossLimit)) * 100).toFixed(1);

  const currentHourPoint = hourlyPnLSeries[hourlyPnLSeries.length - 1];
  const peakIntradayPnL = useMemo(() => {
    if (!hourlyPnLSeries.length) return dailyPnL;
    return Math.max(...hourlyPnLSeries.map((p) => p.highWaterMark), dailyPnL);
  }, [hourlyPnLSeries, dailyPnL]);

  const bestHour = useMemo(() => {
    if (!hourlyPnLSeries.length) return { hour: '00:00', hourlyDelta: 0 };
    return hourlyPnLSeries.reduce(
      (best, cur) => (cur.hourlyDelta > best.hourlyDelta ? cur : best),
      hourlyPnLSeries[0]
    );
  }, [hourlyPnLSeries]);

  const pnlDiagnostic = useMemo(() => {
    const grossTradingPnlUsd = Number(
      (portfolioSnapshot.realizedPnlUsd + portfolioSnapshot.unrealizedPnlUsd).toFixed(2)
    );
    const totalFeesUsd = Number(portfolioSnapshot.totalFeesUsd.toFixed(2));
    const hwmGivebackUsd = Number(Math.max(0, peakIntradayPnL - dailyPnL).toFixed(2));
    const totalHours = hourlyPnLSeries.length;
    const negativeHours = hourlyPnLSeries.filter((p) => p.hourlyDelta < 0).length;
    const avgSlippageBps =
      paperFills.length > 0
        ? Number(
            (paperFills.reduce((acc, f) => acc + f.slippageBps, 0) / paperFills.length).toFixed(2)
          )
        : 0;
    const worstPosition =
      positions.length > 0
        ? positions.reduce(
            (worst, cur) => (cur.unrealizedPnlUsd < worst.unrealizedPnlUsd ? cur : worst),
            positions[0]
          )
        : null;

    let driverSummary =
      'Realized and unrealized mark-to-market gains currently outpace cumulative commissions.';
    if (grossTradingPnlUsd > 0 && dailyPnL <= 0) {
      driverSummary =
        'Gross trade alpha is positive, but cumulative execution fees and spread drag pull net daily P&L negative.';
    } else if (hwmGivebackUsd > Math.max(500, totalFeesUsd)) {
      driverSummary =
        'Intraday High-Water Mark giveback indicates unratcheted open lots surrendered earlier gains before profit-lock exits fired.';
    } else if (worstPosition && worstPosition.unrealizedPnlUsd < -250) {
      driverSummary = `Concentrated mark-to-market drawdown on ${worstPosition.symbol} combined with ${negativeHours}/${Math.max(1, totalHours)} negative hours is outweighing winning setups.`;
    } else if (dailyPnL < 0) {
      driverSummary =
        'High-frequency entry turnover across noisy 15M ticks, spread/slippage friction, and accumulated lot fees outweigh short-horizon directional edge.';
    }

    return {
      grossTradingPnlUsd,
      totalFeesUsd,
      hwmGivebackUsd,
      totalHours,
      negativeHours,
      fillsCount: paperFills.length,
      avgSlippageBps,
      worstPosition,
      driverSummary,
    };
  }, [portfolioSnapshot, peakIntradayPnL, dailyPnL, hourlyPnLSeries, paperFills, positions]);

  // Live Cross-Asset Correlation Matrix reacting to streaming prices
  const liveCorrelationMatrix = useMemo(() => {
    const btcPrice = assets.find((a) => a.symbol === 'BTC/USD')?.price ?? 88640;
    const ethPrice = assets.find((a) => a.symbol === 'ETH/USD')?.price ?? 3420;
    const microPhase = ((btcPrice * 0.013 + ethPrice * 0.047) % 1) - 0.5;

    return BASE_CORRELATION_MATRIX.map((row, rIdx) =>
      row.map((val, cIdx) => {
        if (rIdx === cIdx) return 1.0;
        const symmetricSeed = Math.sin((rIdx + 1) * (cIdx + 1) + microPhase * 2.2) * 0.03;
        const clamped = Math.max(-0.99, Math.min(0.99, val + symmetricSeed));
        return Number(clamped.toFixed(2));
      })
    );
  }, [assets]);

  // Strategy Book x Asset Class Risk & P&L Intensity Matrix grounded in live snapshot
  const strategyBooks = ['Stat-Arb', 'Market Making', 'Vol Surface', 'Macro Trend', 'Event Arb'] as const;
  const assetClassCols = ['Crypto', 'Equities', 'Forex', 'Commodities', 'Prediction'] as const;

  const riskHeatMatrix = useMemo(() => {
    const resolveBookForFill = (fill: PaperFillRecord): (typeof strategyBooks)[number] => {
      const id = (fill.strategyId ?? '').toUpperCase();
      if (id.includes('MEAN') || id.includes('ARB') || id.includes('STAT')) return 'Stat-Arb';
      if (fill.type === 'TWAP' || fill.type === 'ICEBERG' || id.includes('MARKET_MAKING')) {
        return 'Market Making';
      }
      if (id.includes('VOL') || id.includes('GAMMA')) return 'Vol Surface';
      if (id.includes('EVENT') || id.includes('KALSHI')) return 'Event Arb';
      return 'Macro Trend';
    };

    const resolveBookForPosition = (pos: PaperPosition): (typeof strategyBooks)[number] => {
      const latestFill = paperFills.find((f) => f.symbol === pos.symbol);
      if (latestFill) return resolveBookForFill(latestFill);
      if (pos.category === 'Prediction') return 'Event Arb';
      return 'Macro Trend';
    };

    const totalGrossNotional = Math.max(
      1,
      positions.reduce((acc, p) => acc + Math.abs(p.marketValueUsd), 0)
    );
    const equityBase = Math.max(1, portfolioSnapshot.equityUsd);

    return strategyBooks.map((book) =>
      assetClassCols.map((col) => {
        const matchingPositions = positions.filter(
          (p) => p.category === col && resolveBookForPosition(p) === book && Math.abs(p.quantity) > 0
        );
        const matchingFills = paperFills.filter((f) => {
          const cat = assets.find((a) => a.symbol === f.symbol)?.category;
          return cat === col && resolveBookForFill(f) === book;
        });

        const cellNotional = matchingPositions.reduce(
          (sum, p) => sum + Math.abs(p.marketValueUsd),
          0
        );
        const unrealizedSum = matchingPositions.reduce((sum, p) => sum + p.unrealizedPnlUsd, 0);
        const realizedSum = matchingFills.reduce(
          (sum, f) => sum + (f.realizedPnlDeltaUsd - f.feeUsd),
          0
        );
        const hasActivity = matchingPositions.length > 0 || matchingFills.length > 0;
        const w = !hasActivity
          ? 0
          : cellNotional > 0
          ? Number((cellNotional / totalGrossNotional).toFixed(4))
          : 0.01;
        const pnlValue = hasActivity ? Math.round(unrealizedSum + realizedSum) : 0;
        const varShareUsd =
          cellNotional > 0
            ? Math.round(var99Current * (cellNotional / totalGrossNotional))
            : 0;
        const leverageVal =
          cellNotional > 0 ? Number((cellNotional / equityBase).toFixed(2)) : 0;

        return {
          book,
          assetClass: col,
          weight: w,
          pnlValue,
          varShareUsd,
          leverageVal,
        };
      })
    );
  }, [assets, positions, paperFills, portfolioSnapshot.equityUsd, var99Current]);

  const getCorrelationCellStyle = (val: number, isDiagonal: boolean) => {
    if (isDiagonal) return 'bg-slate-800/60 text-slate-300 border-slate-300/70 dark:border-slate-700/60';
    if (val >= 0.7) return 'bg-emerald-500/35 text-emerald-100 border-emerald-500/40';
    if (val >= 0.35) return 'bg-blue-500/25 text-blue-100 border-blue-500/35';
    if (val >= 0.1) return 'bg-blue-950/50 text-blue-300 border-blue-500/25';
    if (val > -0.1) return 'bg-slate-900/[0.04] dark:bg-slate-950/55 text-slate-500 dark:text-slate-400 border-slate-300/70 dark:border-slate-700/60';
    return 'bg-rose-500/25 text-rose-200 border-rose-500/40';
  };

  const getRiskHeatCellStyle = (cell: {
    weight: number;
    pnlValue: number;
    varShareUsd: number;
    leverageVal: number;
  }) => {
    if (cell.weight === 0) return 'bg-slate-900/[0.03] dark:bg-slate-950/45 text-slate-500 dark:text-slate-600 border-slate-300/70 dark:border-slate-700/60';
    if (riskHeatMetric === 'PNL') {
      if (cell.pnlValue >= 1500) return 'bg-emerald-500/35 text-emerald-100 border-emerald-500/45';
      if (cell.pnlValue >= 400) return 'bg-emerald-950/70 text-emerald-300 border-emerald-500/30';
      if (cell.pnlValue > 0) return 'bg-blue-950/50 text-blue-300 border-blue-500/30';
      if (cell.pnlValue === 0) return 'bg-slate-900/[0.04] dark:bg-slate-950/55 text-slate-500 dark:text-slate-400 border-slate-300/70 dark:border-slate-700/60';
      return 'bg-rose-500/30 text-rose-200 border-rose-500/40';
    }
    if (riskHeatMetric === 'VAR') {
      if (cell.varShareUsd >= 4000) return 'bg-rose-500/35 text-rose-100 border-rose-500/45';
      if (cell.varShareUsd >= 2200) return 'bg-blue-500/30 text-blue-100 border-blue-500/40';
      if (cell.varShareUsd >= 900) return 'bg-blue-950/60 text-blue-300 border-blue-500/30';
      return 'bg-slate-900/[0.04] dark:bg-slate-950/55 text-slate-500 dark:text-slate-400 border-slate-300/70 dark:border-slate-700/60';
    }
    if (cell.leverageVal >= 2.5) return 'bg-blue-500/35 text-blue-100 border-blue-500/45';
    if (cell.leverageVal >= 1.2) return 'bg-indigo-500/30 text-indigo-100 border-indigo-500/40';
    return 'bg-slate-900/[0.04] dark:bg-slate-950/55 text-slate-600 dark:text-slate-300 border-slate-300/70 dark:border-slate-700/60';
  };

  const handleRunStress = async (scenarioId: StressScenarioId) => {
    setRunningStressId(scenarioId);
    setRiskFeedback(null);
    try {
      const res = await authorizedFetch('/api/risk/stress-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenarioId }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success || !data.result) {
        setRiskFeedback(data.reason || data.error || `Stress simulation failed (HTTP ${res.status}).`);
        return;
      }
      setStressResult(data.result);
    } catch (err) {
      setRiskFeedback(err instanceof Error ? err.message : 'Stress test request failed.');
    } finally {
      setRunningStressId(null);
    }
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    const var99LimitUsd = Number(varCapInput);
    const maxGrossLeverage = Number(levCapInput);
    const dailyLossLimitUsd = Number(dailyStopInput);
    const singleTicketLimitUsd = Number(ticketCapInput);
    const maxConcentrationPct = Number(concCapInput);

    if (
      !Number.isFinite(var99LimitUsd) ||
      var99LimitUsd < 1000 ||
      !Number.isFinite(maxGrossLeverage) ||
      maxGrossLeverage < 0.5 ||
      !Number.isFinite(dailyLossLimitUsd) ||
      dailyLossLimitUsd < 1000 ||
      !Number.isFinite(singleTicketLimitUsd) ||
      singleTicketLimitUsd < 10000 ||
      !Number.isFinite(maxConcentrationPct) ||
      maxConcentrationPct < 5 ||
      maxConcentrationPct > 100
    ) {
      setRiskFeedback('Please enter valid finite positive risk guardrail thresholds before saving.');
      return;
    }

    setRiskFeedback(null);
    setSavingLimits(true);
    try {
      const res = await onUpdateRiskLimits({
        var99LimitUsd,
        maxGrossLeverage,
        dailyLossLimitUsd,
        singleTicketLimitUsd,
        maxConcentrationPct,
      });
      if (res && res.success === false) {
        setRiskFeedback(res.reason || 'Failed to update risk limits.');
        return;
      }
      setEditingLimits(false);
    } finally {
      setSavingLimits(false);
    }
  };

  const classColorMap: Record<MarketAsset['category'], string> = {
    Crypto: 'bg-blue-400',
    Equities: 'bg-indigo-400',
    Forex: 'bg-purple-400',
    Commodities: 'bg-blue-400',
    Prediction: 'bg-emerald-400',
  };

  const netExposureBias =
    portfolioSnapshot.netNotionalUsd > 250_000
      ? 'Net Long Tilt'
      : portfolioSnapshot.netNotionalUsd < -250_000
      ? 'Net Short Tilt'
      : 'Delta Neutral Bias';

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex items-center justify-between flex-wrap gap-4 p-5 atlas-glass-panel-glow rounded-xl">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-50">
              Risk & Capital Desk (Paper Portfolio Guardrails)
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
            Live Mark-to-Market Equity: ${portfolioSnapshot.equityUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            {' · '}
            Open Positions: {positions.length}
            {' · '}
            Risk Gate:{' '}
            <span className={killSwitchActive ? 'text-rose-400 font-semibold' : 'text-emerald-400 font-semibold'}>
              {killSwitchActive ? 'Tripped / Paused' : 'Armed & Nominal'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setVarCapInput(String(riskLimits.var99LimitUsd));
              setLevCapInput(String(riskLimits.maxGrossLeverage));
              setDailyStopInput(String(riskLimits.dailyLossLimitUsd));
              setTicketCapInput(String(riskLimits.singleTicketLimitUsd));
              setConcCapInput(String(riskLimits.maxConcentrationPct));
              setEditingLimits((v) => !v);
            }}
            className="px-3.5 py-2 min-h-[36px] text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400" />
            <span>{editingLimits ? 'Close Guardrails' : 'Configure Limits'}</span>
          </button>

          <button
            type="button"
            onClick={onNavigateToExecution}
            className="px-3.5 py-2 min-h-[36px] text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Paper Trade OMS</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sub-workspace Switcher */}
      <div
        role="tablist"
        aria-label="Risk and Treasury sections"
        className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg overflow-x-auto text-xs font-mono"
      >
        {(
          [
            { id: 'GUARDRAILS', label: 'Risk Guardrails & Matrix' },
            { id: 'CAPITAL_TREASURY', label: 'Capital & Cash Treasury (USD+UGX)' },
            { id: 'SURVIVAL_CEI_GATES', label: 'Survival CEI, G1-G5 & Macro Replay' },
          ] as Array<{ id: RiskDeskSubTab; label: string }>
        ).map((tab) => {
          const selected = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3.5 py-2 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selected
                  ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeSubTab === 'CAPITAL_TREASURY' && (
        <FinancialTreasuryPanel
          isAuthenticated={isAuthenticated}
          onOpenAuth={() => openAuthModal('SIGN_IN')}
          projection={mcc.projection}
          period={period}
          onPeriodChange={setPeriod}
          accountScope={accountScope}
          onAccountScopeChange={setAccountScope}
          customFromUtc={customFromUtc}
          onCustomFromUtcChange={setCustomFromUtc}
          customToUtc={customToUtc}
          onCustomToUtcChange={setCustomToUtc}
          onDispatchCommand={mcc.dispatchCommand}
          onRefreshProjection={mcc.fetchProjection}
        />
      )}

      {activeSubTab === 'SURVIVAL_CEI_GATES' && (
        <div className="space-y-6">
          <CapitalExposureWorkspace
            cei={mcc.effectiveCei}
            isAuthenticated={isAuthenticated}
            onSimulateStressScenario={mcc.handleSimulateCeiStress}
            stressBusy={mcc.ceiStressBusy}
            activeStressScenario={mcc.activeCeiStress}
            subViewTrigger={subViewTrigger}
          />
          <RiskGatesAndMacroPanel
            projection={mcc.projection}
            selectedSymbol={selectedSymbol || assets[0]?.symbol || 'BTC/USD'}
            timeframe="15M"
            onDispatchCommand={mcc.dispatchCommand}
          />
        </div>
      )}

      {activeSubTab === 'GUARDRAILS' && (
        <div className="space-y-6">

      {riskFeedback && (
        <div className="p-3 bg-rose-950/50 border border-rose-800/80 rounded-lg text-xs font-mono text-rose-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{riskFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setRiskFeedback(null)}
            className="text-rose-300 hover:text-white underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Configurable Pre-Trade & Post-Trade Risk Limits Panel */}
      {editingLimits && (
        <form
          onSubmit={handleSaveLimits}
          className="p-5 atlas-glass-panel-glow rounded-xl space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Institutional Risk Guardian Limits
              </h3>
              <p className="text-xs text-slate-400">
                Changes apply immediately to Pre-Trade Safety Gate checks and automatic Daily Loss Circuit Breaker.
              </p>
            </div>
            <button
              type="submit"
              disabled={savingLimits}
              className="px-4 py-1.5 min-h-[36px] text-xs font-mono font-bold atlas-btn-primary rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {savingLimits ? 'Saving...' : 'Save Guardrails'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3 text-xs font-mono">
            <div>
              <label className="text-slate-400 block mb-1">99% VaR Cap ($)</label>
              <input
                type="number"
                min={5000}
                step={1000}
                value={varCapInput}
                onChange={(e) => setVarCapInput(e.target.value)}
                className="w-full px-2.5 py-1.5 atlas-input rounded-lg tabular-nums"
                required
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Max Leverage (x)</label>
              <input
                type="number"
                min={0.5}
                max={20}
                step={0.5}
                value={levCapInput}
                onChange={(e) => setLevCapInput(e.target.value)}
                className="w-full px-2.5 py-1.5 atlas-input rounded-lg tabular-nums"
                required
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Daily Loss Stop ($)</label>
              <input
                type="number"
                min={5000}
                step={1000}
                value={dailyStopInput}
                onChange={(e) => setDailyStopInput(e.target.value)}
                className="w-full px-2.5 py-1.5 atlas-input rounded-lg tabular-nums"
                required
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Single-Ticket Cap ($)</label>
              <input
                type="number"
                min={25000}
                step={25000}
                value={ticketCapInput}
                onChange={(e) => setTicketCapInput(e.target.value)}
                className="w-full px-2.5 py-1.5 atlas-input rounded-lg tabular-nums"
                required
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Max Concentration (%)</label>
              <input
                type="number"
                min={5}
                max={100}
                step={1}
                value={concCapInput}
                onChange={(e) => setConcCapInput(e.target.value)}
                className="w-full px-2.5 py-1.5 atlas-input rounded-lg tabular-nums"
                required
              />
            </div>
          </div>
        </form>
      )}

      {/* Emergency Kill Switch Latch Box */}
      <div
        id="risk-kill-switch"
        className={`p-5 rounded-xl transition-all ${
          killSwitchActive
            ? 'bg-rose-950/45 border border-rose-500/60 shadow-[0_0_24px_-8px_rgba(244,63,94,0.35)] backdrop-blur-md'
            : 'atlas-glass-panel'
        }`}
      >
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`p-3 rounded-xl ${
                killSwitchActive
                  ? 'bg-rose-600 text-white'
                  : 'border border-rose-500/30 bg-rose-500/[0.08] text-rose-400'
              }`}
            >
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-100">
                  {killSwitchActive
                    ? 'Emergency Kill Switch Engaged'
                    : 'Institutional Circuit Breaker Station'}
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  · Sub-millisecond Pre-Trade Interlock
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {killSwitchActive
                  ? 'All new OMS entries blocked and unused Risk Guardian grants revoked. Resting working orders preserved pending operator reconciliation.'
                  : 'Engaging this safety switch instantly vetoes new OMS executions, revokes unused Risk Guardian grants, and preserves resting working orders for safe reconciliation.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!killSwitchActive ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSafetyCoverOpen(!safetyCoverOpen)}
                  className={`px-3 py-2 text-xs font-mono font-medium rounded-lg border transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    safetyCoverOpen
                      ? 'bg-blue-950/80 border-blue-500/60 text-blue-300'
                      : 'atlas-glass-subnode text-slate-300'
                  }`}
                >
                  {safetyCoverOpen ? (
                    <Unlock className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>{safetyCoverOpen ? 'Cover Open (Ready)' : 'Open Safety Cover'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleKillSwitch('TRIGGER', 'Operator emergency manual trip')}
                  disabled={!safetyCoverOpen}
                  className={`px-4 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-2 whitespace-nowrap shrink-0 ${
                    safetyCoverOpen
                      ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/50 cursor-pointer'
                      : 'atlas-glass-subnode opacity-50 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Flame className="w-4 h-4" />
                  <span>Trip Kill Switch</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onToggleKillSwitch('RESET');
                  setSafetyCoverOpen(false);
                }}
                className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Re-Arm Circuit Breaker</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Pre-Trade Risk Gauges Strip */}
      <div
        id="risk-var-envelope"
        className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50"
      >
        {/* VaR 99% */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-400">99% Parametric VaR (1-Day)</span>
            <span
              className={`text-xs font-mono font-bold tabular-nums ${
                portfolioSnapshot.varUtilizationPct > 85
                  ? 'text-rose-400'
                  : portfolioSnapshot.varUtilizationPct > 65
                  ? 'text-blue-400'
                  : 'text-emerald-400'
              }`}
            >
              {varPct}% Cap
            </span>
          </div>

          <div className="text-lg font-bold font-mono text-slate-50 tabular-nums">
            ${Math.round(var99Current).toLocaleString()}{' '}
            <span className="text-xs text-slate-400 font-normal">
              / ${var99Limit.toLocaleString()}
            </span>
          </div>

          <div className="w-full h-2.5 flex items-center" role="progressbar" aria-label="VaR 99% Utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(parseFloat(varPct) || 0)}>
            <svg viewBox="0 0 100 6" className="w-full h-2 overflow-visible" aria-hidden="true">
              <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
              <rect
                x="0"
                y="0"
                width={Math.min(100, Math.max(2, parseFloat(varPct) || 0))}
                height="6"
                rx="3"
                fill={
                  portfolioSnapshot.varUtilizationPct > 85
                    ? 'var(--status-red)'
                    : portfolioSnapshot.varUtilizationPct > 65
                    ? 'var(--status-amber)'
                    : 'var(--status-green)'
                }
              />
              <line x1="85" y1="-1" x2="85" y2="7" stroke="var(--text-muted)" strokeWidth="0.9" strokeDasharray="1.5 1" />
            </svg>
          </div>

          <div className="text-[11px] text-[var(--text-muted)] font-mono flex justify-between tabular-nums">
            <span>
              Buffer: ${Math.max(0, Math.round(var99Limit - var99Current)).toLocaleString()}
            </span>
            <span>ES 99%: ${Math.round(portfolioSnapshot.expectedShortfall99Usd).toLocaleString()}</span>
          </div>
        </div>

        {/* Gross Leverage */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[var(--text-secondary)]">Gross Portfolio Leverage</span>
            <span className="text-xs font-mono font-bold text-[var(--accent-cyan)] tabular-nums">
              {leveragePct}%
            </span>
          </div>

          <div className="text-lg font-bold font-mono text-[var(--text-primary)] tabular-nums">
            {leverageCurrent.toFixed(2)}x{' '}
            <span className="text-xs text-[var(--text-muted)] font-normal">
              / {leverageMax.toFixed(1)}x Hard Cap
            </span>
          </div>

          <div className="w-full h-2.5 flex items-center" role="progressbar" aria-label="Gross Leverage Utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(parseFloat(leveragePct) || 0)}>
            <svg viewBox="0 0 100 6" className="w-full h-2 overflow-visible" aria-hidden="true">
              <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
              <rect
                x="0"
                y="0"
                width={Math.min(100, Math.max(2, parseFloat(leveragePct) || 0))}
                height="6"
                rx="3"
                fill={(parseFloat(leveragePct) || 0) > 85 ? 'var(--status-red)' : 'var(--accent-cyan)'}
              />
              <line x1="85" y1="-1" x2="85" y2="7" stroke="var(--text-muted)" strokeWidth="0.9" strokeDasharray="1.5 1" />
            </svg>
          </div>

          <div className="text-[11px] text-[var(--text-muted)] font-mono flex justify-between tabular-nums">
            <span>
              Margin Used: ${(portfolioSnapshot.marginUsedUsd / 1_000_000).toFixed(2)}M
            </span>
            <span>
              Free Margin: ${(portfolioSnapshot.freeMarginUsd / 1_000_000).toFixed(2)}M
            </span>
          </div>
        </div>

        {/* Daily Drawdown Hard Stop */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[var(--text-secondary)]">Daily Drawdown Stop</span>
            <span
              className={`text-xs font-mono font-bold ${
                portfolioSnapshot.dailyLossBreached
                  ? 'text-[var(--status-red)]'
                  : currentDailyLoss > dailyLossLimit * 0.6
                  ? 'text-[var(--status-amber)]'
                  : 'text-[var(--status-green)]'
              }`}
            >
              {portfolioSnapshot.dailyLossBreached ? 'BREACHED' : 'NOMINAL'}
            </span>
          </div>

          <div className="text-lg font-bold font-mono text-[var(--text-primary)] tabular-nums">
            ${currentDailyLoss.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
            <span className="text-xs text-[var(--text-muted)] font-normal">
              / ${dailyLossLimit.toLocaleString()} Max
            </span>
          </div>

          <div className="w-full h-2.5 flex items-center" role="progressbar" aria-label="Daily Drawdown Stop Utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(parseFloat(dailyLossPct) || 0)}>
            <svg viewBox="0 0 100 6" className="w-full h-2 overflow-visible" aria-hidden="true">
              <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
              <rect
                x="0"
                y="0"
                width={Math.min(100, Math.max(3, parseFloat(dailyLossPct) || 0))}
                height="6"
                rx="3"
                fill={
                  portfolioSnapshot.dailyLossBreached
                    ? 'var(--status-red)'
                    : currentDailyLoss > dailyLossLimit * 0.6
                    ? 'var(--status-amber)'
                    : 'var(--status-green)'
                }
              />
              <line x1="60" y1="-1" x2="60" y2="7" stroke="var(--text-muted)" strokeWidth="0.9" strokeDasharray="1.5 1" />
            </svg>
          </div>

          <div className="text-[11px] text-[var(--text-muted)] font-mono flex justify-between tabular-nums">
            <span>
              Daily P&L:{' '}
              {dailyPnL >= 0
                ? `+$${dailyPnL.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`
                : `-$${Math.abs(dailyPnL).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}`}
            </span>
            <span>Stop Used: {dailyLossPct}%</span>
          </div>
        </div>
      </div>

      {/* Responsive D3 Hourly Bar & Cumulative P&L Progression */}
      <div id="risk-hourly-pnl" className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div className="flex items-center gap-2.5">
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Intraday Hourly Delta &amp; Cumulative P&amp;L Progression (D3)
              </h3>
              <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                Current:{' '}
                <span
                  className={
                    dailyPnL >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
                  }
                >
                  {dailyPnL >= 0 ? '+' : '-'}$
                  {Math.abs(dailyPnL).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                {' · '}
                Peak HWM:{' '}
                <span className="text-slate-200">
                  {peakIntradayPnL >= 0 ? '+' : '-'}$
                  {Math.abs(peakIntradayPnL).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                {' · '}
                Best Hour ({bestHour.hour}):{' '}
                <span className={bestHour.hourlyDelta >= 0 ? 'text-blue-300' : 'text-rose-400'}>
                  {bestHour.hourlyDelta >= 0 ? '+' : '-'}$
                  {Math.abs(bestHour.hourlyDelta).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                {' · '}
                Active Hour ({currentHourPoint?.hour ?? '00:00'}):{' '}
                <span
                  className={
                    (currentHourPoint?.hourlyDelta ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {(currentHourPoint?.hourlyDelta ?? 0) >= 0 ? '+' : '-'}$
                  {Math.abs(currentHourPoint?.hourlyDelta ?? 0).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToForensics && (
              <button
                type="button"
                onClick={onNavigateToForensics}
                className="px-3 py-1.5 rounded-lg atlas-glass-subnode text-blue-300 text-xs font-mono font-semibold whitespace-nowrap"
              >
                Inspect 7D PF01–PF16 Forensics
              </button>
            )}
            <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg text-xs font-mono">
              <button
                type="button"
                onClick={() => setPnlChartMode('DELTA')}
                className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  pnlChartMode === 'DELTA'
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Hourly Bars + Cumulative
              </button>
              <button
                type="button"
                onClick={() => setPnlChartMode('HWM')}
                className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  pnlChartMode === 'HWM'
                    ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Cumulative vs High-Water Mark
              </button>
            </div>
          </div>
        </div>

        <HourlyPnLD3Chart data={hourlyPnLSeries} mode={pnlChartMode} dailyPnL={dailyPnL} />

        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 flex-wrap gap-3">
          <div className="flex items-center flex-wrap gap-4">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-emerald-400" />
              <span>Cumulative Trend</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 bg-emerald-500/70 rounded-xs" />
              <span>Gain Hour Δ</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 bg-rose-500/75 rounded-xs" />
              <span>Loss Hour Δ</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 bg-blue-400 rounded-xs" />
              <span>Live Streaming Hour</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 border-t border-dashed border-sky-400" />
              <span>High-Water Mark</span>
            </span>
          </div>
          <span>D3 Dual-Scale Sync · Paper Portfolio Mark-to-Market</span>
        </div>

        {/* Hairline-separated Daily P&L Drag & Attribution Diagnostic */}
        <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2.5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs font-mono tabular-nums">
            <div>
              <span className="text-[11px] text-slate-500 block">Gross Trading P&amp;L (Ex-Fees)</span>
              <span
                className={`font-bold ${
                  pnlDiagnostic.grossTradingPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {pnlDiagnostic.grossTradingPnlUsd >= 0 ? '+' : '-'}$
                {Math.abs(pnlDiagnostic.grossTradingPnlUsd).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Cumulative Fee &amp; Slippage Drag</span>
              <span className="font-bold text-blue-400">
                -${pnlDiagnostic.totalFeesUsd.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                {pnlDiagnostic.fillsCount > 0 ? ` · ${pnlDiagnostic.avgSlippageBps} bps avg slip` : ''}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">HWM Drawdown Giveback</span>
              <span
                className={`font-bold ${
                  pnlDiagnostic.hwmGivebackUsd > 0 ? 'text-rose-400' : 'text-slate-300'
                }`}
              >
                -${pnlDiagnostic.hwmGivebackUsd.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                {' · '}
                {pnlDiagnostic.negativeHours}/{Math.max(1, pnlDiagnostic.totalHours)} loss hrs
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 block">Primary Position Drag</span>
              <span className="font-bold text-slate-200">
                {pnlDiagnostic.worstPosition
                  ? `${pnlDiagnostic.worstPosition.symbol} (${
                      pnlDiagnostic.worstPosition.unrealizedPnlUsd >= 0 ? '+' : '-'
                    }$${Math.abs(pnlDiagnostic.worstPosition.unrealizedPnlUsd).toLocaleString(
                      undefined,
                      { maximumFractionDigits: 0 }
                    )})`
                  : 'Flat Book ($0)'}
              </span>
            </div>
          </div>
          <p className="text-[11px] font-mono text-slate-400 leading-relaxed">
            Diagnostic: {pnlDiagnostic.driverSummary}
          </p>
        </div>
      </div>

      {/* Institutional Risk Heat Maps Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Heat Map 1 (6 cols): Cross-Asset Correlation Matrix */}
        <div className="lg:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Grid3X3 className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Cross-Asset Correlation Heat Map (30d Rolling)
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-400">ρ ∈ [-1.00, +1.00]</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-1 text-[11px] font-mono tabular-nums">
              <thead>
                <tr>
                  <th className="p-1 text-left text-slate-500 font-normal">Asset</th>
                  {CORRELATION_LABELS.map((label, cIdx) => (
                    <th
                      key={label}
                      className={`p-1 text-center font-semibold transition-colors ${
                        hoveredCorrCell?.col === cIdx ? 'text-blue-300' : 'text-slate-400'
                      }`}
                    >
                      {label.replace('/USD', '')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CORRELATION_LABELS.map((rowLabel, rIdx) => (
                  <tr key={rowLabel}>
                    <td
                      className={`pr-2 py-1 text-left font-semibold whitespace-nowrap transition-colors ${
                        hoveredCorrCell?.row === rIdx ? 'text-blue-300' : 'text-slate-300'
                      }`}
                    >
                      {rowLabel.replace('/USD', '')}
                    </td>
                    {liveCorrelationMatrix[rIdx].map((val, cIdx) => {
                      const isHovered =
                        hoveredCorrCell?.row === rIdx && hoveredCorrCell?.col === cIdx;
                      return (
                        <td
                          key={`${rIdx}-${cIdx}`}
                          onMouseEnter={() => setHoveredCorrCell({ row: rIdx, col: cIdx })}
                          onMouseLeave={() => setHoveredCorrCell(null)}
                          className={`py-1.5 px-1 text-center rounded border cursor-crosshair transition-transform ${getCorrelationCellStyle(
                            val,
                            rIdx === cIdx
                          )} ${isHovered ? 'ring-1 ring-blue-400 scale-[1.03]' : ''}`}
                        >
                          {val >= 0 && rIdx !== cIdx ? `+${val.toFixed(2)}` : val.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between text-[11px] font-mono text-slate-400 flex-wrap gap-2">
            {hoveredCorrCell ? (
              <span className="text-blue-300">
                {CORRELATION_LABELS[hoveredCorrCell.row]} ×{' '}
                {CORRELATION_LABELS[hoveredCorrCell.col]} · ρ ={' '}
                {liveCorrelationMatrix[hoveredCorrCell.row][hoveredCorrCell.col].toFixed(2)} ·{' '}
                {hoveredCorrCell.row === hoveredCorrCell.col
                  ? 'Identity Pair'
                  : liveCorrelationMatrix[hoveredCorrCell.row][hoveredCorrCell.col] >= 0.7
                  ? 'High Co-Movement Concentration'
                  : liveCorrelationMatrix[hoveredCorrCell.row][hoveredCorrCell.col] < 0
                  ? 'Natural Portfolio Hedge'
                  : 'Low Dispersion Diversification'}
              </span>
            ) : (
              <span>Hover any matrix cell to inspect pairwise correlation & hedge offset</span>
            )}
            <div className="flex items-center gap-2 text-[10px]">
              <span className="text-rose-300">-0.30 Hedge</span>
              <span>·</span>
              <span className="text-slate-400">0.00 Neutral</span>
              <span>·</span>
              <span className="text-emerald-300">+0.90 Coupled</span>
            </div>
          </div>
        </div>

        {/* Heat Map 2 (6 cols): Strategy Book × Asset Class Risk & P&L Intensity */}
        <div className="lg:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Desk × Asset Risk & P&L Heat Map
              </h3>
            </div>

            <div className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-lg text-[11px] font-mono">
              {([
                { id: 'PNL', label: 'Live P&L' },
                { id: 'VAR', label: 'VaR Share' },
                { id: 'LEVERAGE', label: 'Leverage' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRiskHeatMetric(tab.id)}
                  className={`px-2 py-0.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    riskHeatMetric === tab.id
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-1 text-[11px] font-mono tabular-nums">
              <thead>
                <tr>
                  <th className="p-1 text-left text-slate-500 font-normal">Desk Book</th>
                  {assetClassCols.map((col, cIdx) => (
                    <th
                      key={col}
                      className={`p-1 text-center font-semibold transition-colors ${
                        hoveredRiskCell?.col === cIdx ? 'text-blue-300' : 'text-slate-400'
                      }`}
                    >
                      {col === 'Commodities' ? 'Cmdty' : col === 'Prediction' ? 'Pred' : col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {riskHeatMatrix.map((rowCells, rIdx) => (
                  <tr key={strategyBooks[rIdx]}>
                    <td
                      className={`pr-2 py-1 text-left font-semibold whitespace-nowrap transition-colors ${
                        hoveredRiskCell?.row === rIdx ? 'text-blue-300' : 'text-slate-300'
                      }`}
                    >
                      {strategyBooks[rIdx]}
                    </td>
                    {rowCells.map((cell, cIdx) => {
                      const isHovered =
                        hoveredRiskCell?.row === rIdx && hoveredRiskCell?.col === cIdx;
                      let displayText = '—';
                      if (cell.weight > 0) {
                        if (riskHeatMetric === 'PNL') {
                          displayText = `${cell.pnlValue >= 0 ? '+' : '-'}$${Math.abs(
                            cell.pnlValue
                          ).toLocaleString()}`;
                        } else if (riskHeatMetric === 'VAR') {
                          displayText = `$${(cell.varShareUsd / 1000).toFixed(1)}k`;
                        } else {
                          displayText = `${cell.leverageVal.toFixed(1)}x`;
                        }
                      }

                      return (
                        <td
                          key={`${rIdx}-${cIdx}`}
                          onMouseEnter={() => setHoveredRiskCell({ row: rIdx, col: cIdx })}
                          onMouseLeave={() => setHoveredRiskCell(null)}
                          className={`py-2 px-1 text-center rounded border cursor-crosshair transition-transform ${getRiskHeatCellStyle(
                            cell
                          )} ${isHovered ? 'ring-1 ring-blue-400 scale-[1.03]' : ''}`}
                        >
                          {displayText}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between text-[11px] font-mono text-slate-400 flex-wrap gap-2">
            {hoveredRiskCell
              ? (() => {
                  const c = riskHeatMatrix[hoveredRiskCell.row][hoveredRiskCell.col];
                  return c.weight === 0 ? (
                    <span className="text-slate-400">
                      {c.book} × {c.assetClass} · No active capital allocation
                    </span>
                  ) : (
                    <span className="text-blue-300">
                      {c.book} × {c.assetClass} · P&L: {c.pnlValue >= 0 ? '+' : '-'}$
                      {Math.abs(c.pnlValue).toLocaleString()} · VaR: $
                      {c.varShareUsd.toLocaleString()} · Lev: {c.leverageVal.toFixed(2)}x
                    </span>
                  );
                })()
              : 'Hover any desk allocation cell to inspect live P&L, VaR share, and leverage'}
            <span className="text-[10px] text-slate-500">Live Tick Attribution</span>
          </div>
        </div>
      </div>

      {/* Live Paper Portfolio Exposure & Server Tail Stress Runner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (6 cols): Live Asset Class Exposure Breakdown */}
        <div className="lg:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div className="flex items-center gap-2">
              <PieChart className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Live Paper Asset Class Exposure
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              Gross Notional: $
              {(portfolioSnapshot.grossNotionalUsd / 1_000_000).toFixed(2)}M
            </span>
          </div>

          {portfolioSnapshot.exposuresByClass.length === 0 ? (
            <div className="py-6 text-center text-xs font-mono text-slate-400">
              All paper positions are currently flat. Submit a paper trade in Execution Desk to build exposure.
            </div>
          ) : (
            <div className="space-y-3 text-xs font-mono">
              {portfolioSnapshot.exposuresByClass.map((item) => (
                <div key={item.category} className="space-y-1">
                  <div className="flex justify-between text-slate-300 tabular-nums">
                    <span>{item.category}</span>
                    <span className="font-bold">
                      {item.sharePct}% · ${Math.round(item.grossNotionalUsd).toLocaleString()}{' '}
                      <span
                        className={
                          item.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }
                      >
                        ({item.unrealizedPnlUsd >= 0 ? '+' : '-'}$
                        {Math.abs(Math.round(item.unrealizedPnlUsd)).toLocaleString()})
                      </span>
                    </span>
                  </div>
                  <svg viewBox="0 0 100 6" className="w-full h-1.5 overflow-visible" aria-hidden="true">
                    <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                    <rect
                      x="0"
                      y="0"
                      width={Math.min(100, Math.max(2, item.sharePct))}
                      height="6"
                      rx="3"
                      fill={
                        item.category === 'Forex'
                          ? 'var(--accent-blue)'
                          : item.category === 'Equities'
                          ? 'var(--status-green)'
                          : item.category === 'Commodities'
                          ? 'var(--brand-gold)'
                          : 'var(--accent-cyan)'
                      }
                    />
                  </svg>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column (6 cols): Live Book Metrics & Server Stress Test */}
        <div className="lg:col-span-6 p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-slate-100">
                Paper Capital &amp; Tail Stress Simulator
              </h3>
            </div>
            <span className="text-xs font-mono text-emerald-400">{netExposureBias}</span>
          </div>

          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-3">
              <span className="text-slate-500 block">Net Exposure ($)</span>
              <span className="text-sm font-bold text-slate-100">
                {portfolioSnapshot.netNotionalUsd >= 0 ? '+' : '-'}$
                {Math.abs(Math.round(portfolioSnapshot.netNotionalUsd)).toLocaleString()}
              </span>
              <span className="text-[10px] text-slate-400 block">
                Cash: ${Math.round(portfolioSnapshot.cashBalanceUsd).toLocaleString()}
              </span>
            </div>
            <div className="p-3">
              <span className="text-slate-500 block">Unrealized P&amp;L</span>
              <span
                className={`text-sm font-bold ${
                  portfolioSnapshot.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {portfolioSnapshot.unrealizedPnlUsd >= 0 ? '+' : '-'}$
                {Math.abs(portfolioSnapshot.unrealizedPnlUsd).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
              <span className="text-[10px] text-slate-400 block">Live mark-to-market</span>
            </div>
            <div className="p-3">
              <span className="text-slate-500 block">Realized P&amp;L</span>
              <span
                className={`text-sm font-bold ${
                  portfolioSnapshot.realizedPnlUsd >= 0 ? 'text-blue-300' : 'text-rose-400'
                }`}
              >
                {portfolioSnapshot.realizedPnlUsd >= 0 ? '+' : '-'}$
                {Math.abs(portfolioSnapshot.realizedPnlUsd).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
              <span className="text-[10px] text-slate-400 block">Closed lots attribution</span>
            </div>
            <div className="p-3">
              <span className="text-slate-500 block">Total Fees Paid</span>
              <span className="text-sm font-bold text-blue-400">
                -${portfolioSnapshot.totalFeesUsd.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
              <span className="text-[10px] text-slate-400 block">Maker &amp; taker commissions</span>
            </div>
          </div>

          {/* Server Stress Test Runner */}
          <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2.5 text-xs font-mono">
            <span className="text-slate-400 block">
              Run Tail Stress Shock Against Live Paper Positions:
            </span>
            <div className="flex flex-wrap gap-2">
              {([
                { id: 'CRYPTO_CRASH_15', label: '-15% Crypto Crash' },
                { id: 'RATE_SHOCK_50BPS', label: '+50 bps Rate Shock' },
                { id: 'VOL_SURGE_40', label: '+40% Vol Surge' },
                { id: 'LIQUIDITY_CRISIS', label: 'Liquidity Freeze' },
              ] as const).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => void handleRunStress(sc.id)}
                  disabled={runningStressId === sc.id}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                    stressResult?.scenarioId === sc.id
                      ? 'atlas-nav-active text-blue-200 font-semibold'
                      : 'atlas-glass-subnode text-slate-300'
                  }`}
                >
                  {runningStressId === sc.id ? 'Simulating...' : sc.label}
                </button>
              ))}
            </div>

            {stressResult && (
              <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2 text-[11px] tabular-nums">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-bold text-slate-100">{stressResult.label}</span>
                  <span
                    className={`font-bold ${
                      stressResult.estimatedPnlImpactUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    Impact: {stressResult.estimatedPnlImpactUsd >= 0 ? '+' : '-'}$
                    {Math.abs(stressResult.estimatedPnlImpactUsd).toLocaleString(undefined, {
                      maximumFractionDigits: 0,
                    })}
                  </span>
                </div>
                <p className="text-slate-400 leading-relaxed">{stressResult.description}</p>
                <div className="flex items-center justify-between flex-wrap gap-2 text-slate-300">
                  <span>
                    Post-Shock Equity: $
                    {Math.round(stressResult.postShockEquityUsd).toLocaleString()}
                  </span>
                  <span>
                    Stressed VaR 99%: ${Math.round(stressResult.postShockVar99Usd).toLocaleString()}
                  </span>
                </div>
                {(stressResult.breachesDailyStop || stressResult.breachesVarLimit) && (
                  <div className="flex items-center gap-1.5 text-blue-300 pt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Breach warning:{' '}
                      {[
                        stressResult.breachesDailyStop ? 'Daily Loss Stop' : null,
                        stressResult.breachesVarLimit ? '99% VaR Cap' : null,
                      ]
                        .filter(Boolean)
                        .join(' & ')}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pillar VI: Asset-Class Capital Allocation, Correlated Exposure & Guardian Promotion Queue */}
      <div id="risk-pillars">
        <RiskGuardianPillarsPanel />
      </div>

      {/* RG-04 11-Category Global Economic Event Calendar & RG-08 8-Decision Risk Taxonomy */}
      <div id="risk-event-calendar">
        <EconomicCalendarPanel
          killSwitchActive={killSwitchActive}
          dailyLossBreached={portfolioSnapshot.dailyLossBreached}
          authCount={authHistory.length}
          rejectionCount={rejHistory.length}
          onToggleKillSwitch={onToggleKillSwitch}
          onNavigateToExecution={onNavigateToExecution}
          onRefreshAudit={() => void fetchAuthorizations()}
        />
      </div>

      {/* Order Authorization Tokens, Rejections & Outbox Ledger */}
      <div id="risk-auth-grants" className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-bold text-slate-100">
              Order Authorization Tokens, Rejections &amp; Outbox Audit
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void fetchAuthorizations()}
            disabled={loadingAuthAudit}
            className="px-3 py-1.5 text-xs font-mono rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 text-blue-400 ${loadingAuthAudit ? 'animate-spin' : ''}`} />
            <span>Refresh Audit</span>
          </button>
        </div>

        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
          <div className="p-3.5 space-y-2">
            <div className="text-slate-200 font-bold pb-1.5 border-b border-slate-300/70 dark:border-slate-700/60">
              RISK_AUTHORIZATIONS ({authHistory.length})
            </div>
            {authHistory.length === 0 ? (
              <div className="text-slate-500 text-[11px] py-2">No single-use authorization tokens issued yet.</div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-48 overflow-y-auto">
                {authHistory.slice(0, 8).map((tok) => (
                  <div key={tok.authorizationId} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-blue-300 font-semibold">{tok.authorizationId}</span>
                      <span className={tok.consumed ? 'text-slate-400' : 'text-emerald-400'}>
                        {tok.consumed ? 'CONSUMED' : 'ACTIVE'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {tok.side} {tok.quantity} {tok.symbol} (${tok.notionalUsd.toLocaleString()})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3.5 space-y-2">
            <div className="text-slate-200 font-bold pb-1.5 border-b border-slate-300/70 dark:border-slate-700/60">
              RISK_REJECTIONS ({rejHistory.length})
            </div>
            {rejHistory.length === 0 ? (
              <div className="text-slate-500 text-[11px] py-2">No risk gate rejections recorded in current session.</div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-48 overflow-y-auto">
                {rejHistory.slice(0, 8).map((rej) => (
                  <div key={rej.rejectionId} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-rose-400 font-semibold">{rej.failedStep}</span>
                      <span className="text-slate-400">{rej.symbol}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 leading-snug mt-0.5">{rej.reason}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3.5 space-y-2">
            <div className="text-slate-200 font-bold pb-1.5 border-b border-slate-300/70 dark:border-slate-700/60">
              OUTBOX_EVENTS ({outboxHistory.length})
            </div>
            {outboxHistory.length === 0 ? (
              <div className="text-slate-500 text-[11px] py-2">No outbox events recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 max-h-48 overflow-y-auto">
                {outboxHistory.slice(0, 8).map((ev) => (
                  <div key={ev.outboxId} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-emerald-400 font-semibold">{ev.eventType}</span>
                      <span className="text-slate-500">{ev.status}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {ev.aggregateType} · {ev.aggregateId}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
        </div>
      )}
    </div>
  );
};
