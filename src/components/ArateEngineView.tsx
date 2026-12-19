import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Candle,
  MarketAsset,
  Order,
  OrderBookEntry,
  TradeTick,
} from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type { MarketTimeframe } from '../domain/marketInfrastructure';
import type { MarketStateSnapshot } from '../domain/arateEngine';
import type {
  AdaptiveArbitrationDecision,
  ConceptEvaluation,
  IntermarketSummary,
} from '../domain/adaptiveIntelligence';
import type {
  StrategyEvaluationTrace,
  TradeCandidate,
} from '../domain/strategyOrchestrator';
import type {
  AuthorizationCheckStepResult,
  ShortLivedAuthorizationToken,
} from '../domain/riskAuthorization';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../domain/paperTradingEngine';
import type { InvestigationRequest } from '../domain/architectureGovernanceContracts';
import { MasterChartRegistry } from './charts/MasterChartRegistry';
import { ArateCommandHeader, type ArateTabMeta } from './arate/ArateCommandHeader';
import { ArateTelemetryStrip } from './arate/ArateTelemetryStrip';
import { ArateOverviewCockpit } from './arate/ArateOverviewCockpit';
import type { ArateStageMeta } from './arate/ArateNineStageBar';

interface ArateEngineViewProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  killSwitchActive: boolean;
  onOrderSubmitted: (
    order: Order,
    idempotencyKey?: string,
    portfolio?: {
      positions: PaperPosition[];
      workingOrders: Order[];
      fills: PaperFillRecord[];
      snapshot: PortfolioRiskSnapshot;
      limits: PaperRiskLimits;
    },
    realizedPnlDeltaUsd?: number
  ) => void;
  onNavigateToExecution: () => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
  candles?: Candle[];
  orderBook?: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  recentTrades?: TradeTick[];
  streamStatus?: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  initialSnapshot?: MarketStateSnapshot | null;
  initialCandidates?: TradeCandidate[];
  initialTraces?: StrategyEvaluationTrace[];
  initialArbitration?: AdaptiveArbitrationDecision | null;
  initialConcepts?: ConceptEvaluation[];
  initialIntermarket?: IntermarketSummary | null;
}

type ArateViewTab =
  | 'OVERVIEW'
  | 'MARKET_STATE'
  | 'PIPELINE_9'
  | 'INDICATORS'
  | 'TREND_REGIME'
  | 'STRUCTURE'
  | 'LIQUIDITY_FLOW'
  | 'AUCTION_PROFILE'
  | 'STRATEGY_ORCHESTRATOR'
  | 'ARBITRATION'
  | 'CANDIDATES'
  | 'RISK_AUTH'
  | 'EXECUTION_MONITOR'
  | 'ADAPTIVE_LAB'
  | 'FORENSICS'
  | 'CONCEPTS'
  | 'INTERMARKET';

const ARATE_TABS: Array<ArateTabMeta & { id: ArateViewTab }> = [
  { id: 'OVERVIEW', label: 'Overview', group: 'CORE' },
  { id: 'MARKET_STATE', label: 'Market State', group: 'CORE' },
  { id: 'PIPELINE_9', label: 'Event Pipeline', group: 'CORE' },
  { id: 'INDICATORS', label: 'Indicators', group: 'SIGNALS' },
  { id: 'TREND_REGIME', label: 'Trend & Regime', group: 'SIGNALS' },
  { id: 'STRUCTURE', label: 'Structure', group: 'SIGNALS' },
  { id: 'LIQUIDITY_FLOW', label: 'Liquidity & Flow', group: 'SIGNALS' },
  { id: 'AUCTION_PROFILE', label: 'Auction Profile', group: 'SIGNALS' },
  { id: 'STRATEGY_ORCHESTRATOR', label: 'Strategy Orch.', group: 'EXECUTION' },
  { id: 'ARBITRATION', label: 'Arbitration', group: 'EXECUTION' },
  { id: 'CANDIDATES', label: 'Candidates', group: 'EXECUTION' },
  { id: 'RISK_AUTH', label: 'Risk Auth', group: 'EXECUTION' },
  { id: 'EXECUTION_MONITOR', label: 'Execution FSM', group: 'EXECUTION' },
  { id: 'ADAPTIVE_LAB', label: 'Adaptive Lab', group: 'VALIDATION' },
  { id: 'FORENSICS', label: 'Forensics', group: 'VALIDATION' },
  { id: 'CONCEPTS', label: 'Concepts', group: 'VALIDATION' },
  { id: 'INTERMARKET', label: 'Intermarket', group: 'VALIDATION' },
];

const ARATE_NINE_STAGES: ArateStageMeta[] = [
  {
    stageNum: 1,
    label: 'Validate & Normalize',
    formulaSummary: 'Canonical bid/ask/last/seq integrity check and decimal quantization.',
    guardrail: 'Rejects negative prices, NaN ticks, or inverted quotes (bid > ask).',
  },
  {
    stageNum: 2,
    label: 'Freshness Gate',
    formulaSummary: 'Evaluates tick age vs max staleness & spread bps ceiling.',
    guardrail: 'Fail-closed QUARANTINE: sets noNewEntry=true when stale or spread blows out.',
  },
  {
    stageNum: 3,
    label: 'Incremental Indicators',
    formulaSummary: 'Causal EMA(9/21), RSI(14), ATR(14), ADX(14), VWAP, MACD, Rolling Regression.',
    guardrail: 'O(1) causal step matched against batch reference with zero future lookahead.',
  },
  {
    stageNum: 4,
    label: 'Trend & Momentum',
    formulaSummary: 'Slope bps, persistence ratio, acceleration bps, exhaustion detection.',
    guardrail: 'Distinguishes ACCELERATING vs EXHAUSTION_RISK.',
  },
  {
    stageNum: 5,
    label: 'Regime Hysteresis',
    formulaSummary: 'HMM 3-state vol filter + Kaufman ER + multi-bar confirmation hysteresis.',
    guardrail: 'Prevents single-bar whipsaw switching between TREND / MEAN_REVERT / CHOP.',
  },
  {
    stageNum: 6,
    label: 'Liquidity & Order Flow',
    formulaSummary: 'Cumulative Volume Delta (CVD), OFI %, absorption, sweep & trap checks.',
    guardrail: 'Anti-auto-reversal: CVD/sweep never reverses position without Risk Guardian + structure reclaim.',
  },
  {
    stageNum: 7,
    label: 'Auction Profile',
    formulaSummary: 'Volume Profile POC, VAH, VAL, HVN/LVN zones, auction acceptance.',
    guardrail: 'Labels provisional POC explicitly from rolling closed-bar distribution.',
  },
  {
    stageNum: 8,
    label: 'Market Structure',
    formulaSummary: 'Causal Swing Pivots (i + R <= LastClosedBar), BOS/CHoCH, FVG, OB/IFC.',
    guardrail: 'Zero future candle lookahead guaranteed by causal pivot theorem.',
  },
  {
    stageNum: 9,
    label: 'Strategy Context Aggregation',
    formulaSummary: 'Packages deterministic StrategyContext into Strategy Orchestrator & Arbitration.',
    guardrail: 'Zero LLM calls on ARATE hot-path; pure typed snapshot handoff.',
  },
];

