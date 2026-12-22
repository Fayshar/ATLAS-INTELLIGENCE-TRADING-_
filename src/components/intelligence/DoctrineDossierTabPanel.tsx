import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Database,
  Lock,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import type { MarketAsset } from '../../types/atlas';
import type { TradeIntelligenceDossier, TradingHorizon } from '../../domain/totalMarketIntelligence';
import { ProvenanceBadge } from '../ProvenanceBadge';

export type DoctrineExplanationLevel = 'FOUNDATIONAL' | 'PROFESSIONAL' | 'QUANTITATIVE';

export interface FundamentalOverviewPayload {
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
}

export interface DoctrineDossierTabPanelProps {
  selectedAsset: MarketAsset;
  horizon: TradingHorizon;
  setHorizon: React.Dispatch<React.SetStateAction<TradingHorizon>>;
  explanationLevel: DoctrineExplanationLevel;
  setExplanationLevel: React.Dispatch<React.SetStateAction<DoctrineExplanationLevel>>;
  simulateMissingEvidence: boolean;
  setSimulateMissingEvidence: React.Dispatch<React.SetStateAction<boolean>>;
  dossier: TradeIntelligenceDossier | null;
  loadingDossier: boolean;
  fundamentalAsOfUtc: string;
  setFundamentalAsOfUtc: React.Dispatch<React.SetStateAction<string>>;
  syncingFundamentals: boolean;
  fundamentalFeedback: string | null;
  fundamentalOverview: FundamentalOverviewPayload | null;
  onSyncFundamentals: () => void;
  onLoadDoctrineDossier: (silent?: boolean) => void;
  onLoadFundamentalOverview: (asOfOverride?: string) => void;
  onLoadProvenanceRegistry: () => void;
  onNavigateToExecution?: () => void;
}

