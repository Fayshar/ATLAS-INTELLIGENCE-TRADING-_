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
import { GlobalIntelligenceWorkspace } from './intelligence/GlobalIntelligenceWorkspace';
import { CnmIntelligenceWorkspace } from './intelligence/CnmIntelligenceWorkspace';
import { DoctrineDossierTabPanel } from './intelligence/DoctrineDossierTabPanel';
import { QuantCoreTabPanel } from './intelligence/QuantCoreTabPanel';
import { MlopsRegistryTabPanel } from './intelligence/MlopsRegistryTabPanel';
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
  Search,
  Copy,
  Check,
  Network,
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
  | 'MLOPS_REGISTRY'
  | 'GLOBAL_INTELLIGENCE'
  | 'CNM_MATRIX';

type IntelDomainId = 'SIGNAL_DOSSIER' | 'QUANT_MICRO' | 'AGENTS_RESEARCH' | 'MLOPS_GOV';

const INTEL_DOMAINS: Array<{
  id: IntelDomainId;
  label: string;
  shortDesc: string;
  tabs: Array<{ id: IntelSubTab; label: string }>;
}> = [
  {
    id: 'SIGNAL_DOSSIER',
    label: 'Signal & Dossier',
    shortDesc: 'Doctrine, CIEE & Auction',
    tabs: [
      { id: 'DOCTRINE_DOSSIER', label: 'Doctrine Dossier' },
      { id: 'CIEE_DOSSIER', label: 'CIEE Concepts' },
      { id: 'LIQUIDITY_AUCTION', label: 'Liquidity & Auction' },
      { id: 'INTEL_PILLARS', label: '7-Pillar Intelligence' },
    ],
  },
  {
    id: 'QUANT_MICRO',
    label: 'Quant & Microstructure',
    shortDesc: 'Regimes, Vol & Correlations',
    tabs: [
      { id: 'QUANT_CORE', label: 'Quant & Regime Core' },
      { id: 'MICROSTRUCTURE', label: 'Microstructure & Correlations' },
      { id: 'CNM_MATRIX', label: 'CNM Structural Matrix' },
    ],
  },
  {
    id: 'AGENTS_RESEARCH',
    label: 'AI Agents & Research',
    shortDesc: 'Multi-Agent, AACI & Gemini',
    tabs: [
      { id: 'MULTI_AGENT', label: 'Multi-Agent AI Desk' },
      { id: 'SUPERVISORY_AACI', label: 'AACI Supervisory' },
      { id: 'GEMINI_RESEARCH', label: 'Gemini Research' },
      { id: 'COGNITIVE_LINEAGE', label: 'Cognitive & KG' },
    ],
  },
  {
    id: 'MLOPS_GOV',
    label: 'MLOps & Governance',
    shortDesc: 'Models, Provenance & Macro',
    tabs: [
      { id: 'MLOPS_REGISTRY', label: 'Model Registry & MLOps' },
      { id: 'PROVENANCE_REGISTRY', label: 'Provenance & Map' },
      { id: 'GLOBAL_INTELLIGENCE', label: 'Global Macro' },
    ],
  },
];