const ORDER_FSM_12_STATES = [
  'DRAFT',
  'VALIDATED',
  'AUTHORIZED',
  'SUBMITTING',
  'ACKNOWLEDGED',
  'WORKING',
  'PARTIALLY_FILLED',
  'CANCEL_PENDING',
  'FILLED',
  'CANCELLED',
  'REJECTED',
  'UNKNOWN_PENDING_RECONCILIATION',
] as const;

const CANONICAL_10_REGIME_TAXONOMY = [
  { id: 'TRENDING_UP_CLEAN', mapped: 'TRENDING_UP', note: 'Low friction directional expansion up' },
  { id: 'TRENDING_UP_EXTENDED', mapped: 'TRENDING_UP', note: 'High velocity exhaustion watch' },
  { id: 'TRENDING_DOWN_CLEAN', mapped: 'TRENDING_DOWN', note: 'Sustained bearish distribution' },
  { id: 'TRENDING_DOWN_PANIC', mapped: 'TRENDING_DOWN', note: 'Shock vol downside cascade' },
  { id: 'MEAN_REVERTING_RANGE', mapped: 'MEAN_REVERTING', note: 'Balanced auction rotation inside VA' },
  { id: 'COMPRESSION_COIL', mapped: 'MEAN_REVERTING', note: 'Low ATR squeeze prior to breakout' },
  { id: 'HIGH_VOL_CHOP', mapped: 'HIGH_VOL_CHOP', note: 'Whipsaw expansion — throttle aggressive entries' },
  { id: 'EVENT_SHOCK', mapped: 'HIGH_VOL_CHOP', note: 'Macro / spread shock guard engaged' },
  { id: 'LIQUIDITY_VOID', mapped: 'LIQUIDITY_VOID', note: 'Thin book / gap displacement' },
  { id: 'BLOCKED_SESSION', mapped: 'LIQUIDITY_VOID', note: 'Quarantined or outside permitted session window' },
];

type StrategyFilter = 'ALL' | 'EMITTED' | 'ABSTAINED' | 'BLOCKED' | 'FAILED' | 'UNVERIFIED';
type ForensicsSubTab = 'SIGNAL' | 'REGIME' | 'STRUCTURE' | 'ORDERFLOW' | 'CANDIDATE' | 'EXECUTION';
type ConceptStageFilter = 'ALL' | 'VALIDATED' | 'CANDIDATE' | 'DISCOVERED';

