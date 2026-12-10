import React, { useEffect, useState } from 'react';
import {
  AIAgent,
  AgentRole,
  Candle,
  MarketAsset,
  OrderBookEntry,
  Strategy,
  TradeTick,
} from '../types/atlas';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type {
  QuantOverviewPayload,
  EnsembleAlphaWeights,
} from '../domain/quantAnalytics';
import type { NormalizedTickRecord } from '../domain/marketInfrastructure';
import type {
  IntelligenceTaxonomyDomain,
  ProvenanceRecord,
  StrategyDependencyEvaluation,
  TradeIntelligenceDossier,
  TradingHorizon,
} from '../domain/totalMarketIntelligence';
import { TradingIntelligencePillarsPanel } from './TradingIntelligencePillarsPanel';
import { CieeDossierInspector } from './CieeDossierInspector';
import { LiquidityAuctionWorkspace } from './LiquidityAuctionWorkspace';
import { GeminiResearchGatewayPanel } from './GeminiResearchGatewayPanel';
import { CognitiveIntelligencePanel } from './CognitiveIntelligencePanel';
import { ProvenanceBadge } from './ProvenanceBadge';
import { MasterChartRegistry } from './charts/MasterChartRegistry';
import { MicrostructureSuite } from './charts/MicrostructureSuite';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import { AaciNaturalLanguageBar } from './aaci/AaciNaturalLanguageBar';
import { AaciWhatMattersNow } from './aaci/AaciWhatMattersNow';
import { AaciAgentActivityPanel } from './aaci/AaciAgentActivityPanel';
import {
  BrainCircuit,
  Cpu,
  ShieldCheck,
  Send,
  RefreshCw,
  Sliders,
  Activity,
  BarChart3,
  Layers,
  GitBranch,
  AlertTriangle,
  BookOpen,
  Compass,
  Database,
  Lock,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';

type IntelSubTab =
  | 'DOCTRINE_DOSSIER'
  | 'CIEE_DOSSIER'
  | 'LIQUIDITY_AUCTION'
  | 'INTEL_PILLARS'
  | 'PROVENANCE_REGISTRY'
  | 'QUANT_CORE'
  | 'MICROSTRUCTURE'
  | 'MULTI_AGENT'
  | 'SUPERVISORY_AACI'
  | 'GEMINI_RESEARCH'
  | 'COGNITIVE_LINEAGE'
  | 'MLOPS_REGISTRY';

type ExplanationLevel = 'FOUNDATIONAL' | 'PROFESSIONAL' | 'QUANTITATIVE';

interface AIIntelligenceCentreProps {
  agents: AIAgent[];
  onRefreshAgent: (role: AgentRole) => void;
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  onRecordQuantAudit: (action: string, details: string, isDriftIncident?: boolean) => void;
  strategies?: Strategy[];
  onNavigateToExecution?: () => void;
  candles?: Candle[];
  orderBook?: { bids: OrderBookEntry[]; asks: OrderBookEntry[] };
  recentTrades?: TradeTick[];
  recentTicks?: NormalizedTickRecord[];
  subViewTrigger?: { key?: string; ts: number } | null;
}

export const AIIntelligenceCentre: React.FC<AIIntelligenceCentreProps> = ({
  agents,
  onRefreshAgent,
  assets,
  selectedAsset,
  onSelectAsset,
  onRecordQuantAudit,
  strategies,
  onNavigateToExecution,
  candles = [],
  orderBook = { bids: [], asks: [] },
  recentTrades = [],
  recentTicks = [],
  subViewTrigger = null,
}) => {
  const { sessionVersion, isAuthenticated, openAuthModal } = useAuth();
  const [subTab, setSubTab] = useState<IntelSubTab>('DOCTRINE_DOSSIER');

  useEffect(() => {
    const key = subViewTrigger?.key;
    if (
      key === 'DOCTRINE_DOSSIER' ||
      key === 'CIEE_DOSSIER' ||
      key === 'LIQUIDITY_AUCTION' ||
      key === 'INTEL_PILLARS' ||
      key === 'PROVENANCE_REGISTRY' ||
      key === 'QUANT_CORE' ||
      key === 'MICROSTRUCTURE' ||
      key === 'MULTI_AGENT' ||
      key === 'SUPERVISORY_AACI' ||
      key === 'GEMINI_RESEARCH' ||
      key === 'COGNITIVE_LINEAGE' ||
      key === 'MLOPS_REGISTRY'
    ) {
      setSubTab(key);
    }
  }, [subViewTrigger]);
  const [timeframe, setTimeframe] = useState<'1M' | '5M' | '15M' | '1H' | '1D'>('15M');
  const mccAaci = useMccTelemetry({
    symbol: selectedAsset.symbol,
    timeframe,
    includeAaci: subTab === 'SUPERVISORY_AACI',
    pollIntervalMs: subTab === 'SUPERVISORY_AACI' ? 4000 : 0,
  });
  const [horizon, setHorizon] = useState<TradingHorizon>('INTRADAY');
  const [explanationLevel, setExplanationLevel] = useState<ExplanationLevel>('PROFESSIONAL');
  const [simulateMissingEvidence, setSimulateMissingEvidence] = useState<boolean>(false);
  const [dossier, setDossier] = useState<TradeIntelligenceDossier | null>(null);
  const [loadingDossier, setLoadingDossier] = useState<boolean>(true);
  const [provenanceData, setProvenanceData] = useState<{
    taxonomy: IntelligenceTaxonomyDomain[];
    provenanceLedger: ProvenanceRecord[];
    strategyDependencies: StrategyDependencyEvaluation[];
  } | null>(null);

  const [quantData, setQuantData] = useState<QuantOverviewPayload | null>(null);
  const [loadingQuant, setLoadingQuant] = useState<boolean>(true);
  const [quantError, setQuantError] = useState<string | null>(null);

  const [activeAgentRole, setActiveAgentRole] = useState<AgentRole>('MARKET_INTEL');
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [synthesisOutput, setSynthesisOutput] = useState<{
    role: string;
    text: string;
    timestamp: string;
    provider?: string;
    modelUsed?: string;
    executionStatus?: string;
    isFallback?: boolean;
    fallbackReason?: string | null;
    latencyMs?: number;
    tokenUsage?: { promptTokens: number; candidatesTokens: number; totalTokens: number } | null;
    sourceSnapshotId?: string;
  } | null>(null);

  const [aiVerifyStatus, setAiVerifyStatus] = useState<{
    configured: boolean;
    lastExecutionStatus: string;
    lastProvider: string | null;
    lastModelUsed: string | null;
    lastLatencyMs: number | null;
    lastFallbackReason: string | null;
    liveCallCount: number;
    fallbackCallCount: number;
  } | null>(null);
  const [isProbingAi, setIsProbingAi] = useState<boolean>(false);

  const [isRunningConsensus, setIsRunningConsensus] = useState<boolean>(false);
  const [consensusReport, setConsensusReport] = useState<{
    id: string;
    symbol: string;
    verdict: string;
    confidencePct: number;
    expectedEdgeBps: number;
    regime: string;
    vpinToxicity: number;
    provider?: string;
    model?: string;
    modelUsed: string;
    executionStatus?: string;
    isFallback?: boolean;
    fallbackReason?: string | null;
    latencyMs?: number;
    tokenUsage?: { promptTokens: number; candidatesTokens: number; totalTokens: number } | null;
    sourceSnapshotId?: string;
    memo: string;
    timestamp: string;
  } | null>(null);

  const [weightDraft, setWeightDraft] = useState<EnsembleAlphaWeights>({
    statArb: 35,
    microstructureMm: 30,
    macroTrend: 20,
    volSurfaceArb: 15,
  });
  const [weightsFeedback, setWeightsFeedback] = useState<string | null>(null);
  const [registryBusyId, setRegistryBusyId] = useState<string | null>(null);
  const [hoveredCorr, setHoveredCorr] = useState<{ row: number; col: number } | null>(null);
  const [fundamentalAsOfUtc, setFundamentalAsOfUtc] = useState<string>('');
  const [syncingFundamentals, setSyncingFundamentals] = useState<boolean>(false);
  const [fundamentalFeedback, setFundamentalFeedback] = useState<string | null>(null);
  const [fundamentalOverview, setFundamentalOverview] = useState<{
    sources: Array<{
      sourceId: string;
      upstreamOriginId: string;
      displayName: string;
      license: string;
      redistributionAllowed: boolean;
      enabled: boolean;
    }>;
    observations: Array<{
      observationId: string;
      seriesId: string;
      sourceId: string;
      upstreamOriginId: string;
      canonicalSymbol: string;
      normalizedValue: number | string;
      normalizedUnit: string;
      publishedAtIso: string;
      status: string;
      epistemicStatus: string;
    }>;
    eventEvaluation?: {
      phase: string;
      clusterEscalated: boolean;
      reasons: string[];
    };
    fundamentalSection?: {
      completenessStatus: string;
      independentOriginCount: number;
      originIds: string[];
      activeEventRiskPhase: string;
    };
  } | null>(null);

  const loadFundamentalOverview = async (
    asOfOverride?: string,
    isCancelled?: () => boolean
  ) => {
    try {
      const effectiveAsOf = asOfOverride !== undefined ? asOfOverride : fundamentalAsOfUtc;
      const qs = new URLSearchParams({ symbol: selectedAsset.symbol });
      if (effectiveAsOf.trim()) {
        qs.set('asOfUtc', effectiveAsOf.trim());
      }
      const res = await authorizedFetch(`/api/fundamental/overview?${qs.toString()}`);
      if (isCancelled?.()) return;
      if (res.ok) {
        const data = await safeParseJson<NonNullable<typeof fundamentalOverview> & { success?: boolean }>(
          res
        );
        if (!isCancelled?.() && data.success) {
          setFundamentalOverview({
            sources: data.sources ?? [],
            observations: data.observations ?? [],
            eventEvaluation: data.eventEvaluation,
            fundamentalSection: data.fundamentalSection,
          });
        }
      }
    } catch {
      // Preserve last loaded state if transient error
    }
  };

  const handleSyncFundamentals = async () => {
    setSyncingFundamentals(true);
    setFundamentalFeedback(null);
    try {
      const res = await authorizedFetch('/api/fundamental/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cadence: 'ALL' }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        error?: string;
        summary?: { recordedCount: number; quarantinedCount: number };
      }>(res);
      if (!res.ok || !data.success) {
        setFundamentalFeedback(data.error || `Sync rejected (HTTP ${res.status})`);
      } else {
        setFundamentalFeedback(
          `Tier-1 sync complete: +${data.summary?.recordedCount ?? 0} observation(s) recorded`
        );
        await Promise.all([loadFundamentalOverview(), loadDoctrineDossier(true)]);
      }
    } catch (err) {
      setFundamentalFeedback(err instanceof Error ? err.message : 'Tier-1 sync failed');
    } finally {
      setSyncingFundamentals(false);
    }
  };

  const loadDoctrineDossier = async (silent: boolean = false, isCancelled?: () => boolean) => {
    if (!silent) setLoadingDossier(true);
    try {
      const res = await authorizedFetch(
        `/api/intelligence/dossier?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}&horizon=${encodeURIComponent(horizon)}${simulateMissingEvidence ? '&simulateMissing=1' : ''}`
      );
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setDossier(null);
        return;
      }
      if (res.ok) {
        const data = await safeParseJson<{ success?: boolean; dossier?: TradeIntelligenceDossier }>(res);
        if (!isCancelled?.() && data.success && data.dossier) {
          setDossier(data.dossier);
        }
      }
    } catch {
      // Preserve last verified dossier on transient restart
    } finally {
      if (!silent && !isCancelled?.()) setLoadingDossier(false);
    }
  };

  const loadProvenanceRegistry = async (isCancelled?: () => boolean) => {
    try {
      const res = await authorizedFetch('/api/intelligence/provenance', {
        method: strategies && strategies.length > 0 ? 'POST' : 'GET',
        headers:
          strategies && strategies.length > 0
            ? { 'Content-Type': 'application/json' }
            : undefined,
        body:
          strategies && strategies.length > 0 ? JSON.stringify({ strategies }) : undefined,
      });
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setProvenanceData(null);
        return;
      }
      if (res.ok) {
        const data = await safeParseJson(res);
        if (!isCancelled?.() && data.success) {
          setProvenanceData({
            taxonomy: data.taxonomy ?? [],
            provenanceLedger: data.provenanceLedger ?? [],
            strategyDependencies: data.strategyDependencies ?? [],
          });
        }
      }
    } catch {
      // Ignore transient network errors
    }
  };

  const loadAiStatus = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setAiVerifyStatus(null);
      return;
    }
    try {
      const res = await authorizedFetch('/api/gemini/status');
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setAiVerifyStatus(null);
        return;
      }
      if (!res.ok) return;
      type AiStatusResponse = NonNullable<typeof aiVerifyStatus> & { success?: boolean };
      const data = await safeParseJson<AiStatusResponse>(res);
      if (!isCancelled?.() && data.success) setAiVerifyStatus(data);
    } catch {
      // Ignore transient errors
    }
  };

  const loadQuantOverview = async (silent: boolean = false, isCancelled?: () => boolean) => {
    if (!silent) setLoadingQuant(true);
    try {
      const res = await authorizedFetch(
        `/api/quant/overview?symbol=${encodeURIComponent(selectedAsset.symbol)}&timeframe=${encodeURIComponent(timeframe)}`
      );
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setQuantData(null);
        setQuantError(null);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await safeParseJson<QuantOverviewPayload & { success?: boolean }>(res);
      if (!isCancelled?.() && data.success) {
        setQuantData(data);
        setWeightDraft(data.weights);
        setQuantError(null);
      }
    } catch (err) {
      if (!isCancelled?.()) {
        setQuantError(err instanceof Error ? err.message : 'Unable to fetch quantitative snapshot');
      }
    } finally {
      if (!silent && !isCancelled?.()) setLoadingQuant(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    const syncAll = async (silent: boolean) => {
      await Promise.all([
        loadQuantOverview(silent, isCancelled),
        loadDoctrineDossier(silent, isCancelled),
        loadFundamentalOverview(undefined, isCancelled),
        !silent ? loadProvenanceRegistry(isCancelled) : Promise.resolve(),
      ]);
    };
    void syncAll(false);
    const interval = setInterval(() => {
      if (!cancelled) {
        void loadQuantOverview(true, isCancelled);
        void loadDoctrineDossier(true, isCancelled);
      }
    }, 3500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [selectedAsset.symbol, timeframe, horizon, simulateMissingEvidence, sessionVersion]);

  useEffect(() => {
    if (subTab === 'PROVENANCE_REGISTRY') {
      void loadProvenanceRegistry();
    } else if (subTab === 'MULTI_AGENT') {
      void loadAiStatus();
    }
  }, [subTab, strategies, sessionVersion]);

  const quickPrompts = [
    {
      label: 'Macro Catalyst Scan',
      role: 'MARKET_INTEL' as AgentRole,
      prompt: `Evaluate macro liquidity flows, cross-asset correlations, and event catalysts for ${selectedAsset.symbol}.`,
    },
    {
      label: 'OU Mean-Reversion & Vol Surface',
      role: 'QUANT_ENGINE' as AgentRole,
      prompt: `Analyze OU half-life, rolling Z-score, RSI(14), and 30D IV-RV risk premium for ${selectedAsset.symbol}.`,
    },
    {
      label: 'L2 OFI & VPIN Toxicity',
      role: 'PATTERN_RECOG' as AgentRole,
      prompt: `Audit L2 orderbook depth imbalance, passive absorption walls, and VPIN toxicity for ${selectedAsset.symbol}.`,
    },
    {
      label: 'VaR 99% Pre-Trade Veto',
      role: 'RISK_GUARDIAN' as AgentRole,
      prompt: `Audit ${selectedAsset.symbol} position sizing against VaR 99%, realized vol, and kill-switch posture.`,
    },
  ];

  const handleRunSynthesis = async (roleOverride?: AgentRole, promptOverride?: string) => {
    const role = roleOverride || activeAgentRole;
    const prompt = promptOverride || customPrompt;

    setIsGenerating(true);
    try {
      const res = await authorizedFetch('/api/gemini/agent-reasoning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentRole: role,
          assetSymbol: selectedAsset.symbol,
          marketContext: 'Live WebSocket telemetry + Stage 3 Quant Overview',
          question: prompt || undefined,
        }),
      });

      const data = await safeParseJson(res);
      if (!res.ok) {
        setQuantError(data.reason || data.error || `HTTP ${res.status}`);
      } else if (data.success) {
        setQuantError(null);
        setSynthesisOutput({
          role: data.agent,
          text: data.text,
          timestamp: new Date().toLocaleTimeString(),
          provider: data.provider,
          modelUsed: data.model ?? data.modelUsed,
          executionStatus: data.executionStatus,
          isFallback: data.isFallback,
          fallbackReason: data.fallbackReason,
          latencyMs: data.latencyMs,
          tokenUsage: data.tokenUsage ?? null,
          sourceSnapshotId: data.sourceSnapshotId,
        });
        void loadAiStatus();
      }
    } catch (err) {
      setQuantError(err instanceof Error ? err.message : 'Failed to trigger agent synthesis.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleProbeGeminiProvider = async () => {
    setIsProbingAi(true);
    try {
      const res = await authorizedFetch('/api/gemini/verify', { method: 'POST' });
      const data = await safeParseJson(res);
      if (!res.ok) {
        setQuantError(data.reason || data.error || `HTTP ${res.status}`);
      } else if (data.success && data.telemetry) {
        setAiVerifyStatus(data.telemetry);
        setQuantError(null);
        onRecordQuantAudit(
          'AI_PROVIDER_VERIFIED',
          `${data.verification.executionStatus} (${data.verification.provider}/${data.verification.modelUsed}, ${data.verification.latencyMs}ms)`,
          Boolean(data.verification.isFallback)
        );
      }
    } catch (err) {
      setQuantError(err instanceof Error ? err.message : 'AI provider probe failed');
    } finally {
      setIsProbingAi(false);
    }
  };

  const handleRunConsensus = async () => {
    setIsRunningConsensus(true);
    try {
      const res = await authorizedFetch('/api/quant/consensus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: selectedAsset.symbol }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        setQuantError(data.reason || data.error || `HTTP ${res.status}`);
      } else if (data.success && data.consensus) {
        setQuantError(null);
        setConsensusReport(data.consensus);
        onRecordQuantAudit(
          '4_AGENT_CONSENSUS_RUN',
          `${data.consensus.symbol} verdict ${data.consensus.verdict} (${data.consensus.confidencePct}% conf, ${data.consensus.expectedEdgeBps} bps edge)`,
          false
        );
      }
    } catch (err) {
      setQuantError(err instanceof Error ? err.message : 'Multi-agent consensus failed.');
    } finally {
      setIsRunningConsensus(false);
    }
  };

  const handleApplyWeights = async () => {
    try {
      const res = await authorizedFetch('/api/quant/weights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...weightDraft, symbol: selectedAsset.symbol }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        setWeightsFeedback(data.reason || data.error || `HTTP ${res.status}`);
      } else if (data.success && data.overview) {
        setQuantData(data.overview);
        setWeightDraft(data.weights);
        setWeightsFeedback(
          `Ensemble weights normalized: ${data.weights.statArb}% / ${data.weights.microstructureMm}% / ${data.weights.macroTrend}% / ${data.weights.volSurfaceArb}%`
        );
        onRecordQuantAudit(
          'ENSEMBLE_WEIGHTS_UPDATED',
          `Stat-Arb ${data.weights.statArb}%, Micro MM ${data.weights.microstructureMm}%, Macro ${data.weights.macroTrend}%, Vol ${data.weights.volSurfaceArb}%`,
          false
        );
      }
    } catch (err) {
      setWeightsFeedback(err instanceof Error ? err.message : 'Failed to update weights');
    }
  };

  const handleModelAction = async (
    modelId: string,
    action: 'PROMOTE_CHAMPION' | 'DEMOTE_SHADOW' | 'RECALIBRATE' | 'SIMULATE_DRIFT_SPIKE'
  ) => {
    setRegistryBusyId(modelId);
    try {
      const res = await authorizedFetch(`/api/quant/models/${encodeURIComponent(modelId)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        setQuantError(data.reason || data.error || `Model action failed (HTTP ${res.status})`);
        return;
      }
      setQuantError(null);
      setQuantData((prev) =>
        prev
          ? {
              ...prev,
              models: data.models,
              featureDrift: data.featureDrift,
            }
          : prev
      );
      onRecordQuantAudit(
        `MODEL_${action}`,
        `${modelId} updated (${action}) · Max PSI=${data.model?.maxPsiDrift ?? 'n/a'}`,
        Boolean(data.driftIncident)
      );
    } catch (err) {
      setQuantError(err instanceof Error ? err.message : 'Model registry action error.');
    } finally {
      setRegistryBusyId(null);
    }
  };

  const signal = quantData?.selectedSignal;
  const micro = quantData?.microstructure;

  const corrBgClass = (val: number, isDiag: boolean) => {
    if (isDiag) return 'bg-slate-800 text-slate-200';
    if (val >= 0.65) return 'bg-emerald-950/80 text-emerald-300';
    if (val >= 0.25) return 'bg-emerald-950/40 text-emerald-400';
    if (val <= -0.5) return 'bg-rose-950/80 text-rose-300';
    if (val <= -0.2) return 'bg-rose-950/40 text-rose-400';
    return 'bg-slate-900/80 text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls Strip */}
      <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BrainCircuit className="w-5 h-5 text-cyan-400" />
              <h2 className="text-base font-bold text-slate-100">
                Quantitative &amp; Analytical Intelligence Centre
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Real-time OU mean-reversion, volatility term structure, L2 order flow toxicity, cross-asset correlations, and multi-agent Gemini 4 Hydrogen synthesis.
            </p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={selectedAsset.symbol}
              onChange={(e) => {
                const found = assets.find((a) => a.symbol === e.target.value);
                if (found) onSelectAsset(found);
              }}
              aria-label="Select Asset for Quantitative Analysis"
              className="px-3 py-1.5 text-xs font-mono bg-slate-950 border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {assets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  {a.symbol} · {a.category}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded">
              {(['1M', '5M', '15M', '1H', '1D'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                    timeframe === tf
                      ? 'bg-slate-800 text-cyan-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-slate-800/80">
          <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-md overflow-x-auto">
            {(
              [
                { id: 'DOCTRINE_DOSSIER', label: 'Doctrine Dossier' },
                { id: 'CIEE_DOSSIER', label: 'CIEE Concepts & Utility' },
                { id: 'LIQUIDITY_AUCTION', label: 'Liquidity & Auction (ALAI + IBFI)' },
                { id: 'INTEL_PILLARS', label: '7-Pillar Intelligence' },
                { id: 'PROVENANCE_REGISTRY', label: 'Provenance & Strategy Map' },
                { id: 'QUANT_CORE', label: 'Quant & Regime Core' },
                { id: 'MICROSTRUCTURE', label: 'Microstructure & Correlations' },
                { id: 'MULTI_AGENT', label: 'Multi-Agent AI Desk' },
                { id: 'SUPERVISORY_AACI', label: 'AACI Supervisory' },
                { id: 'GEMINI_RESEARCH', label: 'Gemini Research Gateway' },
                { id: 'COGNITIVE_LINEAGE', label: 'Cognitive Calibration & KG' },
                { id: 'MLOPS_REGISTRY', label: 'Model Registry & MLOps' },
              ] as { id: IntelSubTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  subTab === t.id
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {signal && micro && (
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
              <span>Regime: <strong className="text-slate-200">{signal.regime}</strong></span>
              <span>·</span>
              <span>OFI: <strong className={micro.orderFlowImbalancePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{micro.orderFlowImbalancePct >= 0 ? '+' : ''}{micro.orderFlowImbalancePct}%</strong></span>
              <span>·</span>
              <span>Edge: <strong className={signal.expectedEdgeBps >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{signal.expectedEdgeBps >= 0 ? '+' : ''}{signal.expectedEdgeBps} bps</strong></span>
            </div>
          )}
        </div>
      </div>

      {quantError && (
        <div className="p-3 bg-rose-950/40 border border-rose-800 rounded-lg text-xs font-mono text-rose-300 flex items-center justify-between">
          <span>Quantitative engine sync error: {quantError}</span>
          <button
            type="button"
            onClick={() => void loadQuantOverview(false)}
            className="px-3 py-1 bg-slate-900 border border-rose-700 rounded text-rose-200 hover:bg-rose-900/40 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* TAB 0: 7-Pillar Trading Intelligence Hierarchy (Asset Classes, Cross-Market & Global Orchestrator) */}
      {subTab === 'INTEL_PILLARS' && (
        <TradingIntelligencePillarsPanel onRecordQuantAudit={onRecordQuantAudit} />
      )}

      {/* TAB 0B: CIEE 15-Family Concept Inventory & 4-Way Utility Pipeline */}
      {subTab === 'CIEE_DOSSIER' && (
        <CieeDossierInspector selectedAsset={selectedAsset} timeframe={timeframe} />
      )}

      {/* TAB 0C: ALAI Liquidity & Auction + IBFI Institutional Behaviour Intelligence */}
      {subTab === 'LIQUIDITY_AUCTION' && (
        <LiquidityAuctionWorkspace
          selectedAsset={selectedAsset}
          timeframe={timeframe}
          onRecordQuantAudit={onRecordQuantAudit}
        />
      )}

      {/* TAB 0A: Trade Intelligence Dossier (Total Market Intelligence Doctrine v1.0) */}
      {subTab === 'DOCTRINE_DOSSIER' && (
        <div className="space-y-6">
          {/* Horizon Controls, Abstention Simulator & Execution Shortcut */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono text-slate-400">Horizon:</span>
              <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded">
                {(['INTRADAY', 'SWING', 'POSITION', 'STRUCTURAL'] as TradingHorizon[]).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHorizon(h)}
                    className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                      horizon === h
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setSimulateMissingEvidence((prev) => !prev)}
                className={`px-3 py-1.5 text-xs font-mono rounded border transition-colors whitespace-nowrap shrink-0 ${
                  simulateMissingEvidence
                    ? 'bg-rose-950/70 border-rose-700 text-rose-300 font-semibold'
                    : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-amber-500'
                }`}
              >
                {simulateMissingEvidence ? 'Blackout Test Active (Restore)' : 'Test Evidence Blackout'}
              </button>

              <button
                type="button"
                onClick={() => {
                  void loadDoctrineDossier(false);
                  void loadProvenanceRegistry();
                }}
                className="px-3 py-1.5 text-xs font-mono rounded border border-slate-700 bg-slate-950 text-slate-300 hover:border-cyan-500 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Dossier</span>
              </button>

              {onNavigateToExecution && (
                <button
                  type="button"
                  onClick={onNavigateToExecution}
                  className="px-3 py-1.5 text-xs font-mono rounded border border-slate-700 bg-slate-950 text-cyan-300 hover:border-cyan-500 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Execution Desk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {loadingDossier && !dossier ? (
            <div className="p-8 bg-slate-900/60 border border-slate-800 rounded-lg text-center text-xs font-mono text-slate-400">
              Compiling 12-domain Trade Intelligence Dossier for {selectedAsset.symbol}...
            </div>
          ) : dossier ? (
            <>
              {/* Doctrine Decision & Risk Authority Banner */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div
                  className={`lg:col-span-7 p-4 rounded-lg border space-y-2.5 ${
                    dossier.recommendation === 'ACTIONABLE'
                      ? 'bg-emerald-950/20 border-emerald-800/80'
                      : dossier.recommendation === 'CAUTION_REDUCED'
                      ? 'bg-amber-950/20 border-amber-800/80'
                      : 'bg-rose-950/30 border-rose-800/80'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      {dossier.recommendation === 'ACTIONABLE' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : dossier.recommendation === 'ABSTAIN_NO_ACTION' ? (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      )}
                      <span className="text-sm font-bold font-mono text-slate-100">
                        {dossier.recommendation}
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        · {dossier.dossierId} · Bias {dossier.directionalThesis}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-mono">
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      <span
                        className={
                          dossier.riskAuthorityClear ? 'text-emerald-400' : 'text-rose-400 font-semibold'
                        }
                      >
                        {dossier.riskAuthorityClear ? 'Risk Authority Clear' : 'Risk Boundary Restricted'}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{dossier.riskAuthorityNote}</p>

                  {dossier.abstentionReasons.length > 0 && (
                    <div className="p-2.5 bg-slate-950/80 border border-rose-900/70 rounded text-xs font-mono text-rose-300 space-y-1">
                      <div className="font-semibold text-rose-200">
                        Explicit Abstention Triggers (AUTO Execution Blocked):
                      </div>
                      {dossier.abstentionReasons.map((r, i) => (
                        <div key={i}>• {r}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-slate-400">Verified Coverage</div>
                    <div
                      className={`text-lg font-bold mt-1 ${
                        dossier.coveragePct >= 75 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {dossier.coveragePct}%
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {dossier.verifiedDomainsCount}/{dossier.applicableDomainsCount} applicable domains
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-slate-400">Freshness SLA</div>
                    <div className="text-lg font-bold text-slate-100 mt-1">
                      {dossier.freshnessScorePct}%
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {dossier.staleOrMissingCount} stale/missing domains
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-slate-400">Net Directional Edge</div>
                    <div
                      className={`text-lg font-bold mt-1 ${
                        dossier.expectedNetEdgeBps >= 0.5 ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {dossier.expectedNetEdgeBps >= 0 ? '+' : ''}
                      {dossier.expectedNetEdgeBps} bps
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {dossier.directionalThesis} magnitude after spread &amp; fee
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-slate-400">Reproducibility Hash</div>
                    <div className="text-sm font-bold text-cyan-300 mt-1.5">
                      {dossier.provenance.reproducibilityHash}
                    </div>
                    <div className="text-slate-500 mt-0.5 truncate">
                      {dossier.provenance.inputsDigest}
                    </div>
                  </div>
                </div>
              </div>

              {/* Multi-Level Explanation Engine (Foundational / Professional / Quantitative) */}
              <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      Unified Multi-Level Explanation Engine ({dossier.symbol})
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded">
                    {(
                      [
                        { id: 'FOUNDATIONAL', label: 'Level 1 · Foundational' },
                        { id: 'PROFESSIONAL', label: 'Level 2 · Professional' },
                        { id: 'QUANTITATIVE', label: 'Level 3 · Institutional / Quant' },
                      ] as { id: ExplanationLevel; label: string }[]
                    ).map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setExplanationLevel(lvl.id)}
                        className={`px-3 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                          explanationLevel === lvl.id
                            ? 'bg-slate-800 text-cyan-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>
                </div>

                {explanationLevel === 'FOUNDATIONAL' && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="font-semibold text-sm text-slate-100">
                        {dossier.explanations.foundational.headline}
                      </div>
                      <span className="font-mono text-cyan-300">
                        {dossier.explanations.foundational.whyAbstainOrAct}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">1. What the Asset Is</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.whatAssetIs}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">2. What Makes Its Price Move</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.whatMovesPrice}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">3. What Current Market Condition Means</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.currentConditionMeaning}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">4. What the Important Indicators Show</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.importantIndicatorsShow}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1.5">
                        <div className="font-mono font-semibold text-cyan-300">5. What Could Make the Trade Succeed or Fail</div>
                        <div className="text-emerald-300 leading-relaxed">
                          <strong className="font-mono">Succeed:</strong>{' '}
                          {dossier.explanations.foundational.sections.whatCouldSucceedOrFail.succeedCase}
                        </div>
                        <div className="text-rose-300 leading-relaxed">
                          <strong className="font-mono">Fail:</strong>{' '}
                          {dossier.explanations.foundational.sections.whatCouldSucceedOrFail.failCase}
                        </div>
                      </div>
                      <div className="p-3 bg-slate-950 border border-rose-900/60 rounded space-y-1">
                        <div className="font-mono font-semibold text-rose-300">6. What the Potential Loss Is</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.potentialLoss}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {explanationLevel === 'PROFESSIONAL' && (
                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded font-mono text-slate-200 leading-relaxed">
                      {dossier.explanations.professional.executiveMemo}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">1. Multi-Timeframe Market Structure</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.multiTimeframeStructure}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">2. Fundamental Catalysts</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.fundamentalCatalysts}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">3. Technical Confluence</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.technicalConfluence}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">4. Volatility &amp; Liquidity</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.volatilityAndLiquidity}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">5. Risk/Reward &amp; Position Sizing</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.riskRewardAndSizing}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">6. Correlation &amp; Portfolio Impact</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.correlationAndPortfolioImpact}
                        </p>
                      </div>
                      <div className="md:col-span-2 lg:col-span-3 p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">7. Strategy Performance Under Different Regimes</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.regimeStrategyPerformance}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-slate-200">
                          Desk Counter-Thesis &amp; Drivers
                        </div>
                        {(dossier.explanations?.professional?.bullAndBearDrivers ?? []).map((d, idx) => (
                          <div key={idx} className="text-slate-300 leading-relaxed">
                            • {d}
                          </div>
                        ))}
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-slate-200">
                          Invalidation &amp; Execution Posture
                        </div>
                        {(dossier.explanations?.professional?.invalidationConditions ?? []).map((c, idx) => (
                          <div key={idx} className="text-slate-300 leading-relaxed">
                            • {c}
                          </div>
                        ))}
                        <div className="pt-1 font-mono text-amber-300 font-semibold">
                          Posture: {dossier.explanations.professional.executionPosture}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {explanationLevel === 'QUANTITATIVE' && (
                  <div className="space-y-3 text-xs">
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded font-mono text-cyan-300 flex items-center justify-between flex-wrap gap-2">
                      <span>{dossier.explanations.quantitative.statisticalProfile}</span>
                      <span className="text-slate-400">
                        {dossier.explanations.quantitative.reproducibilityNote}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">1. Stochastic Processes &amp; Inference</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.stochasticStatisticalInference}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">2. Options Surfaces &amp; Vol Risk Premium</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.optionsSurfaceAndVrp}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">3. Microstructure &amp; Order-Flow Toxicity</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.microstructureOrderFlowToxicity}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">4. Factor Models &amp; Cross-Asset Transmission</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.factorCrossAssetTransmission}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">5. Regime-Dependent Predictive Models</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.regimePredictiveModels}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">6. Bayesian Uncertainty &amp; Probabilistic Forecasts</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.bayesianProbabilisticForecast}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">7. Execution Optimization &amp; Market Impact</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.executionOptimizationImpact}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">8. Portfolio Optimization &amp; Tail-Risk</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.portfolioOptimizationTailRisk}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1">
                        <div className="font-mono font-semibold text-cyan-300">9. Model Drift, Overfitting &amp; OOS Validation</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.driftOverfittingOosValidation}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* FAD-001 Fundamental Provenance, Origin Independence & Bitemporal PIT Inspector */}
              <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Database className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      FAD-001 Fundamental Provenance &amp; Bitemporal PIT Vintage Ledger
                    </h3>
                    <ProvenanceBadge
                      tag={
                        dossier.fundamentalSection?.completenessStatus === 'COMPLETE'
                          ? 'LIVE'
                          : dossier.fundamentalSection?.completenessStatus === 'PARTIALLY_COMPLETE'
                          ? 'PAPER'
                          : dossier.fundamentalSection?.completenessStatus === 'STALE_EVIDENCE'
                          ? 'STALE'
                          : dossier.fundamentalSection?.completenessStatus === 'CONFLICTING_EVIDENCE'
                          ? 'UNVERIFIED'
                          : 'UNAVAILABLE'
                      }
                      label={dossier.fundamentalSection?.completenessStatus ?? 'UNAVAILABLE'}
                    />
                    <span className="text-xs font-mono text-slate-400">
                      RG-04:{' '}
                      <strong
                        className={
                          fundamentalOverview?.eventEvaluation?.phase === 'ACTIVE_WINDOW'
                            ? 'text-rose-400'
                            : fundamentalOverview?.eventEvaluation?.phase === 'PRE_EVENT' ||
                              fundamentalOverview?.eventEvaluation?.phase === 'POST_EVENT'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }
                      >
                        {fundamentalOverview?.eventEvaluation?.phase ?? 'CLEAR'}
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
                    <input
                      type="text"
                      value={fundamentalAsOfUtc}
                      onChange={(e) => setFundamentalAsOfUtc(e.target.value)}
                      placeholder="PIT asOfUtc ISO (optional)"
                      aria-label="Fundamental Point in Time UTC ISO filter"
                      className="px-2 py-1 bg-slate-950 border border-slate-700 rounded text-slate-200 w-52"
                    />
                    <button
                      type="button"
                      onClick={() => void loadFundamentalOverview()}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-slate-200"
                    >
                      Query PIT
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSyncFundamentals()}
                      disabled={syncingFundamentals}
                      className="px-2.5 py-1 bg-cyan-950/70 hover:bg-cyan-900/70 border border-cyan-600/70 rounded text-cyan-200 flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingFundamentals ? 'animate-spin' : ''}`} />
                      <span>{syncingFundamentals ? 'Syncing...' : 'Sync Tier-1 Sources'}</span>
                    </button>
                  </div>
                </div>

                {fundamentalFeedback && (
                  <div className="text-xs font-mono text-cyan-300">{fundamentalFeedback}</div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">Independent Upstream Origins</div>
                    <div className="text-lg font-bold text-slate-100 mt-0.5 tabular-nums">
                      {fundamentalOverview?.fundamentalSection?.independentOriginCount ?? 0}
                    </div>
                    <div className="text-slate-500 truncate">
                      {(fundamentalOverview?.fundamentalSection?.originIds ?? []).join(', ') ||
                        'No active Tier-1 print recorded yet'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">Bitemporal Vintage Prints</div>
                    <div className="text-lg font-bold text-slate-100 mt-0.5 tabular-nums">
                      {fundamentalOverview?.observations.length ?? 0}
                    </div>
                    <div className="text-slate-500">
                      {fundamentalAsOfUtc.trim()
                        ? `Zero-leakage asOf: ${fundamentalAsOfUtc.trim()}`
                        : 'Live active NDJSON ledger'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">Licensed Sources Registered</div>
                    <div className="text-lg font-bold text-slate-100 mt-0.5 tabular-nums">
                      {(fundamentalOverview?.sources ?? []).filter((s) => s.enabled).length} /{' '}
                      {fundamentalOverview?.sources.length ?? 0}
                    </div>
                    <div className="text-slate-500 truncate">
                      Strict origin deduplication &amp; license gates enforced
                    </div>
                  </div>
                </div>

                {(fundamentalOverview?.observations.length ?? 0) > 0 && (
                  <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950/70">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400 text-left">
                          <th className="py-1.5 px-2.5">Series</th>
                          <th className="py-1.5 px-2.5">Origin</th>
                          <th className="py-1.5 px-2.5">Value</th>
                          <th className="py-1.5 px-2.5">Epistemic</th>
                          <th className="py-1.5 px-2.5 text-right">Published (UTC)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {fundamentalOverview!.observations.slice(0, 6).map((obs) => (
                          <tr key={obs.observationId}>
                            <td className="py-1.5 px-2.5 text-slate-200 font-semibold">{obs.seriesId}</td>
                            <td className="py-1.5 px-2.5 text-cyan-300">{obs.upstreamOriginId}</td>
                            <td className="py-1.5 px-2.5 text-slate-100">
                              {String(obs.normalizedValue)} {obs.normalizedUnit}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-400">{obs.epistemicStatus}</td>
                            <td className="py-1.5 px-2.5 text-right text-slate-400">
                              {obs.publishedAtIso.slice(0, 19).replace('T', ' ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 12-Domain Evidence Quality & Freshness Matrix (Principle 4 & 5: Explicit Uncertainty & No Silent Omissions) */}
              <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">
                    12-Domain Evidence Quality, Epistemic Status &amp; Provenance Matrix
                  </h3>
                  <span className="text-xs font-mono text-slate-400">
                    No Silent Omissions · {dossier.uncertaintySummary}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 text-left">
                        <th className="py-2 pr-4">Domain</th>
                        <th className="py-2 pr-4">Quality State</th>
                        <th className="py-2 pr-4">Epistemic Tag</th>
                        <th className="py-2 pr-4">Observed / Computed Evidence</th>
                        <th className="py-2 text-right">Source &amp; SLA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 tabular-nums">
                      {dossier.evidenceMatrix.map((row) => (
                        <tr key={row.domainId} className="hover:bg-slate-800/20">
                          <td className="py-2.5 pr-4 font-semibold text-slate-200 whitespace-nowrap">
                            {row.label}
                          </td>
                          <td
                            className={`py-2.5 pr-4 font-semibold whitespace-nowrap ${
                              row.qualityState === 'VERIFIED'
                                ? 'text-emerald-400'
                                : row.qualityState === 'NOT_APPLICABLE'
                                ? 'text-slate-500'
                                : row.qualityState === 'CONFLICTING' ||
                                  row.qualityState === 'STALE' ||
                                  row.qualityState === 'CURATED_BASELINE'
                                ? 'text-amber-300'
                                : 'text-rose-400'
                            }`}
                          >
                            {row.qualityState}
                          </td>
                          <td className="py-2.5 pr-4 text-cyan-300 whitespace-nowrap">
                            {row.epistemicStatus}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-300 max-w-md">{row.summary}</td>
                          <td className="py-2.5 text-right text-slate-400 whitespace-nowrap">
                            <div>{row.sourceIdentity}</div>
                            <div className="text-slate-500">
                              {row.ageSec !== null
                                ? `${row.ageSec}s / SLA ${row.slaSec}s`
                                : `Curated / SLA ${row.slaSec}s`}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Asset-Class Fundamentals + Macro/Geopolitical/Behavioural + Contradictions/Gaps */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Asset-Specific Fundamentals & Applicability */}
                <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Compass className="w-4 h-4 text-cyan-400" />
                      <h3 className="text-sm font-semibold text-slate-100">
                        Asset-Specific Fundamentals ({dossier.category})
                      </h3>
                    </div>
                    <span className="text-xs font-mono text-slate-400">
                      {dossier.fundamentals.instrumentKind}
                    </span>
                  </div>

                  <div className="text-xs text-slate-300 leading-relaxed">
                    <strong className="text-slate-200">Primary Driver:</strong>{' '}
                    {dossier.fundamentals.primaryDriver}
                  </div>

                  <div className="space-y-2 text-xs font-mono">
                    {dossier.fundamentals.applicableMetrics.map((m, i) => (
                      <div
                        key={i}
                        className="p-2.5 bg-slate-950 border border-slate-800 rounded flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-slate-200 font-semibold">{m.label}</div>
                          <div className="text-slate-500">{m.source}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-cyan-300 font-semibold">{m.value}</div>
                          <div className="text-slate-500">{m.epistemicStatus}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {dossier.fundamentals.notApplicableMetrics.length > 0 && (
                    <div className="p-2.5 bg-slate-950 border border-slate-800 rounded text-xs space-y-1">
                      <div className="font-mono font-semibold text-slate-400">
                        Explicitly Not Applicable to {dossier.category}:
                      </div>
                      {dossier.fundamentals.notApplicableMetrics.map((na, idx) => (
                        <div key={idx} className="text-slate-400">
                          • <span className="text-slate-300">{na.metric}:</span> {na.reason}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="text-xs text-slate-400 space-y-1 pt-1">
                    <div className="font-mono text-slate-300 font-semibold">Explicit Limitations:</div>
                    {dossier.explicitLimitations.map((lim, idx) => (
                      <div key={idx}>• {lim}</div>
                    ))}
                  </div>
                </div>

                {/* Macro, Geopolitical, Derivatives & Behavioural Read */}
                <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Macro, Geopolitical, Derivatives &amp; Behavioural Flow
                    </h3>
                    <span className="text-xs font-mono text-slate-400">
                      Crowding: {dossier.behaviouralSentiment.crowdingState}
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    {dossier.macroGeopolitical.map((mg) => (
                      <div
                        key={mg.id}
                        className="p-2.5 bg-slate-950 border border-slate-800 rounded flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-semibold text-slate-200">{mg.factor}</div>
                          <div className="text-slate-400 mt-0.5">{mg.observedReading}</div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div
                            className={`font-semibold ${
                              mg.impactOnAsset === 'TAILWIND'
                                ? 'text-emerald-400'
                                : mg.impactOnAsset === 'HEADWIND'
                                ? 'text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {mg.impactOnAsset} ({mg.score >= 0 ? '+' : ''}
                            {mg.score.toFixed(2)})
                          </div>
                          <div className="text-slate-500">{mg.epistemicStatus}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="p-3 bg-slate-950 border border-slate-800 rounded text-xs space-y-1">
                    <div className="flex justify-between font-mono text-slate-200">
                      <span>Behavioural Proxy: {dossier.behaviouralSentiment.fearGreedProxyScore}/100</span>
                      <span>
                        OFI {dossier.behaviouralSentiment.orderFlowImbalancePct >= 0 ? '+' : ''}
                        {dossier.behaviouralSentiment.orderFlowImbalancePct}% · VPIN{' '}
                        {dossier.behaviouralSentiment.vpinToxicity}
                      </span>
                    </div>
                    <div className="text-slate-300">{dossier.behaviouralSentiment.narrativeSummary}</div>
                    <div className="text-slate-500 font-mono">
                      {dossier.behaviouralSentiment.epistemicDistinction}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 border border-slate-800 rounded text-xs font-mono space-y-1">
                    <div className="text-slate-300 font-semibold">
                      Derivatives &amp; Vol Term Structure ({dossier.derivativesSnapshot.tenorLabel})
                    </div>
                    <div className="text-slate-400">
                      {dossier.derivativesSnapshot.applicable
                        ? `IV ${dossier.derivativesSnapshot.impliedVolPct}% vs RV ${dossier.derivativesSnapshot.realizedVolPct}% · VRP ${dossier.derivativesSnapshot.vrpBps} bps`
                        : 'Volatility surface NOT_APPLICABLE for capped binary event payout.'}
                    </div>
                    <div className="text-slate-500">{dossier.derivativesSnapshot.fundingOrRollNote}</div>
                  </div>
                </div>
              </div>

              {/* Contradiction & Information Gap Detector */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Contradiction &amp; Counter-Thesis Detector ({dossier.contradictions.length})
                  </h3>
                  {dossier.contradictions.length === 0 ? (
                    <div className="p-4 bg-slate-950 border border-slate-800 rounded text-xs font-mono text-emerald-400">
                      No material counter-evidence contradicting current directional posture.
                    </div>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {dossier.contradictions.map((c) => (
                        <div
                          key={c.id}
                          className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1"
                        >
                          <div className="flex justify-between font-mono">
                            <span className="font-semibold text-slate-200">{c.sourceDomain}</span>
                            <span
                              className={
                                c.severity === 'CRITICAL'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-amber-300 font-semibold'
                              }
                            >
                              {c.severity}
                            </span>
                          </div>
                          <div className="text-slate-200">{c.counterEvidence}</div>
                          <div className="text-slate-400">Implication: {c.implication}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Information Gap &amp; Blind-Spot Detector ({dossier.informationGaps.length})
                  </h3>
                  {dossier.informationGaps.length === 0 ? (
                    <div className="p-4 bg-slate-950 border border-slate-800 rounded text-xs font-mono text-emerald-400">
                      Zero missing, stale, or unavailable intelligence gaps across applicable domains.
                    </div>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {dossier.informationGaps.map((g) => (
                        <div
                          key={g.gapId}
                          className="p-3 bg-slate-950 border border-slate-800 rounded space-y-1"
                        >
                          <div className="flex justify-between font-mono">
                            <span className="font-semibold text-slate-200">
                              {g.domainId} ({g.verifiedState})
                            </span>
                            <span
                              className={
                                g.severity === 'BLOCKING'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-amber-300 font-semibold'
                              }
                            >
                              {g.severity}
                            </span>
                          </div>
                          <div className="text-slate-300">{g.limitationReason}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 0B: Intelligence Provenance Ledger & Strategy Dependency Registry */}
      {subTab === 'PROVENANCE_REGISTRY' && (
        <div className="space-y-6">
          {/* Strategy Dependency Registry */}
          <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Strategy Intelligence Dependency Registry
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void loadProvenanceRegistry()}
                className="px-3 py-1 text-xs font-mono rounded border border-slate-700 bg-slate-950 text-slate-300 hover:border-cyan-500 whitespace-nowrap shrink-0"
              >
                Re-Evaluate Dependencies
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-left">
                    <th className="py-2 pr-4">Strategy</th>
                    <th className="py-2 pr-4">Target Asset</th>
                    <th className="py-2 pr-4">Required Domains</th>
                    <th className="py-2 pr-4 text-right">Coverage / Min</th>
                    <th className="py-2 pr-4 text-right">PSI / Cap</th>
                    <th className="py-2 text-right">Doctrine Gate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {(provenanceData?.strategyDependencies ?? []).map((dep) => (
                    <tr key={dep.strategyId} className="hover:bg-slate-800/20">
                      <td className="py-2.5 pr-4">
                        <div className="font-semibold text-slate-100">{dep.strategyName}</div>
                        <div className="text-slate-500">
                          {dep.strategyId} · {dep.strategyType}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300">{dep.targetAsset}</td>
                      <td className="py-2.5 pr-4 text-slate-400">
                        {(dep.requiredDomains ?? []).join(', ')}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-200">
                        {dep.observedCoveragePct}% / {dep.minCoveragePct}%
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-200">
                        {dep.observedMaxPsi.toFixed(3)} / {dep.maxAllowedPsi.toFixed(2)}
                      </td>
                      <td
                        className={`py-2.5 text-right font-semibold whitespace-nowrap ${
                          dep.eligibility === 'ELIGIBLE'
                            ? 'text-emerald-400'
                            : dep.eligibility === 'DEGRADED_WARN'
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {dep.eligibility}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Intelligence Provenance Ledger */}
          <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                Intelligence Provenance Ledger (Reproducible Dossier Digests)
              </h3>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {provenanceData?.provenanceLedger.length ?? 0} verified records
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-left">
                    <th className="py-2 pr-4">Dossier</th>
                    <th className="py-2 pr-4">Symbol / Horizon</th>
                    <th className="py-2 pr-4 text-right">Sources</th>
                    <th className="py-2 pr-4 text-right">Coverage</th>
                    <th className="py-2 pr-4">Recommendation</th>
                    <th className="py-2 pr-4">Inputs Digest</th>
                    <th className="py-2 text-right">Reproducibility Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {(provenanceData?.provenanceLedger ?? []).slice(0, 15).map((rec) => (
                    <tr key={`${rec.recordId}-${rec.generatedAtIso}`} className="hover:bg-slate-800/20">
                      <td className="py-2 pr-4 text-slate-200">{rec.dossierId}</td>
                      <td className="py-2 pr-4 text-slate-300">
                        {rec.symbol} · {rec.horizon}
                      </td>
                      <td className="py-2 pr-4 text-right text-slate-300">{rec.sourceCount}</td>
                      <td className="py-2 pr-4 text-right text-slate-200">{rec.coveragePct}%</td>
                      <td
                        className={`py-2 pr-4 font-semibold ${
                          rec.recommendation === 'ACTIONABLE'
                            ? 'text-emerald-400'
                            : rec.recommendation === 'CAUTION_REDUCED'
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {rec.recommendation}
                      </td>
                      <td className="py-2 pr-4 text-slate-400">{rec.inputsDigest}</td>
                      <td className="py-2 text-right text-cyan-300 font-semibold">
                        {rec.reproducibilityHash}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 12-Domain Canonical Taxonomy Reference */}
          <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Total Market Intelligence Taxonomy Contract (12 Domains)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-left">
                    <th className="py-2 pr-4">Domain</th>
                    <th className="py-2 pr-4">Applicable Asset Classes</th>
                    <th className="py-2 pr-4 text-right">SLA</th>
                    <th className="py-2 pr-4">Required</th>
                    <th className="py-2">Documented Failure Behaviour</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(provenanceData?.taxonomy ?? []).map((dom) => (
                    <tr key={dom.domainId} className="hover:bg-slate-800/20">
                      <td className="py-2 pr-4 font-semibold text-slate-200 whitespace-nowrap">
                        {dom.label}
                      </td>
                      <td className="py-2 pr-4 text-slate-300">
                        {(dom.applicableCategories ?? []).join(', ')}
                      </td>
                      <td className="py-2 pr-4 text-right text-slate-400 whitespace-nowrap tabular-nums">
                        {dom.freshnessSlaSec}s
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        <span className={dom.requiredForAction ? 'text-cyan-300' : 'text-slate-500'}>
                          {dom.requiredForAction ? 'REQUIRED' : 'ADVISORY'}
                        </span>
                      </td>
                      <td className="py-2 text-slate-400">{dom.failureBehaviour}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: Quant & Regime Core */}
      {subTab === 'QUANT_CORE' && (
        <div className="space-y-6">
          {loadingQuant && !quantData ? (
            <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-20 bg-slate-900/60 border border-slate-800 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : signal && micro && quantData ? (
            <>
              {/* 6-Metric Quantitative Strip */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                  <div className="text-xs text-slate-400">Market Regime</div>
                  <div className="text-sm font-bold font-mono text-cyan-300 mt-1">{signal.regime}</div>
                  <div className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                    Conf {signal.regimeConfidencePct}% · H={signal.hurstExponent}
                  </div>
                </div>
                <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                  <div className="text-xs text-slate-400">Rolling Z-Score</div>
                  <div
                    className={`text-lg font-bold font-mono mt-0.5 tabular-nums ${
                      Math.abs(signal.zScore) >= 1.5 ? 'text-amber-300' : 'text-slate-100'
                    }`}
                  >
                    {signal.zScore >= 0 ? '+' : ''}
                    {signal.zScore}σ
                  </div>
                  <div className="text-xs font-mono text-slate-500 tabular-nums">
                    OU Half-Life {signal.ouHalfLifeBars} bars
                  </div>
                </div>
                <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                  <div className="text-xs text-slate-400">RSI (14)</div>
                  <div
                    className={`text-lg font-bold font-mono mt-0.5 tabular-nums ${
                      signal.rsi14 >= 70
                        ? 'text-rose-400'
                        : signal.rsi14 <= 30
                        ? 'text-emerald-400'
                        : 'text-slate-100'
                    }`}
                  >
                    {signal.rsi14.toFixed(1)}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {signal.rsi14 >= 70 ? 'Overbought' : signal.rsi14 <= 30 ? 'Oversold' : 'Balanced'}
                  </div>
                </div>
                <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                  <div className="text-xs text-slate-400">Annualized RV</div>
                  <div className="text-lg font-bold font-mono text-slate-100 mt-0.5 tabular-nums">
                    {signal.realizedVolPct.toFixed(1)}%
                  </div>
                  <div className="text-xs font-mono text-slate-500 tabular-nums">
                    30D VRP +{quantData.volSurface[2]?.vrpBps ?? 0} bps
                  </div>
                </div>
                <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                  <div className="text-xs text-slate-400">VPIN Toxicity</div>
                  <div
                    className={`text-lg font-bold font-mono mt-0.5 tabular-nums ${
                      micro.toxicityRegime === 'ELEVATED'
                        ? 'text-rose-400'
                        : micro.toxicityRegime === 'MODERATE'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                  >
                    {micro.vpinToxicity.toFixed(3)}
                  </div>
                  <div className="text-xs font-mono text-slate-500">{micro.toxicityRegime}</div>
                </div>
                <div className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg">
                  <div className="text-xs text-slate-400">Expected Edge</div>
                  <div
                    className={`text-lg font-bold font-mono mt-0.5 tabular-nums ${
                      signal.expectedEdgeBps >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {signal.expectedEdgeBps >= 0 ? '+' : ''}
                    {signal.expectedEdgeBps.toFixed(2)} bps
                  </div>
                  <div className="text-xs font-mono text-slate-500">Bias: {signal.directionalBias}</div>
                </div>
              </div>

              {/* Dual Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Price vs EMA9/EMA21 & Z-Score */}
                <MasterChartRegistry
                  title={`EMA(9/21) Envelope & Rolling Z-Score (${selectedAsset.symbol})`}
                  source="QuantCore TS Engine"
                  timeframe={timeframe}
                  version="ARATE/OU v2.4"
                  freshness="LIVE"
                  asOfIso={quantData.serverTime ?? new Date().toISOString()}
                >
                  <div className="h-64 w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={quantData.indicatorSeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis
                          dataKey="time"
                          tick={{ fill: '#64748b', fontSize: 10 }}
                          minTickGap={24}
                        />
                        <YAxis
                          yAxisId="price"
                          domain={['auto', 'auto']}
                          tick={{ fill: '#94a3b8', fontSize: 10 }}
                          width={58}
                        />
                        <YAxis
                          yAxisId="z"
                          orientation="right"
                          domain={[-3, 3]}
                          tick={{ fill: '#38bdf8', fontSize: 10 }}
                          width={34}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#020617',
                            borderColor: '#334155',
                            fontSize: '11px',
                            fontFamily: 'monospace',
                          }}
                        />
                        <ReferenceLine yAxisId="z" y={0} stroke="#334155" strokeDasharray="2 2" />
                        <Bar
                          yAxisId="z"
                          dataKey="zScore"
                          name="Z-Score (σ)"
                          fill="#0284c7"
                          fillOpacity={0.35}
                        />
                        <Line
                          yAxisId="price"
                          type="monotone"
                          dataKey="price"
                          name="Price"
                          stroke="#f8fafc"
                          dot={false}
                          strokeWidth={1.8}
                        />
                        <Line
                          yAxisId="price"
                          type="monotone"
                          dataKey="emaFast"
                          name="EMA 9"
                          stroke="#22d3ee"
                          dot={false}
                          strokeWidth={1.4}
                        />
                        <Line
                          yAxisId="price"
                          type="monotone"
                          dataKey="emaSlow"
                          name="EMA 21"
                          stroke="#f59e0b"
                          dot={false}
                          strokeWidth={1.4}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </MasterChartRegistry>

                {/* Implied vs Realized Volatility Term Structure */}
                <MasterChartRegistry
                  title="Implied vs Realized Volatility Term Structure (7D–90D)"
                  source="VolSurface & GARCH(1,1)"
                  timeframe="7D–90D"
                  version="VRP v2.4"
                  freshness="LIVE"
                  asOfIso={quantData.serverTime ?? new Date().toISOString()}
                >
                  <div className="h-64 w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={quantData.volSurface}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="tenor" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                        <YAxis
                          yAxisId="vol"
                          tick={{ fill: '#94a3b8', fontSize: 10 }}
                          width={44}
                        />
                        <YAxis
                          yAxisId="vrp"
                          orientation="right"
                          tick={{ fill: '#10b981', fontSize: 10 }}
                          width={46}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#020617',
                            borderColor: '#334155',
                            fontSize: '11px',
                            fontFamily: 'monospace',
                          }}
                        />
                        <Bar
                          yAxisId="vrp"
                          dataKey="vrpBps"
                          name="VRP (bps)"
                          fill="#10b981"
                          fillOpacity={0.28}
                        />
                        <Line
                          yAxisId="vol"
                          type="monotone"
                          dataKey="impliedVolPct"
                          name="Implied Vol %"
                          stroke="#22d3ee"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                        <Line
                          yAxisId="vol"
                          type="monotone"
                          dataKey="realizedVolPct"
                          name="Realized Vol %"
                          stroke="#f59e0b"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </MasterChartRegistry>
              </div>

              {/* Cross-Asset Quantitative Alpha Scanner */}
              <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Multi-Asset Quantitative Signal Scanner
                  </h3>
                  <span className="text-xs font-mono text-slate-400">
                    Click any row to focus active telemetry
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 text-left">
                        <th className="py-2 pr-4">Instrument</th>
                        <th className="py-2 pr-4 text-right">Last Px</th>
                        <th className="py-2 pr-4">Regime</th>
                        <th className="py-2 pr-4 text-right">Z-Score</th>
                        <th className="py-2 pr-4 text-right">RSI(14)</th>
                        <th className="py-2 pr-4 text-right">OU Half-Life</th>
                        <th className="py-2 pr-4 text-right">RV Ann%</th>
                        <th className="py-2 pr-4 text-right">Edge (bps)</th>
                        <th className="py-2 text-right">Bias</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 tabular-nums">
                      {quantData.alphaScanner.map((row) => {
                        const isSel = row.symbol === selectedAsset.symbol;
                        return (
                          <tr
                            key={row.symbol}
                            onClick={() => {
                              const found = assets.find((a) => a.symbol === row.symbol);
                              if (found) onSelectAsset(found);
                            }}
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-cyan-950/30' : 'hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2.5 pr-4 font-semibold text-slate-100">
                              {row.symbol}
                              <span className="text-slate-500 font-normal ml-2">· {row.category}</span>
                            </td>
                            <td className="py-2.5 pr-4 text-right text-slate-200">
                              {row.price.toFixed(row.decimals)}
                            </td>
                            <td className="py-2.5 pr-4 text-cyan-300">{row.regime}</td>
                            <td
                              className={`py-2.5 pr-4 text-right ${
                                Math.abs(row.zScore) >= 1.5 ? 'text-amber-300' : 'text-slate-300'
                              }`}
                            >
                              {row.zScore >= 0 ? '+' : ''}
                              {row.zScore.toFixed(2)}
                            </td>
                            <td className="py-2.5 pr-4 text-right text-slate-300">
                              {row.rsi14.toFixed(1)}
                            </td>
                            <td className="py-2.5 pr-4 text-right text-slate-300">
                              {row.ouHalfLifeBars}b
                            </td>
                            <td className="py-2.5 pr-4 text-right text-slate-300">
                              {row.realizedVolPct.toFixed(1)}%
                            </td>
                            <td
                              className={`py-2.5 pr-4 text-right font-semibold ${
                                row.expectedEdgeBps >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {row.expectedEdgeBps >= 0 ? '+' : ''}
                              {row.expectedEdgeBps.toFixed(2)}
                            </td>
                            <td
                              className={`py-2.5 text-right font-semibold ${
                                row.directionalBias === 'LONG'
                                  ? 'text-emerald-400'
                                  : row.directionalBias === 'SHORT'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {row.directionalBias}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* TAB 2: Microstructure & Correlations */}
      {subTab === 'MICROSTRUCTURE' && (
        <div className="space-y-6">
          <MicrostructureSuite
            asset={selectedAsset}
            candles={candles}
            orderBook={orderBook}
            recentTrades={recentTrades}
            recentTicks={recentTicks}
            timeframe={timeframe}
            onQuickOrderSide={() => onNavigateToExecution?.()}
          />

          {quantData && micro && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* L2 Microstructure & Detected Patterns */}
              <div className="lg:col-span-6 p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      Pattern Recognition &amp; Order Flow ({selectedAsset.symbol})
                    </h3>
                  </div>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    Spread {micro.spreadBps} bps
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">L2 OFI</div>
                    <div
                      className={`text-sm font-bold mt-1 ${
                        micro.orderFlowImbalancePct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {micro.orderFlowImbalancePct >= 0 ? '+' : ''}
                      {micro.orderFlowImbalancePct}%
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">VPIN Score</div>
                    <div className="text-sm font-bold text-slate-100 mt-1">
                      {micro.vpinToxicity.toFixed(3)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">Bid Depth</div>
                    <div className="text-sm font-bold text-emerald-400 mt-1">
                      {micro.bidDepthTotal.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded">
                    <div className="text-slate-400">Ask Depth</div>
                    <div className="text-sm font-bold text-rose-400 mt-1">
                      {micro.askDepthTotal.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-mono text-slate-400">Active Microstructure Signals</div>
                  {micro.detectedPatterns.map((pat) => (
                    <div
                      key={pat.id}
                      className="p-3 bg-slate-950 border border-slate-800 rounded flex items-start justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-slate-100">
                          {pat.name}
                          <span className="text-slate-500 font-mono ml-2">· {pat.id}</span>
                        </div>
                        <div className="text-xs font-mono text-slate-400">{pat.evidence}</div>
                      </div>
                      <div className="text-right font-mono text-xs shrink-0 tabular-nums">
                        <div
                          className={`font-semibold ${
                            pat.direction === 'BULLISH'
                              ? 'text-emerald-400'
                              : pat.direction === 'BEARISH'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {pat.direction}
                        </div>
                        <div className="text-slate-400">{pat.confidencePct}% conf</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live Rolling Return Correlation Heatmap */}
              <div className="lg:col-span-6 p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Live Cross-Asset Log-Return Correlation Matrix
                  </h3>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    N={quantData.correlations.sampleSize} ticks
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs font-mono tabular-nums">
                    <thead>
                      <tr>
                        <th className="p-2 text-left text-slate-400">Pair</th>
                        {quantData.correlations.symbols.map((sym) => (
                          <th key={sym} className="p-2 text-center text-slate-300 font-semibold">
                            {sym.replace('/USD', '')}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {quantData.correlations.symbols.map((rowSym, rIdx) => (
                        <tr key={rowSym}>
                          <td className="p-2 text-slate-300 font-semibold whitespace-nowrap">
                            {rowSym.replace('/USD', '')}
                          </td>
                          {quantData.correlations.matrix[rIdx].map((val, cIdx) => {
                            const isHovered =
                              hoveredCorr?.row === rIdx && hoveredCorr?.col === cIdx;
                            return (
                              <td
                                key={`${rIdx}-${cIdx}`}
                                onMouseEnter={() => setHoveredCorr({ row: rIdx, col: cIdx })}
                                onMouseLeave={() => setHoveredCorr(null)}
                                className={`p-2 text-center border border-slate-950 transition-colors ${corrBgClass(
                                  val,
                                  rIdx === cIdx
                                )} ${isHovered ? 'ring-1 ring-cyan-400' : ''}`}
                              >
                                {val.toFixed(2)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="text-xs font-mono text-slate-400 pt-1">
                  {hoveredCorr
                    ? `Selected Pair: ${quantData.correlations.symbols[hoveredCorr.row]} vs ${quantData.correlations.symbols[hoveredCorr.col]} · Pearson ρ = ${quantData.correlations.matrix[hoveredCorr.row][hoveredCorr.col].toFixed(2)}`
                    : 'Hover any cell to inspect rolling Pearson return correlation across live tick feeds.'}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Multi-Agent AI Desk */}
      {subTab === 'MULTI_AGENT' && (
        <div className="space-y-6">
          {/* 4-Agent Consensus Synthesis */}
          <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Orchestrated 4-Agent Consensus Synthesis ({selectedAsset.symbol})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Synthesizes Market Intel, Quant Engine, Pattern Recognition, and Pre-Trade Risk Guardian grounded in live telemetry.
                </p>
              </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleProbeGeminiProvider()}
                    disabled={isProbingAi}
                    className="px-3 py-2 text-xs font-mono text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-700 rounded transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{isProbingAi ? 'Verifying...' : 'Verify Gemini Provider'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRunConsensus()}
                    disabled={isRunningConsensus}
                    className="px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isRunningConsensus ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Running Consensus...</span>
                      </>
                    ) : (
                      <>
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>Run 4-Agent Consensus</span>
                      </>
                    )}
                  </button>
                </div>
            </div>

            {aiVerifyStatus && (
              <div className="px-3 py-2 bg-slate-950 border border-slate-800 rounded flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
                <div className="flex items-center gap-2 flex-wrap">
                  <span>API Key: <strong className={aiVerifyStatus.configured ? 'text-emerald-400' : 'text-amber-300'}>{aiVerifyStatus.configured ? 'CONFIGURED' : 'UNCONFIGURED'}</strong></span>
                  <span>·</span>
                  <span>Status: <strong className={aiVerifyStatus.lastExecutionStatus === 'LIVE_GEMINI_VERIFIED' ? 'text-emerald-400' : 'text-amber-300'}>{aiVerifyStatus.lastExecutionStatus}</strong></span>
                  {aiVerifyStatus.lastFallbackReason && (
                    <>
                      <span>·</span>
                      <span className="text-amber-300">Reason: {aiVerifyStatus.lastFallbackReason}</span>
                    </>
                  )}
                </div>
                <div>
                  Live Calls: <strong className="text-slate-200">{aiVerifyStatus.liveCallCount}</strong> · Fallbacks: <strong className="text-slate-200">{aiVerifyStatus.fallbackCallCount}</strong>
                  {aiVerifyStatus.lastLatencyMs !== null ? ` · Last Latency: ${aiVerifyStatus.lastLatencyMs}ms` : ''}
                </div>
              </div>
            )}

            {consensusReport && (
              <div className="p-4 bg-slate-950 border border-slate-800 rounded space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono border-b border-slate-800 pb-2 tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-cyan-300">{consensusReport.symbol}</span>
                    <span>·</span>
                    <span
                      className={`font-bold ${
                        consensusReport.verdict === 'LONG'
                          ? 'text-emerald-400'
                          : consensusReport.verdict === 'SHORT' || consensusReport.verdict === 'VETOED'
                          ? 'text-rose-400'
                          : 'text-amber-300'
                      }`}
                    >
                      Verdict: {consensusReport.verdict}
                    </span>
                    <span>·</span>
                    <span className="text-slate-300">{consensusReport.confidencePct}% confidence</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-slate-400">
                    <span className={consensusReport.isFallback ? 'text-amber-300' : 'text-emerald-400'}>
                      {consensusReport.executionStatus ?? (consensusReport.isFallback ? 'DETERMINISTIC_FALLBACK' : 'LIVE_GEMINI_VERIFIED')}
                    </span>
                    <span>·</span>
                    <span>{consensusReport.provider ?? 'atlas-engine'}</span>
                    <span>·</span>
                    <span>{consensusReport.model ?? consensusReport.modelUsed}</span>
                    {typeof consensusReport.latencyMs === 'number' && (
                      <>
                        <span>·</span>
                        <span>{consensusReport.latencyMs}ms</span>
                      </>
                    )}
                    {consensusReport.tokenUsage && (
                      <>
                        <span>·</span>
                        <span>{consensusReport.tokenUsage.totalTokens} tok</span>
                      </>
                    )}
                    {consensusReport.fallbackReason && (
                      <>
                        <span>·</span>
                        <span className="text-amber-300">{consensusReport.fallbackReason}</span>
                      </>
                    )}
                    {consensusReport.sourceSnapshotId && (
                      <>
                        <span>·</span>
                        <span className="text-slate-500">{consensusReport.sourceSnapshotId}</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="text-slate-500">{new Date(consensusReport.timestamp).toLocaleTimeString()}</span>
                  </div>
                </div>
                <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {consensusReport.memo}
                </pre>
              </div>
            )}
          </div>

          {/* 4 Autonomous Agent Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {agents.map((agent) => {
              const isSelected = activeAgentRole === agent.id;
              return (
                <div
                  key={agent.id}
                  onClick={() => setActiveAgentRole(agent.id)}
                  className={`p-4 rounded-lg border cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-slate-900 border-cyan-500/80'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5 text-xs font-mono">
                    <span className="font-bold text-slate-100">{agent.name}</span>
                    <span className="text-emerald-400 font-semibold">{agent.status}</span>
                  </div>
                  <div className="text-xs text-slate-400 mb-2">{agent.title}</div>
                  <div className="p-2.5 bg-slate-950 border border-slate-800 rounded text-xs text-slate-300 leading-relaxed mb-3 min-h-[70px]">
                    {agent.latestRationale}
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono text-slate-400 pt-2 border-t border-slate-800/80 tabular-nums">
                    <span>Confidence: <strong className="text-slate-200">{agent.confidence}%</strong></span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRefreshAgent(agent.id);
                        void handleRunSynthesis(
                          agent.id,
                          `Recalculate live metrics for ${selectedAsset.symbol}`
                        );
                      }}
                      className="p-1 text-slate-300 hover:text-cyan-400 transition-colors"
                      title="Recalculate Agent Insights"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Gemini Reasoning Console */}
          <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <span>Live Agent Reasoning Console</span>
                <span className="text-xs font-mono text-slate-400">· {selectedAsset.symbol} · Gemini 4 Hydrogen</span>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded">
                {(['MARKET_INTEL', 'QUANT_ENGINE', 'PATTERN_RECOG', 'RISK_GUARDIAN'] as AgentRole[]).map(
                  (role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setActiveAgentRole(role)}
                      className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                        activeAgentRole === role
                          ? 'bg-slate-800 text-cyan-300 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {role.replace('_', ' ')}
                    </button>
                  )
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {quickPrompts.map((qp, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setActiveAgentRole(qp.role);
                    setCustomPrompt(qp.prompt);
                    void handleRunSynthesis(qp.role, qp.prompt);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <input
                type="text"
                value={customPrompt}
                onChange={(e) => setCustomPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleRunSynthesis()}
                placeholder={`Ask ${activeAgentRole} to evaluate ${selectedAsset.symbol} alpha, microstructure, or risk...`}
                className="flex-1 px-3.5 py-2 text-xs bg-slate-950 border border-slate-800 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={() => void handleRunSynthesis()}
                disabled={isGenerating}
                className="px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Synthesizing...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Synthesize</span>
                  </>
                )}
              </button>
            </div>

            {synthesisOutput && (
              <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-mono border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-cyan-300 font-semibold">{synthesisOutput.role}</span>
                    <span className="text-slate-600">·</span>
                    <span className={synthesisOutput.isFallback ? 'text-amber-300' : 'text-emerald-400'}>
                      {synthesisOutput.executionStatus ?? (synthesisOutput.isFallback ? 'DETERMINISTIC_FALLBACK' : 'LIVE_GEMINI_VERIFIED')}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-300">{synthesisOutput.provider ?? 'unknown-provider'}</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-300">{synthesisOutput.modelUsed || 'unknown-model'}</span>
                    {typeof synthesisOutput.latencyMs === 'number' && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">{synthesisOutput.latencyMs}ms</span>
                      </>
                    )}
                    {synthesisOutput.tokenUsage && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">{synthesisOutput.tokenUsage.totalTokens} tok</span>
                      </>
                    )}
                    {synthesisOutput.fallbackReason && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-amber-300">{synthesisOutput.fallbackReason}</span>
                      </>
                    )}
                  </div>
                  <span className="text-slate-500">
                    {synthesisOutput.sourceSnapshotId ? `${synthesisOutput.sourceSnapshotId} · ` : ''}
                    {synthesisOutput.timestamp}
                  </span>
                </div>
                <pre className="text-xs text-slate-200 font-mono whitespace-pre-wrap leading-relaxed">
                  {synthesisOutput.text}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3B: ATLAS-Gemini Collaborative Research Gateway */}
      {subTab === 'GEMINI_RESEARCH' && (
        <GeminiResearchGatewayPanel
          selectedAssetSymbol={selectedAsset.symbol}
          timeframe={timeframe}
          onRecordAudit={onRecordQuantAudit}
        />
      )}

      {/* TAB 3C: Empirical Concept Calibration, Knowledge Graph Lineage & Candidate Sandbox */}
      {subTab === 'COGNITIVE_LINEAGE' && (
        <CognitiveIntelligencePanel
          assets={assets}
          selectedAsset={selectedAsset}
          onSelectAsset={onSelectAsset}
        />
      )}

      {/* TAB 4: Model Registry & MLOps */}
      {subTab === 'MLOPS_REGISTRY' && quantData && (
        <div className="space-y-6">
          {/* Model Registry Governance Table */}
          <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Champion / Challenger Model Registry
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-400">
                P3 MLOps Governance · Live Server State
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 text-left">
                    <th className="py-2 pr-4">Model</th>
                    <th className="py-2 pr-4">Architecture</th>
                    <th className="py-2 pr-4">Stage</th>
                    <th className="py-2 pr-4 text-right">Sharpe (OOS)</th>
                    <th className="py-2 pr-4 text-right">IC</th>
                    <th className="py-2 pr-4 text-right">Max PSI</th>
                    <th className="py-2 pr-4 text-right">P95 Latency</th>
                    <th className="py-2 text-right">Governance Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {quantData.models.map((m) => (
                    <tr key={m.modelId} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-4">
                        <div className="font-semibold text-slate-100">{m.name}</div>
                        <div className="text-slate-500">{m.modelId} · {m.version}</div>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300">{m.architecture}</td>
                      <td
                        className={`py-2.5 pr-4 font-semibold ${
                          m.stage === 'CHAMPION'
                            ? 'text-emerald-400'
                            : m.stage === 'CHALLENGER'
                            ? 'text-cyan-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {m.stage}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-200">{m.sharpeOos.toFixed(2)}</td>
                      <td className="py-2.5 pr-4 text-right text-slate-200">
                        {m.informationCoefficient.toFixed(3)}
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-semibold ${
                          m.maxPsiDrift >= 0.2 ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {m.maxPsiDrift.toFixed(3)}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-slate-300">
                        {m.latencyP95Ms}ms
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {m.stage !== 'CHAMPION' ? (
                            <button
                              type="button"
                              disabled={registryBusyId === m.modelId}
                              onClick={() => void handleModelAction(m.modelId, 'PROMOTE_CHAMPION')}
                              className="px-2.5 py-1 bg-slate-950 border border-slate-700 hover:border-emerald-500 text-emerald-300 rounded whitespace-nowrap shrink-0"
                            >
                              Promote
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={registryBusyId === m.modelId}
                              onClick={() => void handleModelAction(m.modelId, 'DEMOTE_SHADOW')}
                              className="px-2.5 py-1 bg-slate-950 border border-slate-700 hover:border-amber-500 text-amber-300 rounded whitespace-nowrap shrink-0"
                            >
                              Demote
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={registryBusyId === m.modelId}
                            onClick={() => void handleModelAction(m.modelId, 'RECALIBRATE')}
                            className="px-2.5 py-1 bg-slate-950 border border-slate-700 hover:border-cyan-500 text-cyan-300 rounded whitespace-nowrap shrink-0"
                          >
                            Recalibrate
                          </button>
                          <button
                            type="button"
                            disabled={registryBusyId === m.modelId}
                            onClick={() => void handleModelAction(m.modelId, 'SIMULATE_DRIFT_SPIKE')}
                            className="px-2.5 py-1 bg-slate-950 border border-slate-700 hover:border-rose-500 text-rose-300 rounded whitespace-nowrap shrink-0"
                          >
                            Test Drift
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Ensemble Alpha Weight Allocator */}
            <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Ensemble Alpha Weight Allocator
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-400">Auto-normalized to 100%</span>
              </div>

              <div className="space-y-3 text-xs font-mono">
                {(
                  [
                    { key: 'statArb', label: 'OU Stat-Arb Mean Reversion' },
                    { key: 'microstructureMm', label: 'L2 Microstructure & OFI' },
                    { key: 'macroTrend', label: 'EMA Trend & Macro Flow' },
                    { key: 'volSurfaceArb', label: 'Volatility Term Surface VRP' },
                  ] as { key: keyof EnsembleAlphaWeights; label: string }[]
                ).map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex justify-between text-slate-300 tabular-nums">
                      <span>{item.label}</span>
                      <span className="text-cyan-300 font-semibold">{weightDraft[item.key]}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={weightDraft[item.key]}
                      onChange={(e) =>
                        setWeightDraft((prev) => ({
                          ...prev,
                          [item.key]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleApplyWeights()}
                  className="px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  Apply Ensemble Weights
                </button>
                {weightsFeedback && (
                  <span className="text-xs font-mono text-emerald-400">{weightsFeedback}</span>
                )}
              </div>
            </div>

            {/* Feature Store PSI Drift Monitor */}
            <div className="p-5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Feature Store Drift Monitor (PSI / KS)
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-400">Alert Threshold: PSI ≥ 0.20</span>
              </div>

              <div className="space-y-2.5 text-xs font-mono tabular-nums">
                {quantData.featureDrift.map((f) => (
                  <div
                    key={f.featureName}
                    className="p-3 bg-slate-950 border border-slate-800 rounded flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-slate-200 font-semibold">{f.featureName}</div>
                      <div className="text-slate-500">
                        {f.plane} · KS {f.ksStat.toFixed(3)} · Mean shift {f.meanShiftSigma >= 0 ? '+' : ''}
                        {f.meanShiftSigma}σ
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-semibold ${
                          f.status === 'DRIFT_ALERT'
                            ? 'text-rose-400'
                            : f.status === 'WATCH'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }`}
                      >
                        PSI {f.psi.toFixed(3)} · {f.status}
                      </div>
                      {f.status === 'DRIFT_ALERT' && (
                        <div className="text-rose-400 flex items-center justify-end gap-1 mt-0.5">
                          <AlertTriangle className="w-3 h-3" />
                          <span>Recalibration required</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'SUPERVISORY_AACI' && (
        <div className="space-y-4">
          <AaciNaturalLanguageBar
            isAuthenticated={isAuthenticated}
            onOpenAuth={() => openAuthModal('SIGN_IN')}
            onSubmitQuery={mccAaci.handleAaciQuery}
            onApproveCommand={mccAaci.handleAaciApproveCommand}
            onRejectCommand={mccAaci.handleAaciRejectCommand}
            onSubmitFeedback={(t, id, v) => mccAaci.handleAaciFeedback(t, id, v)}
            busy={mccAaci.nlBusy}
            lastResponse={mccAaci.nlLastResponse}
          />
          <AaciWhatMattersNow
            isAuthenticated={isAuthenticated}
            density={mccAaci.effectiveDensity}
            situations={mccAaci.aaciStatus?.situations ?? []}
            alerts={mccAaci.aaciStatus?.predictiveAlerts ?? []}
            recommendations={mccAaci.aaciStatus?.recommendations ?? []}
            onRecommendationDecision={mccAaci.handleAaciRecommendationDecision}
            onAlertFeedback={(id, v) => mccAaci.handleAaciFeedback('ALERT', id, v)}
            onOpenAuth={() => openAuthModal('SIGN_IN')}
          />
          <AaciAgentActivityPanel
            isAuthenticated={isAuthenticated}
            density={mccAaci.effectiveDensity}
            agents={mccAaci.aaciStatus?.agents ?? []}
            agentTasks={mccAaci.aaciStatus?.agentTasks ?? []}
            commands={mccAaci.aaciStatus?.commands ?? []}
            feedbackMetrics={mccAaci.aaciStatus?.feedbackMetrics ?? null}
            componentRegistry={mccAaci.aaciStatus?.componentRegistry ?? []}
            onRunAgentTask={mccAaci.handleAaciRunAgentTask}
            onApproveCommand={mccAaci.handleAaciApproveCommand}
            onRejectCommand={mccAaci.handleAaciRejectCommand}
            onReconcileCommand={mccAaci.handleAaciReconcileCommand}
          />
        </div>
      )}
    </div>
  );
};