function findDomainForTab(tab: IntelSubTab): IntelDomainId {
  for (const domain of INTEL_DOMAINS) {
    if (domain.tabs.some((t) => t.id === tab)) return domain.id;
  }
  return 'SIGNAL_DOSSIER';
}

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
      key === 'MLOPS_REGISTRY' ||
      key === 'GLOBAL_INTELLIGENCE' ||
      key === 'CNM_MATRIX'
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
  const [depSearch, setDepSearch] = useState<string>('');
  const [scannerSearch, setScannerSearch] = useState<string>('');
  const [briefCopied, setBriefCopied] = useState<boolean>(false);
  const [memoCopied, setMemoCopied] = useState<'CONSENSUS' | 'SYNTHESIS' | null>(null);
  const [refreshingAll, setRefreshingAll] = useState<boolean>(false);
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
  const activeDomainId = findDomainForTab(subTab);
  const activeDomain = INTEL_DOMAINS.find((d) => d.id === activeDomainId) ?? INTEL_DOMAINS[0];

  const corrCellStyle = (val: number, isDiag: boolean): React.CSSProperties => {
    if (isDiag) return { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' };
    if (val >= 0.65) return { backgroundColor: 'rgba(34, 197, 94, 0.28)', color: 'var(--status-green)' };
    if (val >= 0.25) return { backgroundColor: 'rgba(34, 197, 94, 0.13)', color: 'var(--status-green)' };
    if (val <= -0.5) return { backgroundColor: 'rgba(239, 68, 68, 0.28)', color: 'var(--status-red)' };
    if (val <= -0.2) return { backgroundColor: 'rgba(239, 68, 68, 0.13)', color: 'var(--status-red)' };
    return { backgroundColor: 'var(--bg-app)', color: 'var(--text-secondary)' };
  };

  const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const championCount = quantData?.models.filter((m) => m.stage === 'CHAMPION').length ?? 0;
  const driftCount = quantData?.models.filter((m) => m.maxPsiDrift >= 0.2).length ?? 0;
  const featureAlertCount =
    quantData?.featureDrift.filter((f) => f.status === 'DRIFT_ALERT').length ?? 0;
  const hurstPct = signal ? clampNum(signal.hurstExponent * 100, 3, 97) : 50;
  const zPct = signal ? clampNum(((signal.zScore + 3) / 6) * 100, 3, 97) : 50;
  const vpinVal = micro ? clampNum(micro.vpinToxicity, 0, 1) : 0;
  const vpinCirc = 2 * Math.PI * 15;
  const vpinColor =
    micro?.toxicityRegime === 'ELEVATED'
      ? 'var(--status-red)'
      : micro?.toxicityRegime === 'MODERATE'
      ? 'var(--status-amber)'
      : 'var(--status-green)';

  const handleCopyBrief = async () => {
    const lines = [
      `ATLAS AI Intelligence Brief — ${selectedAsset.symbol} (${timeframe})`,
      `Regime: ${signal?.regime ?? 'N/A'} | Conf: ${signal?.regimeConfidencePct ?? 'N/A'}% | Hurst: ${signal?.hurstExponent?.toFixed(2) ?? 'N/A'}`,
      `Z-Score: ${signal ? `${signal.zScore >= 0 ? '+' : ''}${signal.zScore.toFixed(2)}σ` : 'N/A'} | OU Half-Life: ${signal?.ouHalfLifeBars ?? 'N/A'} bars | RSI(14): ${signal?.rsi14?.toFixed(1) ?? 'N/A'}`,
      `VPIN Toxicity: ${micro ? `${micro.vpinToxicity.toFixed(3)} (${micro.toxicityRegime})` : 'N/A'} | OFI: ${micro ? `${micro.orderFlowImbalancePct >= 0 ? '+' : ''}${micro.orderFlowImbalancePct}%` : 'N/A'}`,
      `Expected Edge: ${signal ? `${signal.expectedEdgeBps >= 0 ? '+' : ''}${signal.expectedEdgeBps.toFixed(2)} bps (${signal.directionalBias})` : 'N/A'}`,
      `Models: ${championCount} Champion(s), ${driftCount} Drifted, ${featureAlertCount} Feature Alert(s)`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setBriefCopied(true);
      setTimeout(() => setBriefCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleCopyText = async (text: string, which: 'CONSENSUS' | 'SYNTHESIS') => {
    try {
      await navigator.clipboard.writeText(text);
      setMemoCopied(which);
      setTimeout(() => setMemoCopied(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRefreshAll = async () => {
    setRefreshingAll(true);
    try {
      await Promise.all([
        loadQuantOverview(false),
        loadDoctrineDossier(false),
        loadFundamentalOverview(),
        loadProvenanceRegistry(),
      ]);
    } finally {
      setRefreshingAll(false);
    }
  };

  const consensusRingCirc = 2 * Math.PI * 24;
  const consensusColor =
    consensusReport?.verdict === 'LONG'
      ? 'var(--status-green)'
      : consensusReport?.verdict === 'SHORT' || consensusReport?.verdict === 'VETOED'
      ? 'var(--status-red)'
      : 'var(--status-amber)';

  return (
    <div className="space-y-5">
      {/* Zone 1: AI Intelligence Command Header */}
      <section
        aria-label="AI Intelligence Command Header"
        className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg border border-[var(--accent-cyan)]/35 bg-[var(--accent-cyan)]/10 flex items-center justify-center shrink-0 mt-0.5">
              <BrainCircuit className="w-4 h-4 text-[var(--accent-cyan)]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight">
                AI Intelligence
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Real-time regimes, microstructure order flow, multi-agent Gemini reasoning, doctrine dossiers, and MLOps drift governance.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedAsset.symbol}
              onChange={(e) => {
                const found = assets.find((a) => a.symbol === e.target.value);
                if (found) onSelectAsset(found);
              }}
              aria-label="Select Asset for Quantitative Analysis"
              className="atlas-input px-3 py-1.5 text-xs font-mono rounded-lg"
            >
              {assets.map((a) => (
                <option key={a.symbol} value={a.symbol}>
                  {a.symbol} · {a.category}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)]">
              {(['1M', '5M', '15M', '1H', '1D'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    timeframe === tf
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleCopyBrief()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)]/50 text-xs font-medium text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {briefCopied ? (
                <Check className="w-3.5 h-3.5 text-[var(--status-green)]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              )}
              <span>{briefCopied ? 'Copied' : 'Copy Brief'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              disabled={refreshingAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              title="Refresh Intelligence Telemetry"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Live 5-Card Visual Telemetry Strip */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {/* Regime & Hurst Spectrum */}
          <button
            type="button"
            onClick={() => setSubTab('QUANT_CORE')}
            className="text-left rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--border-strong)] p-3 space-y-1.5 transition-colors cursor-pointer"
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Regime &amp; Hurst
            </div>
            <div className="text-xs font-bold font-mono text-[var(--accent-cyan)] truncate">
              {signal?.regime ?? 'SYNCING...'}
            </div>
            <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
              <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
              <line x1="50" y1="0" x2="50" y2="8" stroke="var(--text-muted)" strokeWidth="0.9" strokeDasharray="1.5 1" />
              <circle cx={hurstPct} cy="4" r="3" fill="var(--accent-cyan)" stroke="var(--bg-app)" strokeWidth="1" />
            </svg>
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
              <span>H={signal ? signal.hurstExponent.toFixed(2) : '—'}</span>
              <span>{signal ? `${signal.regimeConfidencePct}%` : '—'}</span>
            </div>
          </button>

          {/* Z-Score Mean-Reversion Band */}
          <button
            type="button"
            onClick={() => setSubTab('QUANT_CORE')}
            className="text-left rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--border-strong)] p-3 space-y-1.5 transition-colors cursor-pointer"
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Z-Score (−3σ / +3σ)
            </div>
            <div
              className={`text-sm font-bold font-mono tabular-nums ${
                signal && Math.abs(signal.zScore) >= 1.5
                  ? 'text-[var(--status-amber)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {signal ? `${signal.zScore >= 0 ? '+' : ''}${signal.zScore.toFixed(2)}σ` : '—'}
            </div>
            <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
              <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
              <line x1="25" y1="0.5" x2="25" y2="7.5" stroke="var(--status-green)" strokeWidth="0.8" />
              <line x1="50" y1="0.5" x2="50" y2="7.5" stroke="var(--text-muted)" strokeWidth="0.8" />
              <line x1="75" y1="0.5" x2="75" y2="7.5" stroke="var(--status-red)" strokeWidth="0.8" />
              <circle
                cx={zPct}
                cy="4"
                r="3"
                fill={signal && Math.abs(signal.zScore) >= 1.5 ? 'var(--status-amber)' : 'var(--accent-cyan)'}
                stroke="var(--bg-app)"
                strokeWidth="1"
              />
            </svg>
            <div className="text-[10px] font-mono text-[var(--text-secondary)] tabular-nums">
              Half-Life: {signal ? `${signal.ouHalfLifeBars} bars` : '—'}
            </div>
          </button>

          {/* VPIN Toxicity Gauge Ring */}
          <button
            type="button"
            onClick={() => setSubTab('MICROSTRUCTURE')}
            className="text-left rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--border-strong)] p-3 flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <div className="min-w-0 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                VPIN Toxicity
              </div>
              <div className="text-sm font-bold font-mono tabular-nums" style={{ color: vpinColor }}>
                {micro ? micro.vpinToxicity.toFixed(3) : '—'}
              </div>
              <div className="text-[10px] font-mono text-[var(--text-secondary)] truncate">
                {micro ? `OFI ${micro.orderFlowImbalancePct >= 0 ? '+' : ''}${micro.orderFlowImbalancePct}%` : '—'}
              </div>
            </div>
            <svg viewBox="0 0 38 38" className="w-10 h-10 shrink-0 -rotate-90" aria-hidden="true">
              <circle cx="19" cy="19" r="15" fill="none" stroke="var(--bg-elevated)" strokeWidth="3.5" />
              <circle
                cx="19"
                cy="19"
                r="15"
                fill="none"
                stroke={vpinColor}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={vpinCirc}
                strokeDashoffset={vpinCirc * (1 - vpinVal)}
              />
            </svg>
          </button>

          {/* Expected Edge & Bias */}
          <button
            type="button"
            onClick={() => setSubTab('DOCTRINE_DOSSIER')}
            className="text-left rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--border-strong)] p-3 space-y-1.5 transition-colors cursor-pointer"
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Expected Edge
            </div>
            <div
              className={`text-sm font-bold font-mono tabular-nums ${
                signal && signal.expectedEdgeBps >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {signal ? `${signal.expectedEdgeBps >= 0 ? '+' : ''}${signal.expectedEdgeBps.toFixed(2)} bps` : '—'}
            </div>
            <svg viewBox="0 0 100 8" className="w-full h-2 overflow-visible" aria-hidden="true">
              <rect x="0" y="2.5" width="100" height="3" rx="1.5" fill="var(--bg-elevated)" />
              <line x1="50" y1="0.5" x2="50" y2="7.5" stroke="var(--text-muted)" strokeWidth="0.9" />
              {signal && (
                <rect
                  x={signal.expectedEdgeBps >= 0 ? 50 : 50 - clampNum((Math.abs(signal.expectedEdgeBps) / 40) * 48, 3, 48)}
                  y="2.5"
                  width={clampNum((Math.abs(signal.expectedEdgeBps) / 40) * 48, 3, 48)}
                  height="3"
                  rx="1.5"
                  fill={signal.expectedEdgeBps >= 0 ? 'var(--status-green)' : 'var(--status-red)'}
                />
              )}
            </svg>
            <div className="text-[10px] font-mono text-[var(--text-secondary)]">
              Bias: {signal?.directionalBias ?? '—'}
            </div>
          </button>

          {/* Model Fleet & Drift Posture */}
          <button
            type="button"
            onClick={() => setSubTab(driftCount > 0 || featureAlertCount > 0 ? 'MLOPS_REGISTRY' : 'MULTI_AGENT')}
            className="text-left rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--border-strong)] p-3 space-y-1.5 transition-colors cursor-pointer col-span-2 md:col-span-1"
          >
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Model Fleet &amp; AI
            </div>
            <div className="text-sm font-bold font-mono text-[var(--text-primary)] tabular-nums">
              {championCount} Champ · {agents.length} Agents
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums pt-0.5">
              <span className={driftCount > 0 || featureAlertCount > 0 ? 'text-[var(--status-red)] font-semibold' : 'text-[var(--status-green)]'}>
                {driftCount + featureAlertCount > 0
                  ? `${driftCount}M / ${featureAlertCount}F Drift`
                  : 'Drift Nominal'}
              </span>
              <span className="text-[var(--accent-cyan)]">
                {aiVerifyStatus?.lastExecutionStatus === 'LIVE_GEMINI_VERIFIED' ? 'Live AI' : 'Inspect →'}
              </span>
            </div>
          </button>
        </div>

        {/* 4-Domain Grouped Navigation + Active Domain Sub-Tabs */}
        <div className="space-y-2.5 pt-3 border-t border-[var(--border-subtle)]">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {INTEL_DOMAINS.map((domain) => {
              const isActive = domain.id === activeDomainId;
              return (
                <button
                  key={domain.id}
                  type="button"
                  onClick={() => {
                    if (!domain.tabs.some((t) => t.id === subTab)) {
                      setSubTab(domain.tabs[0].id);
                    }
                  }}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                    isActive
                      ? 'atlas-nav-active text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{domain.label}</span>
                    <span className="text-[10px] font-mono text-[var(--accent-cyan)] tabular-nums shrink-0">
                      {domain.tabs.length}
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                    {domain.shortDesc}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {activeDomain.tabs.map((t) => {
              const isSelected = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent-cyan)]/45 bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {quantError && (
        <div className="px-4 py-3 bg-[var(--status-red)]/10 border border-[var(--status-red)]/35 rounded-[10px] text-xs font-mono text-[var(--status-red)] flex items-center justify-between gap-3">
          <span>Quantitative engine sync error: {quantError}</span>
          <button
            type="button"
            onClick={() => void loadQuantOverview(false)}
            className="px-3 py-1 rounded-md border border-[var(--status-red)]/40 bg-[var(--bg-panel)] text-[var(--status-red)] hover:bg-[var(--status-red)]/15 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* TAB 0: 7-Pillar Trading Intelligence Hierarchy */}
      {subTab === 'INTEL_PILLARS' && (
        <TradingIntelligencePillarsPanel onRecordQuantAudit={onRecordQuantAudit} />
      )}

      {/* TAB 0D: Global Macro & Architecture */}
      {subTab === 'GLOBAL_INTELLIGENCE' && <GlobalIntelligenceWorkspace />}

      {/* TAB 0E: Core Neutral Matrix (CNM-01..08), Enhanced EADI/XMIE & Shared MSM */}
      {subTab === 'CNM_MATRIX' && (
        <CnmIntelligenceWorkspace
          selectedAsset={selectedAsset}
          candles={candles}
          timeframe={timeframe}
        />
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

      {/* TAB 0A: Trade Intelligence Dossier */}
      {subTab === 'DOCTRINE_DOSSIER' && (
        <DoctrineDossierTabPanel
          selectedAsset={selectedAsset}
          horizon={horizon}
          setHorizon={setHorizon}
          explanationLevel={explanationLevel}
          setExplanationLevel={setExplanationLevel}
          simulateMissingEvidence={simulateMissingEvidence}
          setSimulateMissingEvidence={setSimulateMissingEvidence}
          dossier={dossier}
          loadingDossier={loadingDossier}
          fundamentalAsOfUtc={fundamentalAsOfUtc}
          setFundamentalAsOfUtc={setFundamentalAsOfUtc}
          syncingFundamentals={syncingFundamentals}
          fundamentalFeedback={fundamentalFeedback}
          fundamentalOverview={fundamentalOverview}
          onSyncFundamentals={handleSyncFundamentals}
          onLoadDoctrineDossier={loadDoctrineDossier}
          onLoadFundamentalOverview={loadFundamentalOverview}
          onLoadProvenanceRegistry={loadProvenanceRegistry}
          onNavigateToExecution={onNavigateToExecution}
        />
      )}

      {/* TAB: Intelligence Provenance Ledger & Strategy Dependency Registry */}
      {subTab === 'PROVENANCE_REGISTRY' && (
        <div className="space-y-5">
          {/* Strategy Dependency Registry */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Strategy Intelligence Dependency Registry
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={depSearch}
                    onChange={(e) => setDepSearch(e.target.value)}
                    placeholder="Filter strategy or asset..."
                    aria-label="Filter strategy intelligence dependencies"
                    className="atlas-input pl-8 pr-3 py-1.5 text-xs font-mono rounded-lg w-48"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadProvenanceRegistry()}
                  className="px-3 py-1.5 text-xs font-mono rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent-cyan)]/50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Re-Evaluate Dependencies
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-left">
                    <th className="whitespace-nowrap">Strategy</th>
                    <th className="whitespace-nowrap">Target Asset</th>
                    <th className="whitespace-nowrap">Required Domains</th>
                    <th className="text-right whitespace-nowrap min-w-[160px]">Coverage / Min</th>
                    <th className="text-right whitespace-nowrap">PSI / Cap</th>
                    <th className="text-right whitespace-nowrap">Doctrine Gate</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {(() => {
                    const q = depSearch.trim().toLowerCase();
                    const filteredDeps = (provenanceData?.strategyDependencies ?? []).filter((dep) => {
                      if (!q) return true;
                      return (
                        dep.strategyName.toLowerCase().includes(q) ||
                        dep.strategyId.toLowerCase().includes(q) ||
                        dep.targetAsset.toLowerCase().includes(q) ||
                        dep.eligibility.toLowerCase().includes(q)
                      );
                    });
                    if (filteredDeps.length === 0) {
                      return (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                            No strategy dependencies match the current search filter.
                          </td>
                        </tr>
                      );
                    }
                    return filteredDeps.map((dep) => {
                      const covColor =
                        dep.observedCoveragePct >= dep.minCoveragePct
                          ? 'var(--status-green)'
                          : 'var(--status-amber)';
                      return (
                        <tr key={dep.strategyId}>
                          <td>
                            <div className="font-semibold text-[var(--text-primary)]">{dep.strategyName}</div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              {dep.strategyId} · {dep.strategyType}
                            </div>
                          </td>
                          <td className="text-[var(--text-secondary)]">{dep.targetAsset}</td>
                          <td className="text-[var(--text-muted)]">
                            {(dep.requiredDomains ?? []).join(', ')}
                          </td>
                          <td className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <svg viewBox="0 0 100 8" className="w-16 h-2 shrink-0 overflow-visible" aria-hidden="true">
                                <rect x="0" y="2" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
                                <rect
                                  x="0"
                                  y="2"
                                  width={clampNum(dep.observedCoveragePct, 2, 100)}
                                  height="4"
                                  rx="2"
                                  fill={covColor}
                                />
                                <line
                                  x1={clampNum(dep.minCoveragePct, 2, 98)}
                                  y1="0"
                                  x2={clampNum(dep.minCoveragePct, 2, 98)}
                                  y2="8"
                                  stroke="var(--text-muted)"
                                  strokeWidth="0.9"
                                />
                              </svg>
                              <span className="text-[var(--text-primary)] whitespace-nowrap">
                                {dep.observedCoveragePct}%/{dep.minCoveragePct}%
                              </span>
                            </div>
                          </td>
                          <td className="text-right text-[var(--text-secondary)]">
                            {dep.observedMaxPsi.toFixed(3)} / {dep.maxAllowedPsi.toFixed(2)}
                          </td>
                          <td
                            className={`text-right font-semibold whitespace-nowrap ${
                              dep.eligibility === 'ELIGIBLE'
                                ? 'text-[var(--status-green)]'
                                : dep.eligibility === 'DEGRADED_WARN'
                                ? 'text-[var(--status-amber)]'
                                : 'text-[var(--status-red)]'
                            }`}
                          >
                            {dep.eligibility}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>

          {/* Intelligence Provenance Ledger */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Intelligence Provenance Ledger (Reproducible Dossier Digests)
              </h3>
              <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                {provenanceData?.provenanceLedger.length ?? 0} verified records
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-left">
                    <th className="whitespace-nowrap">Dossier</th>
                    <th className="whitespace-nowrap">Symbol / Horizon</th>
                    <th className="text-right whitespace-nowrap">Sources</th>
                    <th className="text-right whitespace-nowrap">Coverage</th>
                    <th className="whitespace-nowrap">Recommendation</th>
                    <th className="whitespace-nowrap">Inputs Digest</th>
                    <th className="text-right whitespace-nowrap">Reproducibility Hash</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {(provenanceData?.provenanceLedger ?? []).slice(0, 15).map((rec) => (
                    <tr key={`${rec.recordId}-${rec.generatedAtIso}`}>
                      <td className="text-[var(--text-primary)]">{rec.dossierId}</td>
                      <td className="text-[var(--text-secondary)]">
                        {rec.symbol} · {rec.horizon}
                      </td>
                      <td className="text-right text-[var(--text-secondary)]">{rec.sourceCount}</td>
                      <td className="text-right text-[var(--text-primary)]">{rec.coveragePct}%</td>
                      <td
                        className={`font-semibold ${
                          rec.recommendation === 'ACTIONABLE'
                            ? 'text-[var(--status-green)]'
                            : rec.recommendation === 'CAUTION_REDUCED'
                            ? 'text-[var(--status-amber)]'
                            : 'text-[var(--status-red)]'
                        }`}
                      >
                        {rec.recommendation}
                      </td>
                      <td className="text-[var(--text-muted)]">{rec.inputsDigest}</td>
                      <td className="text-right text-[var(--accent-cyan)] font-semibold">
                        {rec.reproducibilityHash}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 12-Domain Canonical Taxonomy Reference */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Total Market Intelligence Taxonomy Contract (12 Domains)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-left">
                    <th className="whitespace-nowrap">Domain</th>
                    <th className="whitespace-nowrap">Applicable Asset Classes</th>
                    <th className="text-right whitespace-nowrap">SLA</th>
                    <th className="whitespace-nowrap">Required</th>
                    <th className="whitespace-nowrap">Documented Failure Behaviour</th>
                  </tr>
                </thead>
                <tbody>
                  {(provenanceData?.taxonomy ?? []).map((dom) => (
                    <tr key={dom.domainId}>
                      <td className="font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        {dom.label}
                      </td>
                      <td className="text-[var(--text-secondary)]">
                        {(dom.applicableCategories ?? []).join(', ')}
                      </td>
                      <td className="text-right text-[var(--text-muted)] whitespace-nowrap tabular-nums">
                        {dom.freshnessSlaSec}s
                      </td>
                      <td className="whitespace-nowrap">
                        <span className={dom.requiredForAction ? 'text-[var(--accent-cyan)] font-semibold' : 'text-[var(--text-muted)]'}>
                          {dom.requiredForAction ? 'REQUIRED' : 'ADVISORY'}
                        </span>
                      </td>
                      <td className="text-[var(--text-secondary)]">{dom.failureBehaviour}</td>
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
        <QuantCoreTabPanel
          selectedAsset={selectedAsset}
          assets={assets}
          onSelectAsset={onSelectAsset}
          quantData={quantData}
          signal={signal}
          micro={micro}
          loadingQuant={loadingQuant}
          timeframe={timeframe}
          scannerSearch={scannerSearch}
          setScannerSearch={setScannerSearch}
        />
      )}

      {/* TAB 2: Microstructure & Correlations */}
      {subTab === 'MICROSTRUCTURE' && (
        <div className="space-y-5">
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
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* L2 Microstructure & Detected Patterns */}
              <div className="lg:col-span-6 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Pattern Recognition &amp; Order Flow ({selectedAsset.symbol})
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                    Spread {micro.spreadBps} bps
                  </span>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
                    <div className="p-3">
                      <div className="text-[var(--text-muted)] text-[10px]">L2 OFI</div>
                      <div
                        className={`text-sm font-bold mt-1 ${
                          micro.orderFlowImbalancePct >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
                        }`}
                      >
                        {micro.orderFlowImbalancePct >= 0 ? '+' : ''}
                        {micro.orderFlowImbalancePct}%
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[var(--text-muted)] text-[10px]">VPIN Score</div>
                      <div className="text-sm font-bold text-[var(--text-primary)] mt-1">
                        {micro.vpinToxicity.toFixed(3)}
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[var(--text-muted)] text-[10px]">Bid Depth</div>
                      <div className="text-sm font-bold text-[var(--status-green)] mt-1">
                        {micro.bidDepthTotal.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[var(--text-muted)] text-[10px]">Ask Depth</div>
                      <div className="text-sm font-bold text-[var(--status-red)] mt-1">
                        {micro.askDepthTotal.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* Bid vs Ask Depth Balance Bar */}
                  {(() => {
                    const total = micro.bidDepthTotal + micro.askDepthTotal;
                    const bidShare = total > 0 ? (micro.bidDepthTotal / total) * 100 : 50;
                    return (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                          <span className="text-[var(--status-green)]">Bid {bidShare.toFixed(1)}%</span>
                          <span>Orderbook Depth Balance</span>
                          <span className="text-[var(--status-red)]">Ask {(100 - bidShare).toFixed(1)}%</span>
                        </div>
                        <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="w-full h-2 rounded overflow-hidden" aria-hidden="true">
                          <rect x="0" y="0" width={bidShare} height="6" fill="var(--status-green)" fillOpacity="0.8" />
                          <rect x={bidShare} y="0" width={100 - bidShare} height="6" fill="var(--status-red)" fillOpacity="0.8" />
                        </svg>
                      </div>
                    );
                  })()}

                  <div className="space-y-1">
                    <div className="text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wide pb-1">
                      Active Microstructure Signals
                    </div>
                    <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {micro.detectedPatterns.map((pat) => (
                        <div key={pat.id} className="py-2.5 flex items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-primary)]">
                              {pat.name}
                              <span className="text-[var(--text-muted)] font-mono ml-2">· {pat.id}</span>
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-secondary)]">{pat.evidence}</div>
                          </div>
                          <div className="text-right font-mono text-xs shrink-0 tabular-nums space-y-1">
                            <div
                              className={`font-semibold ${
                                pat.direction === 'BULLISH'
                                  ? 'text-[var(--status-green)]'
                                  : pat.direction === 'BEARISH'
                                  ? 'text-[var(--status-red)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {pat.direction}
                            </div>
                            <div className="text-[10px] text-[var(--text-secondary)]">{pat.confidencePct}% conf</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Rolling Return Correlation Heatmap */}
              <div className="lg:col-span-6 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Network className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Cross-Asset Log-Return Correlation Matrix
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                    N={quantData.correlations.sampleSize} ticks
                  </span>
                </div>

                <div className="p-4 sm:p-5 space-y-3">
                  <div className="overflow-x-auto">
                    <table className="w-full border-separate border-spacing-1 text-xs font-mono tabular-nums">
                      <thead>
                        <tr>
                          <th className="p-1.5 text-left text-[var(--text-muted)] whitespace-nowrap">Pair</th>
                          {quantData.correlations.symbols.map((sym) => (
                            <th key={sym} className="p-1.5 text-center text-[var(--text-secondary)] font-semibold whitespace-nowrap">
                              {sym.replace('/USD', '')}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {quantData.correlations.symbols.map((rowSym, rIdx) => (
                          <tr key={rowSym}>
                            <td className="p-1.5 text-[var(--text-primary)] font-semibold whitespace-nowrap">
                              {rowSym.replace('/USD', '')}
                            </td>
                            {quantData.correlations.matrix[rIdx].map((val, cIdx) => {
                              const isHovered = hoveredCorr?.row === rIdx && hoveredCorr?.col === cIdx;
                              return (
                                <td
                                  key={`${rIdx}-${cIdx}`}
                                  onMouseEnter={() => setHoveredCorr({ row: rIdx, col: cIdx })}
                                  onMouseLeave={() => setHoveredCorr(null)}
                                  style={corrCellStyle(val, rIdx === cIdx)}
                                  className={`p-2 text-center rounded transition-all cursor-default ${
                                    isHovered ? 'ring-1 ring-[var(--accent-cyan)]' : ''
                                  }`}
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

                  <div className="text-[11px] font-mono text-[var(--text-secondary)] pt-1 border-t border-[var(--border-subtle)]">
                    {hoveredCorr
                      ? `Selected: ${quantData.correlations.symbols[hoveredCorr.row]} vs ${quantData.correlations.symbols[hoveredCorr.col]} · Pearson ρ = ${quantData.correlations.matrix[hoveredCorr.row][hoveredCorr.col].toFixed(2)}`
                      : 'Hover any cell to inspect rolling Pearson return correlation across live tick feeds.'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Multi-Agent AI Desk */}
      {subTab === 'MULTI_AGENT' && (
        <div className="space-y-5">
          {/* 4-Agent Consensus Synthesis */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Orchestrated 4-Agent Consensus Synthesis ({selectedAsset.symbol})
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Synthesizes Market Intel, Quant Engine, Pattern Recognition, and Pre-Trade Risk Guardian grounded in live telemetry.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleProbeGeminiProvider()}
                  disabled={isProbingAi}
                  className="px-3 py-2 text-xs font-mono text-[var(--text-primary)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--accent-cyan)]/50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
                  <span>{isProbingAi ? 'Verifying...' : 'Verify Gemini Provider'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunConsensus()}
                  disabled={isRunningConsensus}
                  className="atlas-btn-primary px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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

            <div className="p-4 sm:p-5 space-y-4">
              {/* Interactive Agent Confidence Comparison Chart */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                    <span>4-Agent Confidence Comparison</span>
                    <span>Click any row to focus reasoning console</span>
                  </div>
                  <div className="space-y-2">
                    {agents.map((agent) => {
                      const isSel = activeAgentRole === agent.id;
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          onClick={() => setActiveAgentRole(agent.id)}
                          className="w-full text-left flex items-center gap-3 text-xs font-mono cursor-pointer group"
                        >
                          <span
                            className={`w-36 truncate ${
                              isSel ? 'text-[var(--accent-cyan)] font-semibold' : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {agent.name}
                          </span>
                          <svg viewBox="0 0 100 8" className="flex-1 h-2 overflow-visible" aria-hidden="true">
                            <rect x="0" y="1" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                            <rect
                              x="0"
                              y="1"
                              width={clampNum(agent.confidence, 2, 100)}
                              height="6"
                              rx="3"
                              fill={isSel ? 'var(--accent-cyan)' : 'var(--accent-blue)'}
                              fillOpacity={isSel ? 1 : 0.72}
                            />
                          </svg>
                          <span className="w-10 text-right tabular-nums text-[var(--text-primary)] font-semibold">
                            {agent.confidence}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Consensus Verdict Ring OR Provider Readiness Card */}
                <div className="lg:col-span-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5 flex items-center justify-between gap-4">
                  {consensusReport ? (
                    <>
                      <div className="min-w-0 space-y-1">
                        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                          Latest Consensus · {consensusReport.symbol}
                        </div>
                        <div className="text-lg font-bold font-mono" style={{ color: consensusColor }}>
                          {consensusReport.verdict}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-secondary)] tabular-nums">
                          Edge {consensusReport.expectedEdgeBps >= 0 ? '+' : ''}
                          {consensusReport.expectedEdgeBps} bps · {consensusReport.regime}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(consensusReport.memo, 'CONSENSUS')}
                          className="inline-flex items-center gap-1 mt-1 px-2 py-1 text-[10px] font-mono rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {memoCopied === 'CONSENSUS' ? (
                            <Check className="w-3 h-3 text-[var(--status-green)]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{memoCopied === 'CONSENSUS' ? 'Memo Copied' : 'Copy Memo'}</span>
                        </button>
                      </div>
                      <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                        <svg viewBox="0 0 58 58" className="w-16 h-16 -rotate-90" aria-hidden="true">
                          <circle cx="29" cy="29" r="24" fill="none" stroke="var(--bg-elevated)" strokeWidth="5" />
                          <circle
                            cx="29"
                            cy="29"
                            r="24"
                            fill="none"
                            stroke={consensusColor}
                            strokeWidth="5"
                            strokeLinecap="round"
                            strokeDasharray={consensusRingCirc}
                            strokeDashoffset={consensusRingCirc * (1 - clampNum(consensusReport.confidencePct, 0, 100) / 100)}
                          />
                        </svg>
                        <span className="absolute text-xs font-mono font-bold text-[var(--text-primary)] tabular-nums">
                          {consensusReport.confidencePct}%
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-1.5 text-xs font-mono">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        Consensus Status
                      </div>
                      <div className="text-[var(--text-primary)] font-semibold">
                        Ready to synthesize {selectedAsset.symbol}
                      </div>
                      <p className="text-[11px] font-sans text-[var(--text-secondary)]">
                        Run 4-Agent Consensus to combine Market Intel, Quant Engine, Pattern Recognition, and Risk Guardian into a single audited verdict.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {aiVerifyStatus && (
                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>
                      API Key:{' '}
                      <strong className={aiVerifyStatus.configured ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'}>
                        {aiVerifyStatus.configured ? 'CONFIGURED' : 'UNCONFIGURED'}
                      </strong>
                    </span>
                    <span>·</span>
                    <span>
                      Status:{' '}
                      <strong className={aiVerifyStatus.lastExecutionStatus === 'LIVE_GEMINI_VERIFIED' ? 'text-[var(--status-green)]' : 'text-[var(--accent-cyan)]'}>
                        {aiVerifyStatus.lastExecutionStatus}
                      </strong>
                    </span>
                    {aiVerifyStatus.lastFallbackReason && (
                      <>
                        <span>·</span>
                        <span className="text-[var(--status-amber)]">Reason: {aiVerifyStatus.lastFallbackReason}</span>
                      </>
                    )}
                  </div>
                  <div>
                    Live Calls: <strong className="text-[var(--text-primary)]">{aiVerifyStatus.liveCallCount}</strong> · Fallbacks:{' '}
                    <strong className="text-[var(--text-primary)]">{aiVerifyStatus.fallbackCallCount}</strong>
                    {aiVerifyStatus.lastLatencyMs !== null ? ` · Last Latency: ${aiVerifyStatus.lastLatencyMs}ms` : ''}
                  </div>
                </div>
              )}

              {consensusReport && (
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={consensusReport.isFallback ? 'text-[var(--status-amber)] font-semibold' : 'text-[var(--status-green)] font-semibold'}>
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
                    </div>
                    <span>{new Date(consensusReport.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <pre className="p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-mono text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                    {consensusReport.memo}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* 4 Autonomous Agent Selector Strip */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
            {agents.map((agent) => {
              const isSelected = activeAgentRole === agent.id;
              return (
                <div
                  key={agent.id}
                  onClick={() => setActiveAgentRole(agent.id)}
                  className={`p-4 cursor-pointer transition-colors flex flex-col justify-between ${
                    isSelected ? 'bg-[var(--accent-cyan)]/8' : 'hover:bg-[var(--bg-elevated)]/40'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1 text-xs font-mono">
                      <span className={`font-bold ${isSelected ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-primary)]'}`}>
                        {agent.name}
                      </span>
                      <span className="text-[var(--status-green)] font-semibold">{agent.status}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mb-2">{agent.title}</div>
                    <div className="text-xs text-[var(--text-secondary)] leading-relaxed mb-3 min-h-[56px]">
                      {agent.latestRationale}
                    </div>
                  </div>
                  <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                    <svg viewBox="0 0 100 4" className="w-full h-1 overflow-visible" aria-hidden="true">
                      <rect x="0" y="0" width="100" height="4" rx="2" fill="var(--bg-elevated)" />
                      <rect
                        x="0"
                        y="0"
                        width={clampNum(agent.confidence, 2, 100)}
                        height="4"
                        rx="2"
                        fill={isSelected ? 'var(--accent-cyan)' : 'var(--accent-blue)'}
                      />
                    </svg>
                    <div className="flex items-center justify-between text-xs font-mono text-[var(--text-muted)] tabular-nums">
                      <span>
                        Conf: <strong className="text-[var(--text-primary)]">{agent.confidence}%</strong>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRefreshAgent(agent.id);
                          void handleRunSynthesis(agent.id, `Recalculate live metrics for ${selectedAsset.symbol}`);
                        }}
                        className="p-1 text-[var(--text-secondary)] hover:text-[var(--accent-cyan)] transition-colors cursor-pointer"
                        title="Recalculate Agent Insights"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Gemini Reasoning Console */}
          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <span>Live Agent Reasoning Console</span>
                <span className="text-[11px] font-mono text-[var(--text-muted)]">· {selectedAsset.symbol}</span>
              </div>

              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] overflow-x-auto">
                {(['MARKET_INTEL', 'QUANT_ENGINE', 'PATTERN_RECOG', 'RISK_GUARDIAN'] as AgentRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setActiveAgentRole(role)}
                    className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeAgentRole === role
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {role.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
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
                    className="px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-cyan)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:border-[var(--accent-cyan)]/45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                  className="atlas-input flex-1 px-3.5 py-2 text-xs rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => void handleRunSynthesis()}
                  disabled={isGenerating}
                  className="atlas-btn-primary px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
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
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono">
                    <div className="flex items-center gap-2 flex-wrap text-[var(--text-muted)]">
                      <span className="text-[var(--accent-cyan)] font-semibold">{synthesisOutput.role}</span>
                      <span>·</span>
                      <span className={synthesisOutput.isFallback ? 'text-[var(--status-amber)]' : 'text-[var(--status-green)]'}>
                        {synthesisOutput.executionStatus ?? (synthesisOutput.isFallback ? 'DETERMINISTIC_FALLBACK' : 'LIVE_GEMINI_VERIFIED')}
                      </span>
                      <span>·</span>
                      <span className="text-[var(--text-secondary)]">{synthesisOutput.provider ?? 'unknown-provider'}</span>
                      <span>·</span>
                      <span className="text-[var(--text-secondary)]">{synthesisOutput.modelUsed || 'unknown-model'}</span>
                      {typeof synthesisOutput.latencyMs === 'number' && (
                        <>
                          <span>·</span>
                          <span>{synthesisOutput.latencyMs}ms</span>
                        </>
                      )}
                      {synthesisOutput.tokenUsage && (
                        <>
                          <span>·</span>
                          <span>{synthesisOutput.tokenUsage.totalTokens} tok</span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyText(synthesisOutput.text, 'SYNTHESIS')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {memoCopied === 'SYNTHESIS' ? (
                          <Check className="w-3 h-3 text-[var(--status-green)]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{memoCopied === 'SYNTHESIS' ? 'Copied' : 'Copy'}</span>
                      </button>
                      <span className="text-[var(--text-muted)]">{synthesisOutput.timestamp}</span>
                    </div>
                  </div>
                  <pre className="p-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs text-[var(--text-primary)] font-mono whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                    {synthesisOutput.text}
                  </pre>
                </div>
              )}
            </div>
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
        <MlopsRegistryTabPanel
          quantData={quantData}
          weightDraft={weightDraft}
          setWeightDraft={setWeightDraft}
          weightsFeedback={weightsFeedback}
          onApplyWeights={handleApplyWeights}
          registryBusyId={registryBusyId}
          onModelAction={handleModelAction}
        />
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
            selfInterrogation={mccAaci.selfInterrogation}
            interrogationBusy={mccAaci.interrogationBusy}
            onRunInterrogationCycle={mccAaci.handleRunInterrogationCycle}
            onResolveEscalation={mccAaci.handleResolveEscalation}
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