export const ArateEngineView: React.FC<ArateEngineViewProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  killSwitchActive,
  onOrderSubmitted,
  onNavigateToExecution,
  onOpenInvestigation,
  subViewTrigger = null,
  candles = [],
  orderBook,
  recentTrades,
  streamStatus = 'CONNECTED',
  initialSnapshot = null,
  initialCandidates = [],
  initialTraces = [],
  initialArbitration = null,
  initialConcepts = [],
  initialIntermarket = null,
}) => {
  const { sessionVersion } = useAuth();
  const [activeView, setActiveView] = useState<ArateViewTab>('OVERVIEW');

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (!key) return;
    if (key === 'SMC_STRUCTURE') setActiveView('STRUCTURE');
    else if (key === 'SOI_IBFI') setActiveView('LIQUIDITY_FLOW');
    else if (ARATE_TABS.some((t) => t.id === key)) {
      setActiveView(key as ArateViewTab);
    }
  }, [subViewTrigger]);

  const [selectedStageNum, setSelectedStageNum] = useState<number>(1);
  const [strategyFilter, setStrategyFilter] = useState<StrategyFilter>('ALL');
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [forensicsSubTab, setForensicsSubTab] = useState<ForensicsSubTab>('SIGNAL');
  const [conceptFilter, setConceptFilter] = useState<ConceptStageFilter>('ALL');
  const [copiedForensics, setCopiedForensics] = useState<boolean>(false);

  const [timeframe, setTimeframe] = useState<MarketTimeframe>('15M');
  const [autoRefreshSec, setAutoRefreshSec] = useState<0 | 5 | 15>(0);
  const [snapshot, setSnapshot] = useState<MarketStateSnapshot | null>(initialSnapshot);
  const [candidates, setCandidates] = useState<TradeCandidate[]>(initialCandidates);
  const [traces, setTraces] = useState<StrategyEvaluationTrace[]>(initialTraces);
  const [arbitration, setArbitration] = useState<AdaptiveArbitrationDecision | null>(
    initialArbitration
  );
  const [concepts, setConcepts] = useState<ConceptEvaluation[]>(initialConcepts);
  const [intermarket, setIntermarket] = useState<IntermarketSummary | null>(initialIntermarket);
  const [loading, setLoading] = useState<boolean>(false);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedCandidate, setSelectedCandidate] = useState<TradeCandidate | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authSteps, setAuthSteps] = useState<AuthorizationCheckStepResult[]>([]);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<ShortLivedAuthorizationToken | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState<boolean>(false);
  const [submittedOrderId, setSubmittedOrderId] = useState<string | null>(null);
  const activeFetchSeqRef = useRef<number>(0);

  useEffect(() => {
    setSelectedCandidate(null);
    setAuthSteps([]);
    setAuthReason(null);
    setAuthToken(null);
    setSubmittedOrderId(null);
  }, [selectedAsset.symbol, timeframe]);

  const fetchArateSnapshot = useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++activeFetchSeqRef.current;
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await authorizedFetch(
          `/api/realtime/arate?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}`,
          signal ? { signal } : {}
        );
        const data = await safeParseJson(res);
        if (seq !== activeFetchSeqRef.current) return;
        if (!res.ok || !data.success) {
          throw new Error(data.reason || data.error || 'Unable to fetch ARATE snapshot');
        }
        setSnapshot(data.snapshot as MarketStateSnapshot);
        setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
        setTraces(Array.isArray(data.traces) ? data.traces : []);
        setArbitration((data.arbitration as AdaptiveArbitrationDecision) ?? null);
        setConcepts(Array.isArray(data.concepts) ? data.concepts : []);
        setIntermarket((data.intermarket as IntermarketSummary) ?? null);
      } catch (err) {
        if (signal?.aborted || seq !== activeFetchSeqRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : 'ARATE snapshot fetch failed');
      } finally {
        if (seq === activeFetchSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [selectedAsset.symbol, timeframe, sessionVersion]
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchArateSnapshot(controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchArateSnapshot]);

  useEffect(() => {
    if (autoRefreshSec === 0) return;
    const id = window.setInterval(() => {
      void fetchArateSnapshot();
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSec, fetchArateSnapshot]);

  const handleEvaluateCandidates = async () => {
    setEvaluating(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/strategy/evaluate-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          timeframe,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(
          data.reason ||
            data.error ||
            'Strategy orchestrator requires authenticated Analyst/Trader/Owner role'
        );
      }
      setSnapshot(data.snapshot as MarketStateSnapshot);
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      setTraces(Array.isArray(data.traces) ? data.traces : []);
      setArbitration((data.arbitration as AdaptiveArbitrationDecision) ?? null);
      setConcepts(Array.isArray(data.concepts) ? data.concepts : []);
      setIntermarket((data.intermarket as IntermarketSummary) ?? null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Strategy evaluation failed');
    } finally {
      setEvaluating(false);
    }
  };

  const handleAuthorizeCandidate = async (candidate: TradeCandidate) => {
    setSelectedCandidate(candidate);
    setActiveView('RISK_AUTH');
    setAuthLoading(true);
    setAuthSteps([]);
    setAuthReason(null);
    setAuthToken(null);
    setSubmittedOrderId(null);
    setErrorMsg(null);

    const entryPx = candidate.entryPrice ? Number(candidate.entryPrice) : selectedAsset.price;
    const stopPx = Number(candidate.stopPrice);
    const defaultQty = Number((25000 / Math.max(1, entryPx)).toFixed(4));

    try {
      const res = await authorizedFetch('/api/risk/authorize-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedAsset.symbol,
          side: candidate.side,
          orderType: candidate.entryType,
          quantity: defaultQty,
          price: entryPx,
          stopPrice: Number.isFinite(stopPx) ? stopPx : undefined,
          candidate,
        }),
      });
      const data = await safeParseJson(res);
      if (Array.isArray(data.steps)) {
        setAuthSteps(data.steps as AuthorizationCheckStepResult[]);
      }
      setAuthReason(data.reason || null);
      if (data.authorized && data.authorization) {
        setAuthToken(data.authorization as ShortLivedAuthorizationToken);
      } else if (!res.ok && res.status !== 422) {
        setErrorMsg(data.reason || data.error || 'Risk authorization rejected');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Risk authorization request failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSubmitAuthorizedOrder = async () => {
    if (!authToken || authToken.consumed || !selectedCandidate) return;
    setSubmittingOrder(true);
    setErrorMsg(null);
    const idempotencyKey = `IDEM-ARATE-${authToken.authorizationId}`;
    try {
      const res = await authorizedFetch('/api/paper/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({
          symbol: authToken.symbol,
          side: authToken.side,
          type: selectedCandidate.entryType,
          quantity: authToken.quantity,
          price: authToken.price,
          executionMode: 'ASSISTED',
          authorizationId: authToken.authorizationId,
          strategyId: selectedCandidate.strategyId,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || 'Authorized order submission rejected');
      }
      const resolvedOrderId =
        typeof data.orderId === 'string'
          ? data.orderId
          : (data.workingOrder as Order | undefined)?.id ?? 'SUBMITTED';
      setAuthToken({ ...authToken, consumed: true, consumedAtIso: new Date().toISOString() });
      setSubmittedOrderId(resolvedOrderId);
      const dispatchedOrder: Order = (data.workingOrder as Order | undefined) ?? {
        id: resolvedOrderId,
        symbol: authToken.symbol,
        side: authToken.side,
        type: selectedCandidate.entryType,
        quantity: authToken.quantity,
        price: authToken.price,
        executedPrice: data.fillDetails?.executedPrice ?? authToken.price,
        notional: Number((authToken.quantity * authToken.price).toFixed(2)),
        status: data.workingOrder ? 'NEW' : 'FILLED',
        venue: 'ATLAS_PAPER',
        executionMode: 'ASSISTED',
        timestamp: new Date().toLocaleTimeString(),
        feeBps: 2,
      };
      onOrderSubmitted(
        dispatchedOrder,
        idempotencyKey,
        data.portfolio,
        data.fillDetails?.realizedPnlDeltaUsd
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Order submission failed');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleExportSnapshot = () => {
    if (!snapshot) return;
    const payload = {
      exportedAtIso: new Date().toISOString(),
      symbol: selectedAsset.symbol,
      timeframe,
      liveTradingHardLocked: true,
      snapshot,
      candidates,
      traces,
      arbitration,
      concepts,
      intermarket,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `arate-snapshot-${selectedAsset.symbol.replace('/', '-')}-${timeframe}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const completedStages = new Set(snapshot?.pipelineStagesCompleted ?? []);

  const classifiedTraces = useMemo(() => {
    return traces.map((tr) => {
      const outcome: Exclude<StrategyFilter, 'ALL'> = tr.candidate
        ? 'EMITTED'
        : tr.eligible
        ? 'ABSTAINED'
        : 'BLOCKED';
      return { ...tr, outcome };
    });
  }, [traces]);

  const filteredTraces = useMemo(() => {
    if (strategyFilter === 'ALL') return classifiedTraces;
    return classifiedTraces.filter((tr) => tr.outcome === strategyFilter);
  }, [classifiedTraces, strategyFilter]);

  const selectedTrace = useMemo(() => {
    return (
      classifiedTraces.find((t) => t.strategyId === selectedTraceId) ??
      classifiedTraces[0] ??
      null
    );
  }, [classifiedTraces, selectedTraceId]);

  const filteredConcepts = useMemo(() => {
    if (conceptFilter === 'ALL') return concepts;
    return concepts.filter((c) => c.lifecycleStage === conceptFilter);
  }, [concepts, conceptFilter]);

  const activeStageMeta =
    ARATE_NINE_STAGES.find((s) => s.stageNum === selectedStageNum) ?? ARATE_NINE_STAGES[0];

  const forensicsPayload = useMemo(() => {
    if (!snapshot) return {};
    return forensicsSubTab === 'SIGNAL'
      ? snapshot.indicators
      : forensicsSubTab === 'REGIME'
      ? snapshot.regime
      : forensicsSubTab === 'STRUCTURE'
      ? snapshot.structure
      : forensicsSubTab === 'ORDERFLOW'
      ? snapshot.liquidityOrderFlow.volumeProfile
      : forensicsSubTab === 'CANDIDATE'
      ? candidates
      : { authToken, submittedOrderId, liveTradingLocked: true };
  }, [snapshot, forensicsSubTab, candidates, authToken, submittedOrderId]);

  const handleCopyForensics = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(forensicsPayload, null, 2));
      setCopiedForensics(true);
      window.setTimeout(() => setCopiedForensics(false), 1800);
    } catch {
      setCopiedForensics(false);
    }
  };

  const renderRiskAuthSection = () => (
    <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
      <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            9-Step Independent Order Authorization Gate (L0 Paper · Hard-Locked Live)
          </h3>
        </div>
        {authToken && (
          <span
            className={`text-xs font-mono font-bold tabular-nums ${
              authToken.consumed
                ? 'text-slate-500 dark:text-slate-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {authToken.consumed ? 'TOKEN CONSUMED' : `TOKEN TTL ${authToken.ttlSec}s`}
          </span>
        )}
      </div>

      {authLoading ? (
        <div className="p-6 text-center rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-xs font-mono text-slate-600 dark:text-slate-400">
          Evaluating 9-Step Independent Risk Guardian Gate...
        </div>
      ) : authSteps.length === 0 ? (
        <div className="p-5 text-center rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-xs font-mono text-slate-600 dark:text-slate-400">
          Select any TradeCandidate and click &ldquo;Run 9-Step Risk Auth&rdquo; to evaluate sequential risk gates and mint a single-use Execution Gateway token.
        </div>
      ) : (
        <div className="space-y-3 text-xs font-mono">
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
            {authSteps.map((step) => (
              <div
                key={step.stepId}
                className={`p-2.5 flex items-start gap-2 ${
                  step.passed ? '' : 'bg-rose-500/12 text-rose-900 dark:text-rose-200'
                }`}
              >
                {step.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {step.stepNumber}. {step.label}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                    {step.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {authReason && (
            <div
              className={`p-2.5 rounded-lg border text-[11px] ${
                authToken
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-500/12 border-rose-500/40 text-rose-800 dark:text-rose-300'
              }`}
            >
              {authReason}
            </div>
          )}

          {authToken && (
            <div className="p-3 border border-blue-500/25 bg-slate-500/[0.04] rounded-lg space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-blue-700 dark:text-blue-300 font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{authToken.authorizationId}</span>
                </div>
                <span className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                  {authToken.side} {authToken.quantity} {authToken.symbol} ($
                  {authToken.notionalUsd.toLocaleString()})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                Single-use SHA-256 Sig: {authToken.signature}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                {submittedOrderId ? (
                  <button
                    type="button"
                    onClick={onNavigateToExecution}
                    className="atlas-btn-primary px-3.5 py-1.5 font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <span>Order {submittedOrderId} Recorded · Open OMS</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSubmitAuthorizedOrder()}
                    disabled={submittingOrder || authToken.consumed}
                    className="atlas-btn-primary px-3.5 py-1.5 font-bold rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {submittingOrder ? 'Dispatching to OMS...' : 'Submit Authorized Order'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header, Provenance Bar, Grouped/Searchable 17-View Switcher & 9-Stage Live Strip */}
      <ArateCommandHeader
        tabs={ARATE_TABS}
        activeView={activeView}
        onSelectView={(id) => setActiveView(id as ArateViewTab)}
        assets={assets}
        selectedAsset={selectedAsset}
        onSelectAsset={onSelectAsset}
        timeframe={timeframe}
        onTimeframeChange={setTimeframe}
        snapshot={snapshot}
        streamStatus={streamStatus}
        killSwitchActive={killSwitchActive}
        loading={loading}
        evaluating={evaluating}
        autoRefreshSec={autoRefreshSec}
        onAutoRefreshChange={setAutoRefreshSec}
        onRefreshState={() => void fetchArateSnapshot()}
        onEvaluateCandidates={() => void handleEvaluateCandidates()}
        onExportSnapshot={handleExportSnapshot}
        stages={ARATE_NINE_STAGES}
        tracesCount={traces.length}
        selectedStageNum={selectedStageNum}
        onSelectStage={(stageNum) => {
          setSelectedStageNum(stageNum);
          setActiveView('PIPELINE_9');
        }}
      />

      {/* Fail-Closed Banners */}
      {(snapshot?.noNewEntry || killSwitchActive) && (
        <div className="p-3.5 bg-rose-500/12 border border-rose-500/40 rounded-xl flex items-center justify-between gap-4 text-xs font-mono text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>
              {snapshot?.noNewEntry
                ? `NO NEW ENTRY POLICY ENGAGED (${snapshot.quarantineReason ?? 'FEED_QUARANTINED'}) — All new strategy entries suppressed by ARATE Freshness Gate.`
                : 'KILL SWITCH ACTIVE — Independent Risk Authority will reject all new authorization token requests.'}
            </span>
          </div>
          <span className="text-rose-700 dark:text-rose-300 font-bold shrink-0">
            FAIL-CLOSED
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-rose-500/12 border border-rose-500/40 rounded-xl flex items-center justify-between gap-3 text-xs font-mono text-rose-800 dark:text-rose-300">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void fetchArateSnapshot()}
            className="atlas-glass-subnode px-2.5 py-1 rounded-md text-slate-900 dark:text-slate-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Initial Loading Skeleton State */}
      {!snapshot && (
        <div className="p-6 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {loading
                ? `Synchronizing ARATE deterministic snapshot for ${selectedAsset.symbol} (${timeframe})...`
                : `ARATE snapshot unavailable for ${selectedAsset.symbol}.`}
            </span>
            {!loading && (
              <button
                type="button"
                onClick={() => void fetchArateSnapshot()}
                className="atlas-btn-primary px-3 py-1 rounded-md font-semibold whitespace-nowrap shrink-0"
              >
                Load Snapshot
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-20 bg-slate-500/[0.04] border border-slate-300/70 dark:border-slate-700/60 rounded-xl animate-pulse"
              />
            ))}
          </div>
        </div>
      )}

      {/* Top 6-Card Color-Coded Telemetry Strip (Visible when Snapshot is active) */}
      {snapshot && (
        <ArateTelemetryStrip
          selectedAsset={selectedAsset}
          snapshot={snapshot}
          candidates={candidates}
          tracesCount={traces.length}
          arbitration={arbitration}
          intermarket={intermarket}
          completedStagesCount={completedStages.size}
          killSwitchActive={killSwitchActive}
          onSelectView={(v) => setActiveView(v)}
        />
      )}

      {/* VIEW 1: OVERVIEW */}
      {activeView === 'OVERVIEW' && snapshot && (
        <ArateOverviewCockpit
          selectedAsset={selectedAsset}
          snapshot={snapshot}
          candles={candles}
          orderBook={orderBook}
          recentTrades={recentTrades}
          traces={traces}
          candidates={candidates}
          arbitration={arbitration}
          intermarket={intermarket}
          onSelectTrace={(strategyId) => setSelectedTraceId(strategyId)}
          onOpenView={(v) => setActiveView(v)}
          onAuthorizeCandidate={(c) => void handleAuthorizeCandidate(c)}
          riskAuthNode={renderRiskAuthSection()}
        />
      )}

      {/* VIEW 2: MARKET_STATE */}
      {activeView === 'MARKET_STATE' && snapshot && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
              MarketStateSnapshot Contract · {snapshot.symbol} ({snapshot.timeframe})
            </h3>
            <span
              className={
                snapshot.validAndFresh
                  ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                  : 'text-rose-700 dark:text-rose-400 font-bold'
              }
            >
              {snapshot.validAndFresh
                ? 'VALID & FRESH'
                : `QUARANTINED (${snapshot.quarantineReason})`}
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
            {[
              ['Instrument ID', snapshot.instrumentId],
              ['Asset Class', snapshot.category],
              ['Sequence #', String(snapshot.sequence)],
              ['Last Price', `$${snapshot.lastPrice}`],
              ['Best Bid / Ask', `${snapshot.bid} / ${snapshot.ask}`],
              ['Spread (bps)', `${snapshot.spreadBps} bps`],
              ['Event Latency', `${snapshot.eventLatencyMs} ms`],
              ['No-New-Entry Gate', snapshot.noNewEntry ? 'BLOCKED' : 'OPEN'],
            ].map(([k, v]) => (
              <div key={k} className="p-3">
                <div className="text-slate-600 dark:text-slate-400 text-[11px]">{k}</div>
                <div className="text-slate-900 dark:text-slate-100 font-semibold mt-0.5">{v}</div>
              </div>
            ))}
          </div>
          <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] text-slate-600 dark:text-slate-400">
            Timestamp UTC: {snapshot.timestampIso} · Completed Pipeline Stages:{' '}
            {snapshot.pipelineStagesCompleted.join(' → ')}
          </div>
        </div>
      )}

      {/* VIEW 3: PIPELINE_9 */}
      {activeView === 'PIPELINE_9' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 p-4 atlas-glass-panel rounded-xl space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              9-Stage Deterministic ARATE Event Pipeline
            </h3>
            <div className="space-y-2 text-xs font-mono">
              {ARATE_NINE_STAGES.map((st) => {
                const isSelected = selectedStageNum === st.stageNum;
                const isQuarantine = st.stageNum === 2 && Boolean(snapshot?.noNewEntry);
                return (
                  <button
                    key={st.stageNum}
                    type="button"
                    onClick={() => setSelectedStageNum(st.stageNum)}
                    className={`w-full text-left p-3 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'atlas-nav-active text-slate-900 dark:text-slate-100'
                        : 'atlas-glass-subnode text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-blue-700 dark:text-blue-300">
                        {String(st.stageNum).padStart(2, '0')}. {st.label}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 font-sans mt-0.5">
                        {st.formulaSummary}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold shrink-0 ${
                        isQuarantine
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isQuarantine ? 'QUARANTINED' : 'ACTIVE'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
            <div className="font-bold text-slate-900 dark:text-slate-100 font-sans border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              Stage {activeStageMeta.stageNum} Provenance Drawer
            </div>
            <div className="text-blue-700 dark:text-blue-300 font-bold">{activeStageMeta.label}</div>
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1.5">
              <div className="text-slate-600 dark:text-slate-400">Deterministic Logic:</div>
              <div className="text-slate-900 dark:text-slate-200 font-sans leading-relaxed">
                {activeStageMeta.formulaSummary}
              </div>
            </div>
            <div className="pt-3 border-t border-blue-500/25 space-y-1.5">
              <div className="text-blue-700 dark:text-blue-300 font-semibold">
                Fail-Closed Guardrail:
              </div>
              <div className="text-slate-700 dark:text-slate-300 font-sans leading-relaxed">
                {activeStageMeta.guardrail}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 4: INDICATORS */}
      {activeView === 'INDICATORS' && snapshot && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Open Mathematical Formula Inspector &amp; Incremental vs Batch Parity
            </h3>
            <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
              Incremental Causal O(1) ≡ Batch Reference
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            {[
              [
                'EMA Fast (9)',
                String(snapshot.indicators.emaFast),
                'EMA_t = α·P_t + (1−α)·EMA_{t−1}, α=2/(9+1)',
              ],
              [
                'EMA Slow (21)',
                String(snapshot.indicators.emaSlow),
                'EMA_t = α·P_t + (1−α)·EMA_{t−1}, α=2/(21+1)',
              ],
              [
                'RSI (14)',
                String(snapshot.indicators.rsi14),
                '100 − 100 / (1 + AvgGain_14 / AvgLoss_14)',
              ],
              [
                'ADX (14)',
                String(snapshot.indicators.adx14),
                'Smoothed directional movement index DX',
              ],
              [
                'ATR (14) / %',
                `${snapshot.indicators.atr14} (${snapshot.indicators.atrPct}%)`,
                'TrueRange = max(H−L, |H−C_prev|, |L−C_prev|)',
              ],
              ['VWAP', `$${snapshot.indicators.vwap}`, 'Σ(TypicalPrice_i × Vol_i) / Σ(Vol_i)'],
              [
                'MACD Hist',
                String(snapshot.indicators.macdHistogram),
                '(EMA_12 − EMA_26) − Signal_9',
              ],
              [
                'Regression Slope',
                `${snapshot.indicators.rollingRegressionSlopeBps} bps`,
                'OLS β / Price × 10,000 bps over lookback window',
              ],
              [
                'Regression R²',
                String(snapshot.indicators.rollingRSquared),
                'Coefficient of determination [0, 1]',
              ],
            ].map(([name, val, formula]) => (
              <div key={name} className="p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">{name}</span>
                  <span className="text-blue-700 dark:text-blue-300 font-bold">{val}</span>
                </div>
                <div className="text-[11px] text-slate-500">{formula}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 5: TREND_REGIME */}
      {activeView === 'TREND_REGIME' && snapshot && (
        <div className="space-y-5">
          <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-4 space-y-2">
              <div className="text-slate-600 dark:text-slate-400">Active Regime &amp; Hysteresis</div>
              <div className="text-lg font-bold text-blue-700 dark:text-blue-300">
                {snapshot.regime.current}
              </div>
              <div className="text-slate-800 dark:text-slate-200">
                Previous: {snapshot.regime.previous} · Hysteresis: {snapshot.regime.hysteresisBars}{' '}
                bars
              </div>
              <div className="text-slate-800 dark:text-slate-200">
                Policy:{' '}
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {snapshot.regime.recommendedPolicy}
                </span>
              </div>
            </div>
            <div className="p-4 space-y-2">
              <div className="text-slate-600 dark:text-slate-400">
                Trend Direction &amp; Exhaustion
              </div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {snapshot.trend.direction} ({snapshot.trend.strength}/100)
              </div>
              <div className="text-slate-800 dark:text-slate-200">
                Transition: {snapshot.trend.transitionState} · Momentum: {snapshot.trend.momentumBps}{' '}
                bps
              </div>
              <div className="text-slate-800 dark:text-slate-200">
                Exhaustion Flag:{' '}
                <span
                  className={
                    snapshot.trend.exhaustionDetected
                      ? 'text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  }
                >
                  {String(snapshot.trend.exhaustionDetected)}
                </span>
              </div>
            </div>
            <div className="p-4 space-y-2">
              <div className="text-slate-600 dark:text-slate-400">
                Quantitative Volatility &amp; ER
              </div>
              <div className="text-lg font-bold text-blue-700 dark:text-blue-300">
                GARCH {snapshot.garchAnnualizedVolPct ?? '—'}% ann.
              </div>
              <div className="text-slate-800 dark:text-slate-200">
                Kaufman ER: {snapshot.kaufmanEfficiencyRatio ?? '—'} · Velocity Z:{' '}
                {snapshot.velocityZScore ?? '—'}
              </div>
              <div className="text-slate-800 dark:text-slate-200">
                HMM State: {snapshot.hmmFilter?.dominantState ?? 'N/A'}
              </div>
            </div>
          </div>

          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Canonical 10-Regime Taxonomy Mapping
            </h3>
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
              {CANONICAL_10_REGIME_TAXONOMY.map((r) => (
                <div
                  key={r.id}
                  className={`p-2.5 flex items-center justify-between gap-2 ${
                    snapshot.regime.current === r.mapped
                      ? 'bg-blue-500/[0.08] text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{r.id}</div>
                    <div className="text-[11px] text-slate-500 font-sans">{r.note}</div>
                  </div>
                  <span className="text-[11px] text-blue-700 dark:text-blue-300 shrink-0">
                    → {r.mapped}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 6: STRUCTURE */}
      {activeView === 'STRUCTURE' && snapshot && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
                Smart Money Structure (Causal BOS/CHoCH, FVG, OB &amp; institutional_failure_candle)
              </h3>
            </div>
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              Zero Lookahead: pivotIndex + R &le; LastClosedBar
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50">
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Last Structure Break</div>
              <div className="text-blue-700 dark:text-blue-300 font-bold text-sm mt-0.5">
                {snapshot.structure.lastBreak}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Swing High / Low</div>
              <div className="text-slate-900 dark:text-slate-100 font-bold mt-0.5">
                ${snapshot.structure.swingHigh} / ${snapshot.structure.swingLow}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Fair Value Gaps (FVG)</div>
              <div className="text-slate-900 dark:text-slate-100 font-bold mt-0.5">
                {snapshot.structure.fvgCount} active
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">
                MTF Alignment / Displacement
              </div>
              <div className="text-emerald-700 dark:text-emerald-400 font-bold mt-0.5">
                {snapshot.structure.mtfAlignmentPct}% ·{' '}
                {snapshot.structure.displacementDetected ? 'DISPLACED' : 'NONE'}
              </div>
            </div>
          </div>

          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
            <div className="p-3 space-y-1">
              <div className="text-slate-600 dark:text-slate-400 font-semibold">
                Order Block / institutional_failure_candle (OB_IFC)
              </div>
              <div className="text-slate-900 dark:text-slate-200">
                {snapshot.structure.orderBlockZone
                  ? `${snapshot.structure.orderBlockZone.side} · [$${snapshot.structure.orderBlockZone.lower} – $${snapshot.structure.orderBlockZone.upper}] · Strength ${snapshot.structure.orderBlockZone.strengthPct}%`
                  : 'No active institutional_failure_candle zone detected.'}
              </div>
            </div>
            <div className="p-3 space-y-1">
              <div className="text-slate-600 dark:text-slate-400 font-semibold">
                Nearest FVG Imbalance Zone
              </div>
              <div className="text-slate-900 dark:text-slate-200">
                {snapshot.structure.nearestImbalanceZone
                  ? `${snapshot.structure.nearestImbalanceZone.side} · [$${snapshot.structure.nearestImbalanceZone.lower} – $${snapshot.structure.nearestImbalanceZone.upper}]`
                  : 'No unmitigated FVG zone adjacent.'}
              </div>
            </div>
          </div>

          {snapshot.structure.causalPivots && snapshot.structure.causalPivots.length > 0 && (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2">
              <div className="text-slate-600 dark:text-slate-400">
                Verified Causal Swing Pivots ({snapshot.structure.causalPivots.length})
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-800 dark:text-slate-300">
                {snapshot.structure.causalPivots.slice(-8).map((p, idx) => (
                  <React.Fragment key={`${p.barIndex}-${idx}`}>
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                        ·
                      </span>
                    )}
                    <span>
                      {p.type} @ ${p.price} (bar {p.barIndex}, confirmed {p.confirmedAtBarIndex})
                    </span>
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 7: LIQUIDITY_FLOW */}
      {activeView === 'LIQUIDITY_FLOW' && snapshot && (
        <div className="space-y-4">
          <div className="p-3.5 bg-blue-500/12 border border-blue-500/35 rounded-xl text-xs font-mono text-blue-900 dark:text-blue-200 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>
              ANTI-AUTO-REVERSAL GUARDRAIL: CVD divergence, liquidity sweeps (
              {snapshot.liquidityOrderFlow.liquiditySweep}), and trap signals (
              {snapshot.liquidityOrderFlow.trapSignal}) NEVER automatically reverse open trend positions without explicit structure reclaim and Risk Guardian authorization.
            </span>
          </div>

          <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">CVD / Volume Delta</div>
              <div className="text-blue-700 dark:text-blue-300 font-bold text-sm mt-0.5">
                {snapshot.liquidityOrderFlow.cumulativeVolumeDelta} (Δ{' '}
                {snapshot.liquidityOrderFlow.volumeDelta})
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">OFI / Volume Anomaly</div>
              <div className="text-slate-900 dark:text-slate-100 font-bold text-sm mt-0.5">
                {snapshot.liquidityOrderFlow.orderFlowImbalancePct}% ·{' '}
                {snapshot.liquidityOrderFlow.volumeAnomalyRatio}x
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Absorption / Replenish</div>
              <div className="text-slate-900 dark:text-slate-100 font-bold text-sm mt-0.5">
                {snapshot.liquidityOrderFlow.absorptionDetected ? 'ABSORBING' : 'CLEAR'} ·{' '}
                {snapshot.liquidityOrderFlow.replenishmentDetected ? 'REPLENISH' : 'NORMAL'}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Trap / Liquidity Voids</div>
              <div className="text-blue-700 dark:text-blue-300 font-bold text-sm mt-0.5">
                {snapshot.liquidityOrderFlow.trapSignal} ·{' '}
                {snapshot.liquidityOrderFlow.liquidityVoidCount} voids
              </div>
            </div>
          </div>

          <MasterChartRegistry
            title={`Cumulative Volume Delta (CVD) & Order Flow — ${selectedAsset.symbol}`}
            source="ARATE Incremental Stream"
            timeframe={snapshot.timeframe}
            version="ARATE v2.4"
            freshness={`${snapshot.eventLatencyMs}ms`}
            asOfIso={snapshot.timestampIso}
          >
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={snapshot.liquidityOrderFlow.cvdSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(56, 189, 248, 0.1)" />
                  <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={48} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#071124',
                      borderColor: 'rgba(34, 211, 238, 0.35)',
                      borderRadius: '8px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                      color: '#f1f5f9',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="cvd"
                    stroke="#3b82f6"
                    fill="#083344"
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </MasterChartRegistry>
        </div>
      )}

      {/* VIEW 8: AUCTION_PROFILE */}
      {activeView === 'AUCTION_PROFILE' && snapshot && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono tabular-nums">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
            Auction Market Profile ({snapshot.symbol} · {snapshot.timeframe})
          </h3>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-4 divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-slate-700/50">
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Point of Control (POC)</div>
              <div className="text-blue-700 dark:text-blue-300 font-bold text-base mt-0.5">
                ${snapshot.liquidityOrderFlow.volumeProfile.pocPrice}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Value Area High (VAH)</div>
              <div className="text-emerald-700 dark:text-emerald-400 font-bold text-base mt-0.5">
                ${snapshot.liquidityOrderFlow.volumeProfile.valueAreaHigh}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Value Area Low (VAL)</div>
              <div className="text-rose-700 dark:text-rose-400 font-bold text-base mt-0.5">
                ${snapshot.liquidityOrderFlow.volumeProfile.valueAreaLow}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400">Auction Acceptance</div>
              <div className="text-slate-900 dark:text-slate-100 font-bold text-base mt-0.5">
                {snapshot.liquidityOrderFlow.volumeProfile.auctionAcceptance}
              </div>
            </div>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400 mb-1">High Volume Nodes (HVN):</div>
              <div className="text-slate-900 dark:text-slate-200">
                {snapshot.liquidityOrderFlow.volumeProfile.hvnLevels.map((n) => `$${n}`).join(' · ') ||
                  'None'}
              </div>
            </div>
            <div className="p-3">
              <div className="text-slate-600 dark:text-slate-400 mb-1">Low Volume Nodes (LVN):</div>
              <div className="text-slate-900 dark:text-slate-200">
                {snapshot.liquidityOrderFlow.volumeProfile.lvnLevels.map((n) => `$${n}`).join(' · ') ||
                  'None'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 9: STRATEGY_ORCHESTRATOR */}
      {activeView === 'STRATEGY_ORCHESTRATOR' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Strategy Orchestrator Evaluation Traces
              </h3>
              <div className="atlas-segmented-group flex items-center gap-0.5 p-0.5 rounded-lg flex-wrap text-[11px] font-mono">
                {(['ALL', 'EMITTED', 'ABSTAINED', 'BLOCKED', 'FAILED', 'UNVERIFIED'] as StrategyFilter[]).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setStrategyFilter(f)}
                      className={`px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                        strategyFilter === f
                          ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {f}
                    </button>
                  )
                )}
              </div>
            </div>

            {filteredTraces.length === 0 ? (
              <div className="p-5 text-center text-xs font-mono text-slate-600 dark:text-slate-400 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg">
                No strategy traces match filter {strategyFilter}.
              </div>
            ) : (
              <div className="space-y-2 text-xs font-mono">
                {filteredTraces.map((tr) => (
                  <button
                    key={tr.strategyId}
                    type="button"
                    onClick={() => setSelectedTraceId(tr.strategyId)}
                    className={`w-full text-left p-3 rounded-lg flex items-start justify-between gap-3 ${
                      selectedTrace?.strategyId === tr.strategyId
                        ? 'atlas-nav-active text-slate-900 dark:text-slate-100'
                        : 'atlas-glass-subnode'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {tr.strategyId} v{tr.version}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {tr.reason}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 shrink-0">
                      {tr.outcome}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 p-4 atlas-glass-panel rounded-xl space-y-3 text-xs font-mono">
            <div className="font-bold text-slate-900 dark:text-slate-100 font-sans border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              Strategy Trace Inspector Drawer
            </div>
            {selectedTrace ? (
              <div className="space-y-2.5">
                <div className="text-blue-700 dark:text-blue-300 font-bold">
                  {selectedTrace.strategyId} (v{selectedTrace.version})
                </div>
                <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 space-y-1 text-slate-800 dark:text-slate-200">
                  <div>Eligible: {String(selectedTrace.eligible)}</div>
                  <div>
                    Outcome:{' '}
                    <span className="text-blue-700 dark:text-blue-300 font-semibold">
                      {selectedTrace.outcome}
                    </span>
                  </div>
                  <div>
                    Reason:{' '}
                    <span className="text-slate-700 dark:text-slate-300">{selectedTrace.reason}</span>
                  </div>
                </div>
                {selectedTrace.candidate && (
                  <button
                    type="button"
                    onClick={() => void handleAuthorizeCandidate(selectedTrace.candidate!)}
                    className="atlas-btn-primary w-full py-2 font-bold rounded-lg whitespace-nowrap shrink-0"
                  >
                    Evaluate 9-Step Risk Gate for Candidate
                  </button>
                )}
              </div>
            ) : (
              <div className="text-slate-600 dark:text-slate-400">
                Select a strategy trace to inspect details.
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 10: ARBITRATION */}
      {activeView === 'ARBITRATION' && arbitration && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
              5-Outcome Adaptive Arbitration &amp; Contradiction Gate
            </h3>
            <span className="text-blue-700 dark:text-blue-300 font-bold">
              {arbitration.actionRecommendation} ({arbitration.confidencePct}%) · Hysteresis{' '}
              {arbitration.hysteresisLocked ? 'LOCKED' : 'OPEN'}
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
            {arbitration.hypotheses.map((h) => (
              <div key={h.stance} className="p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{h.stance}</span>
                  <span className="text-blue-700 dark:text-blue-300 font-bold">{h.score}</span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  {h.supportingSignals.join(' · ') || 'No dominant support'}
                </div>
              </div>
            ))}
          </div>
          {arbitration.abstainReason && (
            <div className="p-3 bg-blue-500/12 border border-blue-500/35 rounded-lg text-blue-900 dark:text-blue-200">
              Abstention / Deferral Outcome: {arbitration.abstainReason}
            </div>
          )}
          {arbitration.contradictions.length > 0 && (
            <div className="p-3 bg-rose-500/12 border border-rose-500/35 rounded-lg space-y-1 text-rose-800 dark:text-rose-200">
              <div className="font-bold">Active Contradictions:</div>
              {arbitration.contradictions.map((c, idx) => (
                <div key={idx}>· {c}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 11: CANDIDATES */}
      {activeView === 'CANDIDATES' && (
        <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Immutable Versioned TradeCandidate Dossiers ({candidates.length})
            </h3>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
              StrategyContext → TradeCandidate
            </span>
          </div>
          {candidates.length === 0 ? (
            <div className="p-6 text-center border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg text-xs font-mono text-slate-600 dark:text-slate-400">
              No active TradeCandidates emitted for {selectedAsset.symbol}.
            </div>
          ) : (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
              {candidates.map((cand) => (
                <div
                  key={cand.candidateId}
                  className="p-4 space-y-2.5 text-xs font-mono"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span
                      className={
                        cand.side === 'BUY'
                          ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'text-rose-700 dark:text-rose-400 font-bold'
                      }
                    >
                      {cand.side} {cand.instrumentId} ({cand.candidateId})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAuthorizeCandidate(cand)}
                      className="atlas-btn-primary px-3 py-1 font-semibold rounded-md whitespace-nowrap shrink-0"
                    >
                      Run 9-Step Risk Auth
                    </button>
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">
                    {cand.strategyId} v{cand.strategyVersion} · Entry $
                    {cand.entryPrice ?? selectedAsset.price} · Stop ${cand.stopPrice} · Targets $
                    {(cand.targetPrices ?? []).join(' / $')}
                  </div>
                  <div className="text-blue-700 dark:text-blue-300">
                    Gross {cand.expectedGrossEdge} − Fees {cand.estimatedFees} − Slip{' '}
                    {cand.estimatedSlippage} = Net {cand.expectedNetEdge}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Invalidations: {(cand.invalidationConditions ?? []).join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 12: RISK_AUTH */}
      {activeView === 'RISK_AUTH' && renderRiskAuthSection()}

      {/* VIEW 13: EXECUTION_MONITOR (12-State FSM) */}
      {activeView === 'EXECUTION_MONITOR' && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
              12-State Fault-Tolerant Execution Order FSM &amp; UNKNOWN Freeze Guard
            </h3>
            <button
              type="button"
              onClick={onNavigateToExecution}
              className="atlas-glass-subnode px-3 py-1 rounded-lg text-blue-700 dark:text-blue-300 whitespace-nowrap shrink-0"
            >
              Open Full Execution OMS
            </button>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
            {ORDER_FSM_12_STATES.map((st, idx) => (
              <div
                key={st}
                className={`p-3 ${
                  st === 'UNKNOWN_PENDING_RECONCILIATION'
                    ? 'bg-rose-500/12 text-rose-800 dark:text-rose-200'
                    : 'text-slate-900 dark:text-slate-200'
                }`}
              >
                <div className="text-[10px] text-slate-500">STATE {idx + 1}</div>
                <div className="font-bold mt-0.5 truncate">{st}</div>
              </div>
            ))}
          </div>
          <div className="p-3 bg-blue-500/12 border border-blue-500/35 rounded-lg text-blue-900 dark:text-blue-200">
            Fail-Closed Reconciliation Policy: Any transition into UNKNOWN_PENDING_RECONCILIATION freezes the symbol scope, blocks blind retries, and requires explicit CONFIRM_FILLED / CONFIRM_CANCELLED / ESCALATE_INCIDENT. Live execution remains ATLAS_LIVE_TRADING_ENABLED=false.
          </div>
        </div>
      )}

      {/* VIEW 14: ADAPTIVE_LAB (Shadow Only) */}
      {activeView === 'ADAPTIVE_LAB' && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
              Shadow-Only Adaptive Calibration &amp; Statistical Validation Lab
            </h3>
            <span className="text-blue-700 dark:text-blue-300 font-semibold">
              SHADOW ONLY · ZERO SILENT WEIGHT MUTATION
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 tabular-nums">
            {[
              ['Minimum Sample Gate', 'N ≥ 30', 'Wilson 95% CI required; N < 30 marked UNVERIFIED'],
              [
                'Calibration Error (ECE)',
                '≤ 0.05 Target',
                'Evaluated out-of-sample before concept promotion',
              ],
              ['Feature Drift (PSI)', '< 0.10 Nominal', '0.10–0.25 Watch · > 0.25 Quarantine'],
              [
                'Deflated Sharpe (DSR)',
                '≥ 0.95 Gate',
                'Purged walk-forward + CSCV / PBO deflator',
              ],
            ].map(([k, v, d]) => (
              <div key={k} className="p-3 space-y-1">
                <div className="text-slate-600 dark:text-slate-400">{k}</div>
                <div className="text-blue-700 dark:text-blue-300 font-bold text-sm">{v}</div>
                <div className="text-[11px] text-slate-500 font-sans">{d}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 15: FORENSICS (6-Tab Replay) */}
      {activeView === 'FORENSICS' && snapshot && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
              6-Tab Deterministic Forensics &amp; Decision Replay
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyForensics()}
                className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-slate-800 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedForensics ? 'Copied JSON' : 'Copy Payload'}</span>
              </button>
              {onOpenInvestigation && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenInvestigation({
                      kind: 'EVENT_TRACE',
                      id: `${snapshot.symbol}-${snapshot.sequence}`,
                      label: 'ARATE Forensic Trace',
                    })
                  }
                  className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-blue-700 dark:text-blue-300 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>Open Global Trace Drawer</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          <div className="atlas-segmented-group inline-flex items-center gap-0.5 p-0.5 rounded-lg flex-wrap">
            {(['SIGNAL', 'REGIME', 'STRUCTURE', 'ORDERFLOW', 'CANDIDATE', 'EXECUTION'] as ForensicsSubTab[]).map(
              (ft) => (
                <button
                  key={ft}
                  type="button"
                  onClick={() => setForensicsSubTab(ft)}
                  className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    forensicsSubTab === ft
                      ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {ft}
                </button>
              )
            )}
          </div>
          <pre className="p-3 border border-slate-300/70 dark:border-slate-700/60 bg-slate-900/[0.04] dark:bg-slate-950/50 rounded-lg text-[11px] text-slate-800 dark:text-slate-300 overflow-x-auto max-h-80">
            {JSON.stringify(forensicsPayload, null, 2)}
          </pre>
        </div>
      )}

      {/* VIEW 16: CONCEPTS (DISCOVERED != VALIDATED) */}
      {activeView === 'CONCEPTS' && (
        <div className="p-4 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
                Formalized Concept Lifecycle ({filteredConcepts.length}/{concepts.length}) — Enforcing DISCOVERED &ne; VALIDATED
              </h3>
              <div className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                Null Reliability Shown Honestly as UNCALIBRATED
              </div>
            </div>
            <div className="atlas-segmented-group flex items-center gap-0.5 p-0.5 rounded-lg text-[11px]">
              {(['ALL', 'VALIDATED', 'CANDIDATE', 'DISCOVERED'] as ConceptStageFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setConceptFilter(st)}
                  className={`px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    conceptFilter === st
                      ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
          {filteredConcepts.length === 0 ? (
            <div className="p-5 text-center border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg text-slate-600 dark:text-slate-400">
              No concepts match lifecycle stage {conceptFilter}.
            </div>
          ) : (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
              {filteredConcepts.map((c) => (
                <div key={c.conceptId} className="p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{c.name}</span>
                    <span
                      className={
                        c.lifecycleStage === 'VALIDATED'
                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          : 'text-blue-700 dark:text-blue-300 font-semibold'
                      }
                    >
                      {c.lifecycleStage}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    Calibration: {c.calibrationStatus} · Reliability:{' '}
                    {c.historicalReliabilityPct !== null
                      ? `${c.historicalReliabilityPct}%`
                      : 'UNCALIBRATED'}{' '}
                    · Sample N={c.sampleSize} · Decay {c.decayScore}
                  </div>
                  <div className="text-[11px] text-slate-700 dark:text-slate-300 font-sans">
                    {c.evidenceDetail}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 17: INTERMARKET */}
      {activeView === 'INTERMARKET' && intermarket && (
        <div className="p-4 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 font-sans">
              Cross-Asset Intermarket Lead-Lag &amp; Macro Coherence
            </h3>
            <span className="text-blue-700 dark:text-blue-300 font-semibold">
              Macro: {intermarket.macroRegimeBias} · Coherence {intermarket.crossAssetCoherencePct}%
              · Divergences {intermarket.divergenceAlertsCount}
            </span>
          </div>
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-x divide-y divide-slate-200 dark:divide-slate-700/50">
            {intermarket.pairs.map((p) => (
              <div key={p.pairId} className="p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {p.leadSymbol} → {p.lagSymbol}
                  </span>
                  <span
                    className={
                      p.correlationState === 'ALIGNED'
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : p.correlationState === 'DIVERGENT'
                        ? 'text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-rose-700 dark:text-rose-400 font-semibold'
                    }
                  >
                    {p.correlationState}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  {p.relationship} · Spread Δ {p.spreadDeltaPct >= 0 ? '+' : ''}
                  {p.spreadDeltaPct}% ({p.leadChangePct}% vs {p.lagChangePct}%)
                </div>
                <div className="text-[11px] text-slate-700 dark:text-slate-300 font-sans">
                  {p.interpretation}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