export const DoctrineDossierTabPanel: React.FC<DoctrineDossierTabPanelProps> = ({
  selectedAsset,
  horizon,
  setHorizon,
  explanationLevel,
  setExplanationLevel,
  simulateMissingEvidence,
  setSimulateMissingEvidence,
  dossier,
  loadingDossier,
  fundamentalAsOfUtc,
  setFundamentalAsOfUtc,
  syncingFundamentals,
  fundamentalFeedback,
  fundamentalOverview,
  onSyncFundamentals: handleSyncFundamentals,
  onLoadDoctrineDossier: loadDoctrineDossier,
  onLoadFundamentalOverview: loadFundamentalOverview,
  onLoadProvenanceRegistry: loadProvenanceRegistry,
  onNavigateToExecution,
}) => {
  return (
        <div className="space-y-6">
          {/* Horizon Controls, Abstention Simulator & Execution Shortcut */}
          <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono text-[var(--text-muted)]">Horizon:</span>
              <div className="atlas-segmented-group flex items-center gap-1 p-1 rounded-lg">
                {(['INTRADAY', 'SWING', 'POSITION', 'STRUCTURAL'] as TradingHorizon[]).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHorizon(h)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      horizon === h
                        ? 'atlas-nav-active text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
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
                className={`px-3 py-1.5 text-xs font-mono rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  simulateMissingEvidence
                    ? 'bg-[var(--status-red)]/15 border-[var(--status-red)]/50 text-[var(--status-red)] font-semibold'
                    : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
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
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
                <span>Refresh Dossier</span>
              </button>

              {onNavigateToExecution && (
                <button
                  type="button"
                  onClick={onNavigateToExecution}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--brand-gold)] px-3 py-1.5 text-xs font-mono text-[var(--brand-gold)] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Execution Desk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {loadingDossier && !dossier ? (
            <div className="p-8 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-center text-xs font-mono text-[var(--text-muted)]">
              Compiling 12-domain Trade Intelligence Dossier for {selectedAsset.symbol}...
            </div>
          ) : dossier ? (
            <>
              {/* Doctrine Decision & Risk Authority Banner */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div
                  className={`lg:col-span-7 p-4 rounded-[10px] border space-y-2.5 ${
                    dossier.recommendation === 'ACTIONABLE'
                      ? 'bg-[var(--status-green)]/10 border-[var(--status-green)]/35'
                      : dossier.recommendation === 'CAUTION_REDUCED'
                      ? 'bg-[var(--status-amber)]/10 border-[var(--status-amber)]/35'
                      : 'bg-[var(--status-red)]/10 border-[var(--status-red)]/35'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      {dossier.recommendation === 'ACTIONABLE' ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--status-green)] shrink-0" />
                      ) : dossier.recommendation === 'ABSTAIN_NO_ACTION' ? (
                        <XCircle className="w-4 h-4 text-[var(--status-red)] shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[var(--status-amber)] shrink-0" />
                      )}
                      <span className="text-sm font-bold font-mono text-[var(--text-primary)]">
                        {dossier.recommendation}
                      </span>
                      <span className="text-xs font-mono text-[var(--text-secondary)]">
                        · {dossier.dossierId} · Bias {dossier.directionalThesis}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-mono">
                      <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      <span
                        className={
                          dossier.riskAuthorityClear ? 'text-[var(--status-green)] font-semibold' : 'text-[var(--status-red)] font-semibold'
                        }
                      >
                        {dossier.riskAuthorityClear ? 'Risk Authority Clear' : 'Risk Boundary Restricted'}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{dossier.riskAuthorityNote}</p>

                  {dossier.abstentionReasons.length > 0 && (
                    <div className="pt-2.5 border-t border-[var(--status-red)]/30 text-xs font-mono text-[var(--status-red)] space-y-1">
                      <div className="font-semibold">
                        Explicit Abstention Triggers (AUTO Execution Blocked):
                      </div>
                      {dossier.abstentionReasons.map((r, i) => (
                        <div key={i}>• {r}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-2 divide-x divide-y divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
                  <div className="p-3.5 space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Verified Coverage</div>
                    <div
                      className={`text-lg font-bold ${
                        dossier.coveragePct >= 75 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
                      }`}
                    >
                      {dossier.coveragePct}%
                    </div>
                    <svg width="100%" height="6" viewBox="0 0 100 6" className="block" aria-hidden="true">
                      <rect x="0" y="1" width="100" height="4" rx="2" fill="var(--border-subtle)" />
                      <rect
                        x="0"
                        y="1"
                        width={String(Math.max(0, Math.min(100, dossier.coveragePct)))}
                        height="4"
                        rx="2"
                        fill={dossier.coveragePct >= 75 ? 'var(--status-green)' : 'var(--status-red)'}
                      />
                      <line x1="75" y1="0" x2="75" y2="6" stroke="var(--text-primary)" strokeWidth="1" strokeDasharray="1.5 1" />
                    </svg>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {dossier.verifiedDomainsCount}/{dossier.applicableDomainsCount} applicable domains
                    </div>
                  </div>

                  <div className="p-3.5 space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Freshness SLA</div>
                    <div
                      className={`text-lg font-bold ${
                        dossier.freshnessScorePct >= 80
                          ? 'text-[var(--status-green)]'
                          : dossier.freshnessScorePct >= 60
                          ? 'text-[var(--status-amber)]'
                          : 'text-[var(--status-red)]'
                      }`}
                    >
                      {dossier.freshnessScorePct}%
                    </div>
                    <svg width="100%" height="6" viewBox="0 0 100 6" className="block" aria-hidden="true">
                      <rect x="0" y="1" width="100" height="4" rx="2" fill="var(--border-subtle)" />
                      <rect
                        x="0"
                        y="1"
                        width={String(Math.max(0, Math.min(100, dossier.freshnessScorePct)))}
                        height="4"
                        rx="2"
                        fill={
                          dossier.freshnessScorePct >= 80
                            ? 'var(--status-green)'
                            : dossier.freshnessScorePct >= 60
                            ? 'var(--status-amber)'
                            : 'var(--status-red)'
                        }
                      />
                    </svg>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {dossier.staleOrMissingCount} stale/missing domains
                    </div>
                  </div>

                  <div className="p-3.5 space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Net Directional Edge</div>
                    <div
                      className={`text-lg font-bold ${
                        dossier.expectedNetEdgeBps >= 0.5
                          ? 'text-[var(--status-green)]'
                          : dossier.expectedNetEdgeBps <= -0.5
                          ? 'text-[var(--status-red)]'
                          : 'text-[var(--accent-cyan)]'
                      }`}
                    >
                      {dossier.expectedNetEdgeBps >= 0 ? '+' : ''}
                      {dossier.expectedNetEdgeBps} bps
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {dossier.directionalThesis} magnitude after spread &amp; fee
                    </div>
                  </div>

                  <div className="p-3.5 space-y-1">
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Reproducibility Hash</div>
                    <div className="text-sm font-bold text-[var(--accent-cyan)] mt-1">
                      {dossier.provenance.reproducibilityHash}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate">
                      {dossier.provenance.inputsDigest}
                    </div>
                  </div>
                </div>
              </div>

              {/* Multi-Level Explanation Engine (Foundational / Professional / Quantitative) */}
              <div className="p-5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-3 border-b border-[var(--border-subtle)] pb-3">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[var(--accent-cyan)]" />
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Unified Multi-Level Explanation Engine ({dossier.symbol})
                    </h3>
                  </div>

                  <div className="atlas-segmented-group flex items-center gap-1 p-1 rounded-lg">
                    {(
                      [
                        { id: 'FOUNDATIONAL', label: 'Level 1 · Foundational' },
                        { id: 'PROFESSIONAL', label: 'Level 2 · Professional' },
                        { id: 'QUANTITATIVE', label: 'Level 3 · Quant' },
                      ] as { id: DoctrineExplanationLevel; label: string }[]
                    ).map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setExplanationLevel(lvl.id)}
                        className={`px-3 py-1 text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          explanationLevel === lvl.id
                            ? 'atlas-nav-active text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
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
                      <span className="font-mono text-blue-300">
                        {dossier.explanations.foundational.whyAbstainOrAct}
                      </span>
                    </div>

                    <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-x divide-slate-200 dark:divide-slate-700/50">
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">1. What the Asset Is</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.whatAssetIs}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">2. What Makes Its Price Move</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.whatMovesPrice}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">3. What Current Market Condition Means</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.currentConditionMeaning}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">4. What the Important Indicators Show</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.foundational.sections.importantIndicatorsShow}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1.5">
                        <div className="font-mono font-semibold text-blue-300">5. What Could Make the Trade Succeed or Fail</div>
                        <div className="text-emerald-300 leading-relaxed">
                          <strong className="font-mono">Succeed:</strong>{' '}
                          {dossier.explanations.foundational.sections.whatCouldSucceedOrFail.succeedCase}
                        </div>
                        <div className="text-rose-300 leading-relaxed">
                          <strong className="font-mono">Fail:</strong>{' '}
                          {dossier.explanations.foundational.sections.whatCouldSucceedOrFail.failCase}
                        </div>
                      </div>
                      <div className="p-3.5 bg-rose-950/10 space-y-1">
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
                    <div className="pb-3 border-b border-slate-300/70 dark:border-slate-700/60 font-mono text-slate-200 leading-relaxed">
                      {dossier.explanations.professional.executiveMemo}
                    </div>

                    <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-x divide-slate-200 dark:divide-slate-700/50">
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">1. Multi-Timeframe Market Structure</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.multiTimeframeStructure}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">2. Fundamental Catalysts</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.fundamentalCatalysts}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">3. Technical Confluence</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.technicalConfluence}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">4. Volatility &amp; Liquidity</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.volatilityAndLiquidity}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">5. Risk/Reward &amp; Position Sizing</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.riskRewardAndSizing}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">6. Correlation &amp; Portfolio Impact</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.correlationAndPortfolioImpact}
                        </p>
                      </div>
                      <div className="md:col-span-2 lg:col-span-3 p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">7. Strategy Performance Under Different Regimes</div>
                        <p className="text-slate-300 leading-relaxed">
                          {dossier.explanations.professional.sections.regimeStrategyPerformance}
                        </p>
                      </div>
                    </div>

                    <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50">
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-slate-200">
                          Desk Counter-Thesis &amp; Drivers
                        </div>
                        {(dossier.explanations?.professional?.bullAndBearDrivers ?? []).map((d, idx) => (
                          <div key={idx} className="text-slate-300 leading-relaxed">
                            • {d}
                          </div>
                        ))}
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-slate-200">
                          Invalidation &amp; Execution Posture
                        </div>
                        {(dossier.explanations?.professional?.invalidationConditions ?? []).map((c, idx) => (
                          <div key={idx} className="text-slate-300 leading-relaxed">
                            • {c}
                          </div>
                        ))}
                        <div className="pt-1 font-mono text-blue-300 font-semibold">
                          Posture: {dossier.explanations.professional.executionPosture}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {explanationLevel === 'QUANTITATIVE' && (
                  <div className="space-y-3 text-xs">
                    <div className="pb-3 border-b border-slate-300/70 dark:border-slate-700/60 font-mono text-blue-300 flex items-center justify-between flex-wrap gap-2">
                      <span>{dossier.explanations.quantitative.statisticalProfile}</span>
                      <span className="text-slate-400">
                        {dossier.explanations.quantitative.reproducibilityNote}
                      </span>
                    </div>

                    <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-x divide-slate-200 dark:divide-slate-700/50">
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">1. Stochastic Processes &amp; Inference</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.stochasticStatisticalInference}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">2. Options Surfaces &amp; Vol Risk Premium</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.optionsSurfaceAndVrp}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">3. Microstructure &amp; Order-Flow Toxicity</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.microstructureOrderFlowToxicity}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">4. Factor Models &amp; Cross-Asset Transmission</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.factorCrossAssetTransmission}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">5. Regime-Dependent Predictive Models</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.regimePredictiveModels}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">6. Bayesian Uncertainty &amp; Probabilistic Forecasts</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.bayesianProbabilisticForecast}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">7. Execution Optimization &amp; Market Impact</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.executionOptimizationImpact}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">8. Portfolio Optimization &amp; Tail-Risk</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.portfolioOptimizationTailRisk}
                        </p>
                      </div>
                      <div className="p-3.5 space-y-1">
                        <div className="font-mono font-semibold text-blue-300">9. Model Drift, Overfitting &amp; OOS Validation</div>
                        <p className="font-mono text-slate-300 leading-relaxed">
                          {dossier.explanations.quantitative.sections.driftOverfittingOosValidation}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* FAD-001 Fundamental Provenance, Origin Independence & Bitemporal PIT Inspector */}
              <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Database className="w-4 h-4 text-blue-400" />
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
                      · RG-04:{' '}
                      <strong
                        className={
                          fundamentalOverview?.eventEvaluation?.phase === 'ACTIVE_WINDOW'
                            ? 'text-rose-400'
                            : fundamentalOverview?.eventEvaluation?.phase === 'PRE_EVENT' ||
                              fundamentalOverview?.eventEvaluation?.phase === 'POST_EVENT'
                            ? 'text-blue-300'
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
                      className="atlas-input px-2.5 py-1 rounded-lg text-slate-200 w-52"
                    />
                    <button
                      type="button"
                      onClick={() => void loadFundamentalOverview()}
                      className="atlas-glass-subnode px-2.5 py-1 rounded-lg text-slate-200 hover:border-blue-500/45 whitespace-nowrap shrink-0"
                    >
                      Query PIT
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSyncFundamentals()}
                      disabled={syncingFundamentals}
                      className="atlas-btn-primary px-3 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingFundamentals ? 'animate-spin' : ''}`} />
                      <span>{syncingFundamentals ? 'Syncing...' : 'Sync Tier-1 Sources'}</span>
                    </button>
                  </div>
                </div>

                {fundamentalFeedback && (
                  <div className="text-xs font-mono text-blue-300">{fundamentalFeedback}</div>
                )}

                <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                  <div className="p-3.5">
                    <div className="text-slate-400">Independent Upstream Origins</div>
                    <div className="text-lg font-bold text-slate-100 mt-0.5 tabular-nums">
                      {fundamentalOverview?.fundamentalSection?.independentOriginCount ?? 0}
                    </div>
                    <div className="text-slate-500 truncate">
                      {(fundamentalOverview?.fundamentalSection?.originIds ?? []).join(', ') ||
                        'No active Tier-1 print recorded yet'}
                    </div>
                  </div>
                  <div className="p-3.5">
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
                  <div className="p-3.5">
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
                  <div className="overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60 pt-2">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-400 text-left">
                          <th className="py-2.5 px-3 whitespace-nowrap">Series</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Origin</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Value</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Epistemic</th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">Published (UTC)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                        {fundamentalOverview!.observations.slice(0, 6).map((obs) => (
                          <tr key={obs.observationId} className="hover:bg-blue-500/5 transition-colors">
                            <td className="py-2.5 px-3 text-slate-200 font-semibold">{obs.seriesId}</td>
                            <td className="py-2.5 px-3 text-blue-300">{obs.upstreamOriginId}</td>
                            <td className="py-2.5 px-3 text-slate-100">
                              {String(obs.normalizedValue)} {obs.normalizedUnit}
                            </td>
                            <td className="py-2.5 px-3 text-slate-400">{obs.epistemicStatus}</td>
                            <td className="py-2.5 px-3 text-right text-slate-400">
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
              <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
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
                      <tr className="border-b border-slate-300/70 dark:border-slate-700/60 text-slate-400 text-left">
                        <th className="py-2.5 pr-4 whitespace-nowrap">Domain</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Quality State</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Epistemic Tag</th>
                        <th className="py-2.5 pr-4 whitespace-nowrap">Observed / Computed Evidence</th>
                        <th className="py-2.5 text-right whitespace-nowrap">Source &amp; SLA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
                      {dossier.evidenceMatrix.map((row) => (
                        <tr key={row.domainId} className="hover:bg-blue-500/5 transition-colors">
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
                                ? 'text-blue-300'
                                : 'text-rose-400'
                            }`}
                          >
                            {row.qualityState}
                          </td>
                          <td className="py-2.5 pr-4 text-blue-300 whitespace-nowrap">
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
                <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Compass className="w-4 h-4 text-blue-400" />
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

                  <div className="border-t border-slate-300/70 dark:border-slate-700/60 divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
                    {dossier.fundamentals.applicableMetrics.map((m, i) => (
                      <div
                        key={i}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-slate-200 font-semibold">{m.label}</div>
                          <div className="text-slate-500">{m.source}</div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-blue-300 font-semibold">{m.value}</div>
                          <div className="text-slate-500">{m.epistemicStatus}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {dossier.fundamentals.notApplicableMetrics.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-xs space-y-1">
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

                  <div className="text-xs text-slate-400 space-y-1 pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60">
                    <div className="font-mono text-slate-300 font-semibold">Explicit Limitations:</div>
                    {dossier.explicitLimitations.map((lim, idx) => (
                      <div key={idx}>• {lim}</div>
                    ))}
                  </div>
                </div>

                {/* Macro, Geopolitical, Derivatives & Behavioural Read */}
                <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Macro, Geopolitical, Derivatives &amp; Behavioural Flow
                    </h3>
                    <span className="text-xs font-mono text-slate-400">
                      Crowding: {dossier.behaviouralSentiment.crowdingState}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
                    {dossier.macroGeopolitical.map((mg) => (
                      <div
                        key={mg.id}
                        className="py-2.5 flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-semibold text-slate-200">{mg.factor}</div>
                          <div className="text-slate-400 mt-0.5">{mg.observedReading}</div>
                        </div>
                        <div className="text-right font-mono shrink-0 tabular-nums">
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

                  <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-xs space-y-1">
                    <div className="flex justify-between font-mono text-slate-200 tabular-nums">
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

                  <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono space-y-1 tabular-nums">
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
                <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                    Contradiction &amp; Counter-Thesis Detector ({dossier.contradictions.length})
                  </h3>
                  {dossier.contradictions.length === 0 ? (
                    <div className="py-2 text-xs font-mono text-emerald-400">
                      No material counter-evidence contradicting current directional posture.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
                      {dossier.contradictions.map((c) => (
                        <div
                          key={c.id}
                          className="py-2.5 space-y-1"
                        >
                          <div className="flex justify-between font-mono">
                            <span className="font-semibold text-slate-200">{c.sourceDomain}</span>
                            <span
                              className={
                                c.severity === 'CRITICAL'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-blue-300 font-semibold'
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

                <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
                    Information Gap &amp; Blind-Spot Detector ({dossier.informationGaps.length})
                  </h3>
                  {dossier.informationGaps.length === 0 ? (
                    <div className="py-2 text-xs font-mono text-emerald-400">
                      Zero missing, stale, or unavailable intelligence gaps across applicable domains.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs">
                      {dossier.informationGaps.map((g) => (
                        <div
                          key={g.gapId}
                          className="py-2.5 space-y-1"
                        >
                          <div className="flex justify-between font-mono">
                            <span className="font-semibold text-slate-200">
                              {g.domainId} ({g.verifiedState})
                            </span>
                            <span
                              className={
                                g.severity === 'BLOCKING'
                                  ? 'text-rose-400 font-bold'
                                  : 'text-blue-300 font-semibold'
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
  );
};
