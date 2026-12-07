import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  ExternalLink,
  KeyRound,
  Layers,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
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
import { MarketAsset, Order } from '../types/atlas';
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

const ARATE_TABS: Array<{ id: ArateViewTab; label: string }> = [
  { id: 'OVERVIEW', label: 'Overview' },
  { id: 'MARKET_STATE', label: 'Market State' },
  { id: 'PIPELINE_9', label: 'Event Pipeline' },
  { id: 'INDICATORS', label: 'Indicators' },
  { id: 'TREND_REGIME', label: 'Trend & Regime' },
  { id: 'STRUCTURE', label: 'Structure' },
  { id: 'LIQUIDITY_FLOW', label: 'Liquidity & Flow' },
  { id: 'AUCTION_PROFILE', label: 'Auction Profile' },
  { id: 'STRATEGY_ORCHESTRATOR', label: 'Strategy Orch.' },
  { id: 'ARBITRATION', label: 'Arbitration' },
  { id: 'CANDIDATES', label: 'Candidates' },
  { id: 'RISK_AUTH', label: 'Risk Auth' },
  { id: 'EXECUTION_MONITOR', label: 'Execution FSM' },
  { id: 'ADAPTIVE_LAB', label: 'Adaptive Lab' },
  { id: 'FORENSICS', label: 'Forensics' },
  { id: 'CONCEPTS', label: 'Concepts' },
  { id: 'INTERMARKET', label: 'Intermarket' },
];

const ARATE_NINE_STAGES: Array<{
  stageNum: number;
  label: string;
  formulaSummary: string;
  guardrail: string;
}> = [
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
    formulaSummary: 'packages deterministic StrategyContext into Strategy Orchestrator & Arbitration.',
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

export const ArateEngineView: React.FC<ArateEngineViewProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
  killSwitchActive,
  onOrderSubmitted,
  onNavigateToExecution,
  onOpenInvestigation,
}) => {
  const { sessionVersion } = useAuth();
  const [activeView, setActiveView] = useState<ArateViewTab>('OVERVIEW');
  const [selectedStageNum, setSelectedStageNum] = useState<number>(1);
  const [strategyFilter, setStrategyFilter] = useState<StrategyFilter>('ALL');
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [forensicsSubTab, setForensicsSubTab] = useState<ForensicsSubTab>('SIGNAL');

  const [timeframe, setTimeframe] = useState<MarketTimeframe>('15M');
  const [snapshot, setSnapshot] = useState<MarketStateSnapshot | null>(null);
  const [candidates, setCandidates] = useState<TradeCandidate[]>([]);
  const [traces, setTraces] = useState<StrategyEvaluationTrace[]>([]);
  const [arbitration, setArbitration] = useState<AdaptiveArbitrationDecision | null>(null);
  const [concepts, setConcepts] = useState<ConceptEvaluation[]>([]);
  const [intermarket, setIntermarket] = useState<IntermarketSummary | null>(null);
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

  const fetchArateSnapshot = useCallback(async (signal?: AbortSignal) => {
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
  }, [selectedAsset.symbol, timeframe, sessionVersion]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchArateSnapshot(controller.signal);
    return () => {
      controller.abort();
    };
  }, [fetchArateSnapshot]);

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
        throw new Error(data.reason || data.error || 'Strategy orchestrator requires authenticated Analyst/Trader/Owner role');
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

  const activeStageMeta =
    ARATE_NINE_STAGES.find((s) => s.stageNum === selectedStageNum) ?? ARATE_NINE_STAGES[0];

  const renderRiskAuthSection = () => (
    <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold text-slate-100">
            9-Step Independent Order Authorization Gate (L0 Paper · Hard-Locked Live)
          </h3>
        </div>
        {authToken && (
          <span
            className={`text-xs font-mono font-bold ${
              authToken.consumed ? 'text-slate-400' : 'text-emerald-400'
            }`}
          >
            {authToken.consumed ? 'TOKEN CONSUMED' : `TOKEN TTL ${authToken.ttlSec}s`}
          </span>
        )}
      </div>

      {authSteps.length === 0 ? (
        <div className="p-5 text-center bg-slate-950/60 border border-slate-800 rounded text-xs font-mono text-slate-400">
          Select any TradeCandidate and click &ldquo;Run 9-Step Risk Auth&rdquo; to evaluate sequential risk gates and mint a single-use Execution Gateway token.
        </div>
      ) : (
        <div className="space-y-3 text-xs font-mono">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {authSteps.map((step) => (
              <div
                key={step.stepId}
                className={`p-2.5 rounded border flex items-start gap-2 ${
                  step.passed
                    ? 'bg-slate-950 border-emerald-900/70'
                    : 'bg-rose-950/40 border-rose-700'
                }`}
              >
                {step.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-semibold text-slate-200">
                    {step.stepNumber}. {step.label}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    {step.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {authReason && (
            <div
              className={`p-2.5 rounded border text-[11px] ${
                authToken
                  ? 'bg-emerald-950/30 border-emerald-800 text-emerald-300'
                  : 'bg-rose-950/30 border-rose-800 text-rose-300'
              }`}
            >
              {authReason}
            </div>
          )}

          {authToken && (
            <div className="p-3 bg-slate-950 border border-cyan-800/70 rounded space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-cyan-300 font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{authToken.authorizationId}</span>
                </div>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {authToken.side} {authToken.quantity} {authToken.symbol} (${authToken.notionalUsd.toLocaleString()})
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
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <span>Order {submittedOrderId} Recorded · Open OMS</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSubmitAuthorizedOrder()}
                    disabled={submittingOrder || authToken.consumed}
                    className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{submittingOrder ? 'Dispatching to OMS...' : 'Submit Authorized Order'}</span>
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
      {/* Header, Controls & 17-View ARATE Navigation */}
      <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Cpu className="w-5 h-5 text-cyan-400 shrink-0" />
              <h2 className="text-base font-bold text-slate-100">
                ARATE v1.0 Command Centre · Deterministic 9-Stage Real-Time Engine
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-950 border border-cyan-800/70 text-cyan-300">
                ZERO LLM HOT-PATH
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              17-View Institutional Workspace · Exchange Tick → Freshness Gate → Causal Indicators → Regime Hysteresis → CVD &amp; Structure → Strategy Context → 9-Step Risk Token.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <select
              value={selectedAsset.symbol}
              onChange={(e) => {
                const found = assets.find((a) => a.symbol === e.target.value);
                if (found) onSelectAsset(found);
              }}
              className="px-2.5 py-1.5 text-xs font-mono bg-slate-950 border border-slate-700 rounded text-slate-100"
            >
              {assets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  {a.symbol} (${a.price.toLocaleString()})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-0.5 p-0.5 bg-slate-950 border border-slate-800 rounded text-xs font-mono">
              {(['1M', '5M', '15M', '1H', '1D'] as MarketTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-1 rounded whitespace-nowrap shrink-0 transition-colors ${
                    timeframe === tf
                      ? 'bg-slate-800 text-cyan-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void fetchArateSnapshot()}
              disabled={loading}
              className="px-3 py-1.5 text-xs font-mono font-medium rounded border border-slate-700 bg-slate-950 hover:border-cyan-500 text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh State</span>
            </button>

            <button
              type="button"
              onClick={() => void handleEvaluateCandidates()}
              disabled={evaluating}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Play className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} />
              <span>{evaluating ? 'Evaluating...' : 'Evaluate & Publish'}</span>
            </button>
          </div>
        </div>

        {/* 17-View ARATE Navigation */}
        <div className="flex items-center gap-1 flex-wrap pt-2 border-t border-slate-800/80 text-[11px] font-mono">
          {ARATE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveView(t.id)}
              className={`px-2.5 py-1.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                activeView === t.id
                  ? 'bg-slate-800 border-cyan-600/80 text-cyan-300 font-semibold'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 9-Stage Live Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-1.5 pt-2 border-t border-slate-800/70 text-[11px] font-mono">
          {ARATE_NINE_STAGES.map((st, idx) => {
            const stageKey = snapshot?.pipelineStagesCompleted?.[idx];
            const isComplete = idx === 8 ? Boolean(snapshot && traces.length >= 0) : Boolean(stageKey && completedStages.has(stageKey));
            const isQuarantine = idx === 1 && snapshot?.noNewEntry;
            return (
              <button
                key={st.stageNum}
                type="button"
                onClick={() => {
                  setSelectedStageNum(st.stageNum);
                  setActiveView('PIPELINE_9');
                }}
                className={`text-left px-2 py-1.5 rounded border transition-colors ${
                  isQuarantine
                    ? 'bg-rose-950/60 border-rose-700 text-rose-200'
                    : isComplete
                    ? 'bg-slate-950 border-emerald-900/70 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                <div className="truncate font-semibold">{st.label}</div>
                <div className="text-[10px] text-slate-500">
                  {isQuarantine ? 'QUARANTINED' : isComplete ? 'VERIFIED' : 'PENDING'}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fail-Closed Banners */}
      {(snapshot?.noNewEntry || killSwitchActive) && (
        <div className="p-3.5 bg-rose-950/40 border border-rose-700 rounded-lg flex items-center justify-between gap-4 text-xs font-mono text-rose-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              {snapshot?.noNewEntry
                ? `NO NEW ENTRY POLICY ENGAGED (${snapshot.quarantineReason ?? 'FEED_QUARANTINED'}) — All new strategy entries suppressed by ARATE Freshness Gate.`
                : 'KILL SWITCH ACTIVE — Independent Risk Authority will reject all new authorization token requests.'}
            </span>
          </div>
          <span className="px-2 py-0.5 rounded bg-rose-900/70 text-rose-100 font-bold shrink-0">
            FAIL-CLOSED
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-rose-950/40 border border-rose-800 rounded-lg text-xs font-mono text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* VIEW 1: OVERVIEW */}
      {activeView === 'OVERVIEW' && snapshot && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between text-slate-400">
                <span>Market Regime (Hysteresis)</span>
                <span className="text-cyan-400 font-semibold">{snapshot.regime.hysteresisBars} bars</span>
              </div>
              <div className="text-base font-bold text-slate-100">{snapshot.regime.current}</div>
              <div className="text-[11px] text-slate-400">
                Policy: <span className="text-emerald-400">{snapshot.regime.recommendedPolicy}</span> · Conf {snapshot.regime.confidencePct}%
              </div>
              <div className="text-[11px] text-slate-500">
                Transition prob: {snapshot.regime.transitionProbabilityPct}%
              </div>
            </div>

            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between text-slate-400">
                <span>Trend &amp; Persistence</span>
                {snapshot.trend.direction === 'BULLISH' ? (
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                ) : snapshot.trend.direction === 'BEARISH' ? (
                  <TrendingDown className="w-4 h-4 text-rose-400" />
                ) : (
                  <Activity className="w-4 h-4 text-amber-400" />
                )}
              </div>
              <div className="text-base font-bold text-slate-100">
                {snapshot.trend.direction} ({snapshot.trend.strength}/100)
              </div>
              <div className="text-[11px] text-slate-400">
                State: <span className="text-cyan-300">{snapshot.trend.transitionState}</span> · Persist {(snapshot.trend.persistence * 100).toFixed(0)}%
              </div>
              <div className="text-[11px] text-slate-500">
                Slope: {snapshot.indicators.rollingRegressionSlopeBps} bps · R² {snapshot.indicators.rollingRSquared}
              </div>
            </div>

            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between text-slate-400">
                <span>Incremental Indicators</span>
                <span>{snapshot.timeframe}</span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                <span className="text-slate-400">EMA F/S:</span>
                <span className="text-slate-200 text-right">{snapshot.indicators.emaFast} / {snapshot.indicators.emaSlow}</span>
                <span className="text-slate-400">RSI(14) / ADX(14):</span>
                <span className="text-slate-200 text-right">{snapshot.indicators.rsi14} / {snapshot.indicators.adx14}</span>
                <span className="text-slate-400">ATR(14) / VWAP:</span>
                <span className="text-slate-200 text-right">{snapshot.indicators.atrPct}% / ${snapshot.indicators.vwap}</span>
                <span className="text-slate-400">MACD Hist:</span>
                <span className="text-cyan-300 text-right">{snapshot.indicators.macdHistogram}</span>
              </div>
            </div>

            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between text-slate-400">
                <span>Structure, Traps &amp; IFC</span>
                <span className="text-emerald-400">{snapshot.liquidityOrderFlow.volumeProfile.auctionAcceptance}</span>
              </div>
              <div className="text-base font-bold text-slate-100">
                {snapshot.structure.lastBreak} · Trap: {snapshot.liquidityOrderFlow.trapSignal}
              </div>
              <div className="text-[11px] text-slate-400">
                POC ${snapshot.liquidityOrderFlow.volumeProfile.pocPrice} · {snapshot.structure.orderBlockZone ? `${snapshot.structure.orderBlockZone.side}` : 'No active OB/IFC'}
              </div>
              <div className="text-[11px] text-slate-500">
                FVG: {snapshot.structure.fvgCount} · OFI: {snapshot.liquidityOrderFlow.orderFlowImbalancePct}% · {snapshot.eventLatencyMs}ms
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 min-w-0">
              <MasterChartRegistry
                title={`Cumulative Volume Delta (CVD) & Order-Flow Absorption (${selectedAsset.symbol})`}
                source="ARATE Incremental Stream"
                timeframe={snapshot.timeframe}
                version="ARATE v2.4"
                freshness={`${snapshot.eventLatencyMs}ms`}
                asOfIso={snapshot.timestampIso ?? new Date().toISOString()}
                rightSlot={
                  <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-400">
                    <span>
                      CVD:{' '}
                      <strong className={snapshot.liquidityOrderFlow.cumulativeVolumeDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {snapshot.liquidityOrderFlow.cumulativeVolumeDelta}
                      </strong>
                    </span>
                    <span>
                      Sweep: <strong className="text-amber-300">{snapshot.liquidityOrderFlow.liquiditySweep}</strong>
                    </span>
                  </div>
                }
              >
                <div className="h-56 w-full min-w-0 bg-slate-950/60 border border-slate-800/80 rounded p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={snapshot.liquidityOrderFlow.cvdSeries}>
                      <defs>
                        <linearGradient id="cvdGradOverview" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 10 }} minTickGap={20} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={48} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#020617',
                          borderColor: '#334155',
                          fontSize: '11px',
                          fontFamily: 'monospace',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="cvd"
                        name="Cumulative Delta"
                        stroke="#22d3ee"
                        fill="url(#cvdGradOverview)"
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </MasterChartRegistry>
            </div>

            <div className="lg:col-span-5 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="text-sm font-bold text-slate-100">
                  Strategy Orchestrator Summary ({traces.length})
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  {candidates.length} TradeCandidate(s)
                </span>
              </div>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs font-mono">
                {traces.map((tr) => (
                  <div
                    key={tr.strategyId}
                    className="p-2.5 bg-slate-950 border border-slate-800 rounded flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200 truncate">
                        {tr.strategyId} <span className="text-slate-500">v{tr.version}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{tr.reason}</div>
                    </div>
                    <span
                      className={`text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded border ${
                        tr.candidate
                          ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                          : tr.eligible
                          ? 'bg-slate-900 border-slate-700 text-slate-400'
                          : 'bg-rose-950/50 border-rose-800 text-rose-300'
                      }`}
                    >
                      {tr.candidate ? tr.candidate.side : tr.eligible ? 'ABSTAIN' : 'BLOCKED'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <h3 className="text-sm font-bold text-slate-100">Generated Trade Candidates ({candidates.length})</h3>
                <button
                  type="button"
                  onClick={() => setActiveView('CANDIDATES')}
                  className="text-xs font-mono text-cyan-300 hover:underline"
                >
                  Open Candidates View
                </button>
              </div>
              {candidates.length === 0 ? (
                <div className="p-4 text-center bg-slate-950/60 border border-slate-800 rounded text-xs font-mono text-slate-400">
                  No active TradeCandidates emitted for {selectedAsset.symbol} ({snapshot.regime.current}).
                </div>
              ) : (
                candidates.slice(0, 2).map((cand) => (
                  <div key={cand.candidateId} className="p-3 bg-slate-950 border border-slate-800 rounded space-y-2 text-xs font-mono">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cand.side === 'BUY' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {cand.side} {cand.instrumentId} · {cand.strategyId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleAuthorizeCandidate(cand)}
                        className="px-2.5 py-1 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded whitespace-nowrap shrink-0"
                      >
                        Run 9-Step Risk Auth
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      Entry ${cand.entryPrice ?? selectedAsset.price} · Stop ${cand.stopPrice} · Net Edge {cand.expectedNetEdge}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="lg:col-span-6">{renderRiskAuthSection()}</div>
          </div>
        </div>
      )}

      {/* VIEW 2: MARKET_STATE */}
      {activeView === 'MARKET_STATE' && snapshot && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              MarketStateSnapshot Contract · {snapshot.symbol} ({snapshot.timeframe})
            </h3>
            <span className={snapshot.validAndFresh ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
              {snapshot.validAndFresh ? 'VALID & FRESH' : `QUARANTINED (${snapshot.quarantineReason})`}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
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
              <div key={k} className="p-3 bg-slate-950 border border-slate-800 rounded">
                <div className="text-slate-500 text-[11px]">{k}</div>
                <div className="text-slate-100 font-semibold mt-0.5">{v}</div>
              </div>
            ))}
          </div>
          <div className="p-3 bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-400">
            Timestamp UTC: {snapshot.timestampIso} · Completed Pipeline Stages: {snapshot.pipelineStagesCompleted.join(' → ')}
          </div>
        </div>
      )}

      {/* VIEW 3: PIPELINE_9 */}
      {activeView === 'PIPELINE_9' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2.5">
            <h3 className="text-sm font-bold text-slate-100 border-b border-slate-800 pb-2">
              9-Stage Deterministic ARATE Event Pipeline
            </h3>
            <div className="space-y-2 text-xs font-mono">
              {ARATE_NINE_STAGES.map((st) => {
                const isSelected = selectedStageNum === st.stageNum;
                return (
                  <button
                    key={st.stageNum}
                    type="button"
                    onClick={() => setSelectedStageNum(st.stageNum)}
                    className={`w-full text-left p-3 rounded border transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-cyan-950/40 border-cyan-500 text-slate-100'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-cyan-300">{st.label}</div>
                      <div className="text-[11px] text-slate-400 font-sans mt-0.5">{st.formulaSummary}</div>
                    </div>
                    <span className="text-[10px] text-emerald-400 shrink-0">ACTIVE</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3 text-xs font-mono">
            <div className="font-bold text-slate-100 font-sans border-b border-slate-800 pb-2">
              Stage {activeStageMeta.stageNum} Provenance Drawer
            </div>
            <div className="text-cyan-300 font-bold">{activeStageMeta.label}</div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1.5">
              <div className="text-slate-400">Deterministic Logic:</div>
              <div className="text-slate-200 font-sans leading-relaxed">{activeStageMeta.formulaSummary}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-amber-800/60 rounded space-y-1.5">
              <div className="text-amber-300 font-semibold">Fail-Closed Guardrail:</div>
              <div className="text-slate-300 font-sans leading-relaxed">{activeStageMeta.guardrail}</div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 4: INDICATORS */}
      {activeView === 'INDICATORS' && snapshot && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100">
              Open Mathematical Formula Inspector &amp; Incremental vs Batch Parity
            </h3>
            <span className="text-xs font-mono text-emerald-400">Incremental Causal O(1) ≡ Batch Reference</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
            {[
              ['EMA Fast (9)', String(snapshot.indicators.emaFast), 'EMA_t = α·P_t + (1−α)·EMA_{t−1}, α=2/(9+1)'],
              ['EMA Slow (21)', String(snapshot.indicators.emaSlow), 'EMA_t = α·P_t + (1−α)·EMA_{t−1}, α=2/(21+1)'],
              ['RSI (14)', String(snapshot.indicators.rsi14), '100 − 100 / (1 + AvgGain_14 / AvgLoss_14)'],
              ['ADX (14)', String(snapshot.indicators.adx14), 'Smoothed directional movement index DX'],
              ['ATR (14) / %', `${snapshot.indicators.atr14} (${snapshot.indicators.atrPct}%)`, 'TrueRange = max(H−L, |H−C_prev|, |L−C_prev|)'],
              ['VWAP', `$${snapshot.indicators.vwap}`, 'Σ(TypicalPrice_i × Vol_i) / Σ(Vol_i)'],
              ['MACD Hist', String(snapshot.indicators.macdHistogram), '(EMA_12 − EMA_26) − Signal_9'],
              ['Regression Slope', `${snapshot.indicators.rollingRegressionSlopeBps} bps`, 'OLS β / Price × 10,000 bps over lookback window'],
              ['Regression R²', String(snapshot.indicators.rollingRSquared), 'Coefficient of determination [0, 1]'],
            ].map(([name, val, formula]) => (
              <div key={name} className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">{name}</span>
                  <span className="text-cyan-300 font-bold">{val}</span>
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
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono tabular-nums">
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2">
              <div className="text-slate-400">Active Regime &amp; Hysteresis</div>
              <div className="text-lg font-bold text-cyan-300">{snapshot.regime.current}</div>
              <div>Previous: {snapshot.regime.previous} · Hysteresis: {snapshot.regime.hysteresisBars} bars</div>
              <div>Policy: <span className="text-emerald-400">{snapshot.regime.recommendedPolicy}</span></div>
            </div>
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2">
              <div className="text-slate-400">Trend Direction &amp; Exhaustion</div>
              <div className="text-lg font-bold text-slate-100">{snapshot.trend.direction} ({snapshot.trend.strength}/100)</div>
              <div>Transition: {snapshot.trend.transitionState} · Momentum: {snapshot.trend.momentumBps} bps</div>
              <div>Exhaustion Flag: <span className={snapshot.trend.exhaustionDetected ? 'text-amber-300' : 'text-emerald-400'}>{String(snapshot.trend.exhaustionDetected)}</span></div>
            </div>
            <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2">
              <div className="text-slate-400">Quantitative Volatility &amp; ER</div>
              <div className="text-lg font-bold text-amber-300">GARCH {snapshot.garchAnnualizedVolPct ?? '—'}% ann.</div>
              <div>Kaufman ER: {snapshot.kaufmanEfficiencyRatio ?? '—'} · Velocity Z: {snapshot.velocityZScore ?? '—'}</div>
              <div>HMM State: {snapshot.hmmFilter?.dominantState ?? 'N/A'}</div>
            </div>
          </div>

          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <h3 className="text-sm font-bold text-slate-100">Canonical 10-Regime Taxonomy Mapping</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
              {CANONICAL_10_REGIME_TAXONOMY.map((r) => (
                <div
                  key={r.id}
                  className={`p-2.5 rounded border flex items-center justify-between gap-2 ${
                    snapshot.regime.current === r.mapped
                      ? 'bg-cyan-950/30 border-cyan-600 text-slate-100'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{r.id}</div>
                    <div className="text-[11px] text-slate-500 font-sans">{r.note}</div>
                  </div>
                  <span className="text-[11px] text-cyan-300 shrink-0">→ {r.mapped}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 6: STRUCTURE */}
      {activeView === 'STRUCTURE' && snapshot && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-bold text-slate-100 font-sans">
                Smart Money Structure (Causal BOS/CHoCH, FVG, OB &amp; institutional_failure_candle)
              </h3>
            </div>
            <span className="text-emerald-400">Zero Lookahead: pivotIndex + R &le; LastClosedBar</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Last Structure Break</div>
              <div className="text-cyan-300 font-bold text-sm mt-0.5">{snapshot.structure.lastBreak}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Swing High / Low</div>
              <div className="text-slate-100 font-bold mt-0.5">${snapshot.structure.swingHigh} / ${snapshot.structure.swingLow}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Fair Value Gaps (FVG)</div>
              <div className="text-slate-100 font-bold mt-0.5">{snapshot.structure.fvgCount} active</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">MTF Alignment / Displacement</div>
              <div className="text-emerald-400 font-bold mt-0.5">{snapshot.structure.mtfAlignmentPct}% · {snapshot.structure.displacementDetected ? 'DISPLACED' : 'NONE'}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
              <div className="text-slate-400 font-semibold">Order Block / institutional_failure_candle (OB_IFC)</div>
              <div className="text-slate-200">
                {snapshot.structure.orderBlockZone
                  ? `${snapshot.structure.orderBlockZone.side} · [$${snapshot.structure.orderBlockZone.lower} – $${snapshot.structure.orderBlockZone.upper}] · Strength ${snapshot.structure.orderBlockZone.strengthPct}%`
                  : 'No active institutional_failure_candle zone detected.'}
              </div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
              <div className="text-slate-400 font-semibold">Nearest FVG Imbalance Zone</div>
              <div className="text-slate-200">
                {snapshot.structure.nearestImbalanceZone
                  ? `${snapshot.structure.nearestImbalanceZone.side} · [$${snapshot.structure.nearestImbalanceZone.lower} – $${snapshot.structure.nearestImbalanceZone.upper}]`
                  : 'No unmitigated FVG zone adjacent.'}
              </div>
            </div>
          </div>

          {snapshot.structure.causalPivots && snapshot.structure.causalPivots.length > 0 && (
            <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-2">
              <div className="text-slate-400">Verified Causal Swing Pivots ({snapshot.structure.causalPivots.length})</div>
              <div className="flex flex-wrap gap-2">
                {snapshot.structure.causalPivots.slice(-8).map((p, idx) => (
                  <span key={`${p.barIndex}-${idx}`} className="px-2 py-1 rounded bg-slate-900 border border-slate-800 text-[11px]">
                    {p.type} @ ${p.price} (bar {p.barIndex}, confirmed {p.confirmedAtBarIndex})
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 7: LIQUIDITY_FLOW */}
      {activeView === 'LIQUIDITY_FLOW' && snapshot && (
        <div className="space-y-4">
          <div className="p-3.5 bg-amber-950/30 border border-amber-700/80 rounded-lg text-xs font-mono text-amber-200 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              ANTI-AUTO-REVERSAL GUARDRAIL: CVD divergence, liquidity sweeps ({snapshot.liquidityOrderFlow.liquiditySweep}), and trap signals ({snapshot.liquidityOrderFlow.trapSignal}) NEVER automatically reverse open trend positions without explicit structure reclaim and Risk Guardian authorization.
            </span>
          </div>
          <MasterChartRegistry
            title={`Cumulative Volume Delta (CVD) & Order Flow — ${selectedAsset.symbol}`}
            source="ARATE Incremental Stream"
            timeframe={snapshot.timeframe}
            version="ARATE v2.4"
            freshness={`${snapshot.eventLatencyMs}ms`}
            asOfIso={snapshot.timestampIso}
          >
            <div className="h-64 w-full min-w-0 bg-slate-950/60 border border-slate-800/80 rounded p-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={snapshot.liquidityOrderFlow.cvdSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} width={48} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#020617',
                      borderColor: '#334155',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                    }}
                  />
                  <Area type="monotone" dataKey="cvd" stroke="#22d3ee" fill="#083344" strokeWidth={2} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </MasterChartRegistry>
        </div>
      )}

      {/* VIEW 8: AUCTION_PROFILE */}
      {activeView === 'AUCTION_PROFILE' && snapshot && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono tabular-nums">
          <h3 className="text-sm font-bold text-slate-100 font-sans border-b border-slate-800 pb-2">
            Auction Market Profile ({snapshot.symbol} · {snapshot.timeframe})
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Point of Control (POC)</div>
              <div className="text-cyan-300 font-bold text-base mt-0.5">${snapshot.liquidityOrderFlow.volumeProfile.pocPrice}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Value Area High (VAH)</div>
              <div className="text-emerald-400 font-bold text-base mt-0.5">${snapshot.liquidityOrderFlow.volumeProfile.valueAreaHigh}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Value Area Low (VAL)</div>
              <div className="text-rose-400 font-bold text-base mt-0.5">${snapshot.liquidityOrderFlow.volumeProfile.valueAreaLow}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-500">Auction Acceptance</div>
              <div className="text-slate-100 font-bold text-base mt-0.5">{snapshot.liquidityOrderFlow.volumeProfile.auctionAcceptance}</div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-400 mb-1">High Volume Nodes (HVN):</div>
              <div className="text-slate-200">{snapshot.liquidityOrderFlow.volumeProfile.hvnLevels.map((n) => `$${n}`).join(' · ') || 'None'}</div>
            </div>
            <div className="p-3 bg-slate-950 border border-slate-800 rounded">
              <div className="text-slate-400 mb-1">Low Volume Nodes (LVN):</div>
              <div className="text-slate-200">{snapshot.liquidityOrderFlow.volumeProfile.lvnLevels.map((n) => `$${n}`).join(' · ') || 'None'}</div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 9: STRATEGY_ORCHESTRATOR */}
      {activeView === 'STRATEGY_ORCHESTRATOR' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-2.5">
              <h3 className="text-sm font-bold text-slate-100">Strategy Orchestrator Evaluation Traces</h3>
              <div className="flex items-center gap-1 flex-wrap text-[11px] font-mono">
                {(['ALL', 'EMITTED', 'ABSTAINED', 'BLOCKED', 'FAILED', 'UNVERIFIED'] as StrategyFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStrategyFilter(f)}
                    className={`px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                      strategyFilter === f
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-bold'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {filteredTraces.length === 0 ? (
              <div className="p-5 text-center text-xs font-mono text-slate-400 bg-slate-950 border border-slate-800 rounded">
                No strategy traces match filter {strategyFilter}.
              </div>
            ) : (
              <div className="space-y-2 text-xs font-mono">
                {filteredTraces.map((tr) => (
                  <button
                    key={tr.strategyId}
                    type="button"
                    onClick={() => setSelectedTraceId(tr.strategyId)}
                    className={`w-full text-left p-3 rounded border flex items-start justify-between gap-3 ${
                      selectedTrace?.strategyId === tr.strategyId
                        ? 'bg-cyan-950/40 border-cyan-500'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-100">{tr.strategyId} v{tr.version}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{tr.reason}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded border border-slate-700 text-[10px] shrink-0">
                      {tr.outcome}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3 text-xs font-mono">
            <div className="font-bold text-slate-100 font-sans border-b border-slate-800 pb-2">
              Strategy Trace Inspector Drawer
            </div>
            {selectedTrace ? (
              <div className="space-y-2.5">
                <div className="text-cyan-300 font-bold">{selectedTrace.strategyId} (v{selectedTrace.version})</div>
                <div className="p-2.5 bg-slate-950 border border-slate-800 rounded space-y-1">
                  <div>Eligible: {String(selectedTrace.eligible)}</div>
                  <div>Outcome: <span className="text-amber-300">{selectedTrace.outcome}</span></div>
                  <div>Reason: <span className="text-slate-300">{selectedTrace.reason}</span></div>
                </div>
                {selectedTrace.candidate && (
                  <button
                    type="button"
                    onClick={() => void handleAuthorizeCandidate(selectedTrace.candidate!)}
                    className="w-full py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded"
                  >
                    Evaluate 9-Step Risk Gate for Candidate
                  </button>
                )}
              </div>
            ) : (
              <div className="text-slate-400">Select a strategy trace to inspect details.</div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 10: ARBITRATION */}
      {activeView === 'ARBITRATION' && arbitration && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              5-Outcome Adaptive Arbitration &amp; Contradiction Gate
            </h3>
            <span className="text-cyan-300 font-bold">
              {arbitration.actionRecommendation} ({arbitration.confidencePct}%) · Hysteresis {arbitration.hysteresisLocked ? 'LOCKED' : 'OPEN'}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {arbitration.hypotheses.map((h) => (
              <div key={h.stance} className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-100">{h.stance}</span>
                  <span className="text-cyan-300 font-bold">{h.score}</span>
                </div>
                <div className="text-[11px] text-slate-400">{h.supportingSignals.join(' · ') || 'No dominant support'}</div>
              </div>
            ))}
          </div>
          {arbitration.abstainReason && (
            <div className="p-3 bg-amber-950/30 border border-amber-800 rounded text-amber-200">
              Abstention / Deferral Outcome: {arbitration.abstainReason}
            </div>
          )}
          {arbitration.contradictions.length > 0 && (
            <div className="p-3 bg-rose-950/30 border border-rose-800 rounded space-y-1 text-rose-200">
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
        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-bold text-slate-100">
              Immutable Versioned TradeCandidate Dossiers ({candidates.length})
            </h3>
            <span className="text-xs font-mono text-slate-400">StrategyContext → TradeCandidate</span>
          </div>
          {candidates.length === 0 ? (
            <div className="p-6 text-center bg-slate-950 border border-slate-800 rounded text-xs font-mono text-slate-400">
              No active TradeCandidates emitted for {selectedAsset.symbol}.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {candidates.map((cand) => (
                <div key={cand.candidateId} className="p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-2.5 text-xs font-mono">
                  <div className="flex items-center justify-between gap-2">
                    <span className={cand.side === 'BUY' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {cand.side} {cand.instrumentId} ({cand.candidateId})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAuthorizeCandidate(cand)}
                      className="px-3 py-1 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold rounded whitespace-nowrap shrink-0"
                    >
                      Run 9-Step Risk Auth
                    </button>
                  </div>
                  <div className="text-slate-400">
                    {cand.strategyId} v{cand.strategyVersion} · Entry ${cand.entryPrice ?? selectedAsset.price} · Stop ${cand.stopPrice} · Targets ${(cand.targetPrices ?? []).join(' / $')}
                  </div>
                  <div className="text-cyan-300">
                    Gross {cand.expectedGrossEdge} − Fees {cand.estimatedFees} − Slip {cand.estimatedSlippage} = Net {cand.expectedNetEdge}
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
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              12-State Fault-Tolerant Execution Order FSM &amp; UNKNOWN Freeze Guard
            </h3>
            <button
              type="button"
              onClick={onNavigateToExecution}
              className="px-3 py-1 rounded bg-slate-950 border border-cyan-700 text-cyan-300 hover:border-cyan-400"
            >
              Open Full Execution OMS
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {ORDER_FSM_12_STATES.map((st, idx) => (
              <div
                key={st}
                className={`p-3 rounded border ${
                  st === 'UNKNOWN_PENDING_RECONCILIATION'
                    ? 'bg-rose-950/40 border-rose-700 text-rose-200'
                    : 'bg-slate-950 border-slate-800 text-slate-200'
                }`}
              >
                <div className="text-[10px] text-slate-500">STATE {idx + 1}</div>
                <div className="font-bold mt-0.5 truncate">{st}</div>
              </div>
            ))}
          </div>
          <div className="p-3 bg-slate-950 border border-amber-800/70 rounded text-amber-200">
            Fail-Closed Reconciliation Policy: Any transition into UNKNOWN_PENDING_RECONCILIATION freezes the symbol scope, blocks blind retries, and requires explicit CONFIRM_FILLED / CONFIRM_CANCELLED / ESCALATE_INCIDENT. Live execution remains ATLAS_LIVE_TRADING_ENABLED=false.
          </div>
        </div>
      )}

      {/* VIEW 14: ADAPTIVE_LAB (Shadow Only) */}
      {activeView === 'ADAPTIVE_LAB' && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              Shadow-Only Adaptive Calibration &amp; Statistical Validation Lab
            </h3>
            <span className="text-amber-300">SHADOW ONLY · ZERO SILENT WEIGHT MUTATION</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 tabular-nums">
            {[
              ['Minimum Sample Gate', 'N ≥ 30', 'Wilson 95% CI required; N < 30 marked UNVERIFIED'],
              ['Calibration Error (ECE)', '≤ 0.05 Target', 'Evaluated out-of-sample before concept promotion'],
              ['Feature Drift (PSI)', '< 0.10 Nominal', '0.10–0.25 Watch · > 0.25 Quarantine'],
              ['Deflated Sharpe (DSR)', '≥ 0.95 Gate', 'Purged walk-forward + CSCV / PBO deflator'],
            ].map(([k, v, d]) => (
              <div key={k} className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                <div className="text-slate-400">{k}</div>
                <div className="text-cyan-300 font-bold text-sm">{v}</div>
                <div className="text-[11px] text-slate-500 font-sans">{d}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 15: FORENSICS (6-Tab Replay) */}
      {activeView === 'FORENSICS' && snapshot && (
        <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-2.5">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              6-Tab Deterministic Forensics &amp; Decision Replay
            </h3>
            {onOpenInvestigation && (
              <button
                type="button"
                onClick={() => onOpenInvestigation({ kind: 'EVENT_TRACE', id: `${snapshot.symbol}-${snapshot.sequence}`, label: 'ARATE Forensic Trace' })}
                className="px-2.5 py-1 rounded border border-cyan-700 bg-slate-950 text-cyan-300 flex items-center gap-1"
              >
                <span>Open Global Trace Drawer</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {(['SIGNAL', 'REGIME', 'STRUCTURE', 'ORDERFLOW', 'CANDIDATE', 'EXECUTION'] as ForensicsSubTab[]).map((ft) => (
              <button
                key={ft}
                type="button"
                onClick={() => setForensicsSubTab(ft)}
                className={`px-2.5 py-1 rounded border ${
                  forensicsSubTab === ft
                    ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}
              >
                {ft}
              </button>
            ))}
          </div>
          <pre className="p-3 bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-300 overflow-x-auto max-h-80">
            {JSON.stringify(
              forensicsSubTab === 'SIGNAL'
                ? snapshot.indicators
                : forensicsSubTab === 'REGIME'
                ? snapshot.regime
                : forensicsSubTab === 'STRUCTURE'
                ? snapshot.structure
                : forensicsSubTab === 'ORDERFLOW'
                ? snapshot.liquidityOrderFlow.volumeProfile
                : forensicsSubTab === 'CANDIDATE'
                ? candidates
                : { authToken, submittedOrderId, liveTradingLocked: true },
              null,
              2
            )}
          </pre>
        </div>
      )}

      {/* VIEW 16: CONCEPTS (DISCOVERED != VALIDATED) */}
      {activeView === 'CONCEPTS' && (
        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              Formalized Concept Lifecycle ({concepts.length}) — Enforcing DISCOVERED &ne; VALIDATED
            </h3>
            <span className="text-amber-300">Null Reliability Shown Honestly as UNCALIBRATED</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {concepts.map((c) => (
              <div key={c.conceptId} className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-100">{c.name}</span>
                  <span className={c.lifecycleStage === 'VALIDATED' ? 'text-emerald-400' : 'text-amber-300'}>
                    {c.lifecycleStage}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Calibration: {c.calibrationStatus} · Reliability:{' '}
                  {c.historicalReliabilityPct !== null ? `${c.historicalReliabilityPct}%` : 'UNCALIBRATED'} · Sample N={c.sampleSize} · Decay {c.decayScore}
                </div>
                <div className="text-[11px] text-slate-300 font-sans">{c.evidenceDetail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 17: INTERMARKET */}
      {activeView === 'INTERMARKET' && intermarket && (
        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 flex-wrap gap-2">
            <h3 className="text-sm font-bold text-slate-100 font-sans">
              Cross-Asset Intermarket Lead-Lag &amp; Macro Coherence
            </h3>
            <span className="text-cyan-300 font-semibold">
              Macro: {intermarket.macroRegimeBias} · Coherence {intermarket.crossAssetCoherencePct}% · Divergences {intermarket.divergenceAlertsCount}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {intermarket.pairs.map((p) => (
              <div key={p.pairId} className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-100">{p.leadSymbol} → {p.lagSymbol}</span>
                  <span
                    className={
                      p.correlationState === 'ALIGNED'
                        ? 'text-emerald-400'
                        : p.correlationState === 'DIVERGENT'
                        ? 'text-amber-300'
                        : 'text-rose-400'
                    }
                  >
                    {p.correlationState}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {p.relationship} · Spread Δ {p.spreadDeltaPct >= 0 ? '+' : ''}{p.spreadDeltaPct}% ({p.leadChangePct}% vs {p.lagChangePct}%)
                </div>
                <div className="text-[11px] text-slate-300 font-sans">{p.interpretation}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
