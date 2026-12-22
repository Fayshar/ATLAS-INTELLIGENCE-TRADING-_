import React, { useEffect, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type {
  GeminiCapability,
  GeminiResearchEnvelope,
  GeminiTelemetrySummary,
  ResearchExperimentArmRecord,
} from '../domain/intelligenceGatewayPort';
import {
  GEMINI_ARCH_001_COMPONENTS,
  GEMINI_ARCH_BLOCKERS,
  GEMINI_ARCH_PHASES,
  GEMINI_EVALUATION_ARMS,
  GEMINI_FORBIDDEN_ACTIONS,
  GEMINI_VALIDATION_INVARIANTS,
} from '../domain/architectureSpecsCatalog';
import {
  AlertTriangle,
  Check,
  Copy,
  GitBranch,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

interface GeminiResearchGatewayPanelProps {
  selectedAssetSymbol: string;
  timeframe: string;
  onRecordAudit?: (action: string, details: string, isIncident?: boolean) => void;
}

interface VisualDisagreementSummary {
  disagreed: boolean;
  numericalDirection: string;
  visualSentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  deterministicOverrideAuthority: string;
  reason: string | null;
}

type GatewayTab = 'LIVE_GATEWAY' | 'ARM_BENCHMARKS' | 'ARCH_GOVERNANCE';

const CAPABILITY_OPTIONS: { id: GeminiCapability; label: string; desc: string }[] = [
  {
    id: 'MACRO_PROVENANCE_SYNTHESIS',
    label: 'Macro & Provenance Synthesis',
    desc: 'Cross-asset catalyst read grounded in PIT telemetry and source citations.',
  },
  {
    id: 'MULTIMODAL_STRUCTURE_AUDIT',
    label: 'Market Structure Audit',
    desc: 'Liquidity zones, trap risk & structural invalidation review vs deterministic ARATE.',
  },
  {
    id: 'HYPOTHESIS_FORMULATION',
    label: 'Hypothesis Formulation',
    desc: 'Proposes falsifiable alpha assumptions & forensic SL/TP parameters.',
  },
  {
    id: 'ADVERSARIAL_CRITIQUE',
    label: 'Adversarial Critic',
    desc: 'Devil’s advocate audit testing overfitting, look-ahead & regime failure modes.',
  },
  {
    id: 'CIEE_DOSSIER_NARRATIVE',
    label: 'CIEE Dossier Narrative',
    desc: 'Executive synthesis & abstention trigger checklist from CIEE evidence.',
  },
  {
    id: 'SMS_DRIFT_TRIAGE',
    label: 'SMS Drift Triage',
    desc: 'PSI drift root-cause triage & recommended validation experiment.',
  },
];

export const GeminiResearchGatewayPanel: React.FC<GeminiResearchGatewayPanelProps> = ({
  selectedAssetSymbol,
  timeframe,
  onRecordAudit,
}) => {
  const { sessionVersion, isAuthenticated } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<GatewayTab>('LIVE_GATEWAY');
  const [capability, setCapability] = useState<GeminiCapability>('MACRO_PROVENANCE_SYNTHESIS');
  const [operatorQuestion, setOperatorQuestion] = useState<string>('');
  const [telemetry, setTelemetry] = useState<GeminiTelemetrySummary | null>(null);
  const [briefs, setBriefs] = useState<GeminiResearchEnvelope<Record<string, unknown>>[]>([]);
  const [armRecords, setArmRecords] = useState<ResearchExperimentArmRecord[]>([]);
  const [lastDisagreement, setLastDisagreement] = useState<VisualDisagreementSummary | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [isBenchmarking, setIsBenchmarking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [briefFilter, setBriefFilter] = useState<'ALL' | 'VALID' | 'UNAVAILABLE' | 'SCHEMA_REJECTED'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyBrief = (id: string, data: unknown) => {
    try {
      void navigator.clipboard?.writeText(JSON.stringify(data, null, 2));
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const filteredBriefs = briefs.filter((b) => briefFilter === 'ALL' || b.status === briefFilter);

  const loadOverview = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) return;
    try {
      const res = await authorizedFetch('/api/gemini/research/overview');
      if (isCancelled?.()) return;
      if (!res.ok) return;
      const data = await safeParseJson(res);
      if (!isCancelled?.() && data.success) {
        if (data.telemetry) setTelemetry(data.telemetry);
        if (Array.isArray(data.briefs)) setBriefs(data.briefs);
        if (Array.isArray(data.armRecords)) setArmRecords(data.armRecords);
      }
    } catch {
      // Ignore transient startup error
    }
  };

  useEffect(() => {
    let cancelled = false;
    void loadOverview(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [sessionVersion, isAuthenticated]);

  const handleExecuteCapability = async () => {
    setIsExecuting(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/gemini/research/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capability,
          symbol: selectedAssetSymbol,
          timeframe,
          operatorQuestion: operatorQuestion.trim() || undefined,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || `HTTP ${res.status}`);
      }
      if (data.telemetry) setTelemetry(data.telemetry);
      if (data.envelope) {
        setBriefs((prev) => [data.envelope, ...prev].slice(0, 20));
      }
      setLastDisagreement(data.visualDisagreement ?? null);
      onRecordAudit?.(
        'GEMINI_RESEARCH_EXECUTED',
        `${capability} (${selectedAssetSymbol}): ${data.envelope?.status ?? 'UNKNOWN'}`,
        data.envelope?.status === 'SCHEMA_REJECTED'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Research capability call failed');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleRunArmComparison = async () => {
    setIsBenchmarking(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/gemini/research/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedAssetSymbol,
          timeframe: '1D',
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || `HTTP ${res.status}`);
      }
      if (data.telemetry) setTelemetry(data.telemetry);
      if (Array.isArray(data.arms)) {
        setArmRecords((prev) => [...data.arms, ...prev].slice(0, 30));
      }
      if (data.hypothesisEnvelope) {
        setBriefs((prev) => [data.hypothesisEnvelope, ...prev].slice(0, 20));
      }
      setActiveSubTab('ARM_BENCHMARKS');
      onRecordAudit?.(
        'ARM_ABC_BENCHMARK_EXECUTED',
        `${selectedAssetSymbol} · Trials N=${data.updatedTrialsCount}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Arm benchmark failed');
    } finally {
      setIsBenchmarking(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Governance Isolation Header & Gateway Telemetry */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-[var(--border-subtle)] pb-3.5">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Lock className="w-4 h-4 text-[var(--status-green)] shrink-0" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)] tracking-tight">
                Gemini Research Gateway
              </h3>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">ATLAS-GEMINI-ARCH-001 v1.0</span>
              <span className="text-[11px] font-mono text-[var(--status-green)] font-semibold">
                · ADVISORY_ONLY · Execution LOCKED
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Hexagonal IntelligenceGatewayPort with PIT causal filtering, prompt-injection sanitization, calibratedProb protection &amp; fail-closed UNAVAILABLE fallback.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1 p-1 atlas-segmented-group rounded-lg text-xs font-mono">
              {(
                [
                  { id: 'LIVE_GATEWAY', label: 'Live Gateway (6 Capabilities)' },
                  { id: 'ARM_BENCHMARKS', label: 'Arm A / B / C & DSR' },
                  { id: 'ARCH_GOVERNANCE', label: 'Security & Crosswalk' },
                ] as { id: GatewayTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeSubTab === tab.id
                      ? 'atlas-nav-active text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleRunArmComparison()}
              disabled={isBenchmarking}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)] px-3 py-1.5 text-xs font-mono text-[var(--accent-cyan)] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>{isBenchmarking ? 'Benchmarking...' : 'Run Arm A / B / C Loop'}</span>
            </button>
          </div>
        </div>

        {telemetry && (
          <div className="border border-[var(--border-subtle)] bg-[var(--bg-canvas)] rounded-lg overflow-hidden grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
            <div className="p-3">
              <span className="text-[var(--text-muted)] block text-[10px] uppercase tracking-wider">Integration</span>
              <span className={telemetry.integrationEnabled ? 'text-[var(--status-green)] font-semibold mt-0.5 block' : 'text-[var(--status-red)] font-semibold mt-0.5 block'}>
                {telemetry.integrationEnabled ? 'ENABLED' : 'KILL_SWITCH'}
              </span>
            </div>
            <div className="p-3">
              <span className="text-[var(--text-muted)] block text-[10px] uppercase tracking-wider">Model · Key Scope</span>
              <span className={`font-semibold mt-0.5 block truncate ${telemetry.configured ? 'text-[var(--accent-cyan)]' : 'text-[var(--status-amber)]'}`}>
                {telemetry.configured ? telemetry.model : 'UNCONFIGURED'}
              </span>
            </div>
            <div className="p-3">
              <span className="text-[var(--text-muted)] block text-[10px] uppercase tracking-wider">Circuit Breaker</span>
              <span className={telemetry.circuitState === 'CLOSED' ? 'text-[var(--status-green)] font-semibold mt-0.5 block' : 'text-[var(--status-red)] font-semibold mt-0.5 block'}>
                {telemetry.circuitState}
              </span>
            </div>
            <div className="p-3">
              <span className="text-[var(--text-muted)] block text-[10px] uppercase tracking-wider">Valid / Rejected</span>
              <span className="text-[var(--text-primary)] font-semibold mt-0.5 block">
                <span className="text-[var(--status-green)]">{telemetry.validCalls}</span>
                <span className="text-[var(--text-muted)]"> / </span>
                <span className={telemetry.schemaRejectedCalls > 0 ? 'text-[var(--status-red)]' : 'text-[var(--text-secondary)]'}>{telemetry.schemaRejectedCalls}</span>
              </span>
            </div>
            <div className="p-3">
              <span className="text-[var(--text-muted)] block text-[10px] uppercase tracking-wider">Fail-Closed Count</span>
              <span className={`font-semibold mt-0.5 block ${telemetry.unavailableCalls > 0 ? 'text-[var(--status-amber)]' : 'text-[var(--text-secondary)]'}`}>
                {telemetry.unavailableCalls}
              </span>
            </div>
            <div className="p-3">
              <span className="text-[var(--text-muted)] block text-[10px] uppercase tracking-wider">Tokens / Trials N</span>
              <span className="text-[var(--text-primary)] font-semibold mt-0.5 block">
                {telemetry.cumulativeTokens.toLocaleString()} · N={telemetry.cumulativeTrialsTracked}
              </span>
            </div>
          </div>
        )}

        {lastDisagreement?.disagreed && (
          <div className="p-3 rounded-lg border border-[var(--status-amber)]/40 bg-[var(--status-amber)]/10 text-xs font-mono text-[var(--text-primary)] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--status-amber)] shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-[var(--status-amber)]">
                VisualNumericalDisagreementDetected ({selectedAssetSymbol})
              </div>
              <div className="text-[var(--text-secondary)] mt-0.5">{lastDisagreement.reason}</div>
            </div>
          </div>
        )}
      </div>

      {activeSubTab === 'LIVE_GATEWAY' && (
        <>
          <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4">
                <select
                  value={capability}
                  onChange={(e) => setCapability(e.target.value as GeminiCapability)}
                  aria-label="Select Gemini Research Capability"
                  className="atlas-input w-full px-3 py-2 text-xs font-mono rounded-lg"
                >
                  {CAPABILITY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-6">
                <input
                  type="text"
                  value={operatorQuestion}
                  onChange={(e) => setOperatorQuestion(e.target.value)}
                  placeholder={`Optional sanitized research prompt for ${selectedAssetSymbol} (${timeframe})...`}
                  className="atlas-input w-full px-3 py-2 text-xs font-mono rounded-lg placeholder:text-[var(--text-muted)]"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="button"
                  onClick={() => void handleExecuteCapability()}
                  disabled={isExecuting}
                  className="atlas-btn-primary w-full px-3 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {isExecuting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Running...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Execute</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <div className="text-[11px] font-mono text-[var(--text-secondary)]">
              <span className="text-[var(--text-muted)]">Capability: </span>
              {CAPABILITY_OPTIONS.find((c) => c.id === capability)?.desc}
            </div>
            {errorMsg && <div className="text-xs font-mono text-[var(--status-red)]">{errorMsg}</div>}
          </div>

          <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5 flex-wrap gap-2">
              <div className="flex items-center gap-3 flex-wrap">
                <h4 className="text-xs font-semibold font-mono text-[var(--text-primary)] uppercase tracking-wider">
                  Verified Research Briefs ({filteredBriefs.length}/{briefs.length})
                </h4>
                <div className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-md text-[10px] font-mono">
                  {(['ALL', 'VALID', 'UNAVAILABLE', 'SCHEMA_REJECTED'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setBriefFilter(status)}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        briefFilter === status
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {status === 'SCHEMA_REJECTED' ? 'REJECTED' : status}
                    </button>
                  ))}
                </div>
              </div>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                Zero order authority · Fail-closed when key unconfigured
              </span>
            </div>

            {filteredBriefs.length > 0 ? (
              <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden divide-y divide-[var(--border-subtle)]">
                {filteredBriefs.slice(0, 8).map((env) => (
                  <div
                    key={env.envelopeId}
                    className="p-3.5 space-y-2 text-xs font-mono bg-[var(--bg-canvas)]/40 hover:bg-[var(--bg-elevated)]/60 transition-colors"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-1.5 tabular-nums">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[var(--accent-cyan)] font-semibold">{env.capability}</span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--text-primary)]">{env.symbol} ({env.timeframe})</span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span
                          className={
                            env.status === 'VALID'
                              ? 'text-[var(--status-green)] font-semibold'
                              : env.status === 'SCHEMA_REJECTED'
                              ? 'text-[var(--status-red)] font-semibold'
                              : 'text-[var(--status-amber)] font-semibold'
                          }
                        >
                          {env.status}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--text-muted)]">advisoryOnly={String(env.advisoryOnly)}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[var(--text-muted)]">
                        <span>{env.asOfUtc} · {env.latencyMs}ms</span>
                        <button
                          type="button"
                          onClick={() => handleCopyBrief(env.envelopeId, env.data ?? env)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                        >
                          {copiedId === env.envelopeId ? (
                            <Check className="w-3 h-3 text-[var(--status-green)]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span className="text-[10px]">{copiedId === env.envelopeId ? 'Copied' : 'JSON'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-3 flex-wrap">
                      <span>req: {env.requestId}</span>
                      <span>inputHash: {env.inputHash.slice(0, 14)}…</span>
                      <span>dataset: {env.datasetManifestId}</span>
                    </div>

                    {env.status === 'VALID' && env.data ? (
                      <pre className="text-xs text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed bg-[var(--bg-canvas)] p-3 rounded-lg border border-[var(--border-subtle)]">
                        {JSON.stringify(env.data, null, 2)}
                      </pre>
                    ) : (
                      <div className="flex items-start gap-2 text-[var(--status-amber)] text-xs">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div>{env.fallbackNote ?? 'Fail-closed unavailable'}</div>
                          {env.validationErrors.length > 0 && (
                            <div className="text-[var(--status-red)] mt-1">
                              Errors: {env.validationErrors.join(' | ')}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-xs font-mono text-[var(--text-muted)]">
                {briefs.length === 0
                  ? 'Execute a research capability or run the Arm A/B/C loop above to inspect signed advisory envelopes.'
                  : 'No envelopes match the selected status filter.'}
              </div>
            )}
          </div>
        </>
      )}

      {activeSubTab === 'ARM_BENCHMARKS' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {GEMINI_EVALUATION_ARMS.map((arm) => (
              <div key={arm.armId} className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2 text-xs">
                <div className="font-mono font-semibold text-[var(--brand-gold)]">{arm.name}</div>
                <p className="text-[var(--text-secondary)] leading-relaxed">{arm.configuration}</p>
                <p className="text-[var(--text-muted)] font-mono text-[11px] pt-2 border-t border-[var(--border-subtle)]">
                  {arm.primaryQuestion}
                </p>
              </div>
            ))}
          </div>

          <div className="py-2.5 px-3.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono text-[var(--text-secondary)] flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="text-[var(--accent-cyan)] font-semibold">Quantitative Invariants:</span>
            <span>DSR &gt;= {GEMINI_VALIDATION_INVARIANTS.minDeflatedSharpeRatio}</span>
            <span>·</span>
            <span>ECE &lt;= {GEMINI_VALIDATION_INVARIANTS.maxExpectedCalibrationError}</span>
            <span>·</span>
            <span>PSI &lt;= {GEMINI_VALIDATION_INVARIANTS.maxPsiDrift}</span>
            <span>·</span>
            <span className="text-[var(--text-muted)]">{GEMINI_VALIDATION_INVARIANTS.closedBarCausalityRule}</span>
          </div>

          <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-3">
            <div className="text-xs font-semibold font-mono text-[var(--text-primary)] uppercase tracking-wider border-b border-[var(--border-subtle)] pb-2">
              Immutable Research Trial Registry ({armRecords.length} logged runs)
            </div>
            {armRecords.length > 0 ? (
              <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10px] text-[var(--text-muted)] uppercase text-left">
                      <th className="py-2.5 px-3 whitespace-nowrap">Arm</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Hypothesis</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Trial N</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">DSR vs 0.95 Gate</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">PBO</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Brier</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {armRecords.slice(0, 12).map((arm) => {
                      const dsrGate = GEMINI_VALIDATION_INVARIANTS.minDeflatedSharpeRatio;
                      const dsrPass = arm.deflatedSharpeRatio >= dsrGate;
                      const dsrFill = Math.max(0, Math.min(100, arm.deflatedSharpeRatio * 100));
                      return (
                        <tr key={arm.experimentId} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                          <td className="py-2.5 px-3 text-[var(--accent-cyan)] font-semibold">{arm.armId}</td>
                          <td className="py-2.5 px-3 text-[var(--text-primary)]">{arm.hypothesisTitle}</td>
                          <td className="py-2.5 px-3 text-right text-[var(--text-muted)]">{arm.trialCountN}</td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-2 justify-end">
                              <svg width="64" height="6" viewBox="0 0 64 6" className="shrink-0 overflow-visible" aria-hidden="true">
                                <rect x="0" y="1" width="64" height="4" rx="2" fill="var(--border-subtle)" />
                                <rect
                                  x="0"
                                  y="1"
                                  width={String(Math.round((dsrFill / 100) * 64))}
                                  height="4"
                                  rx="2"
                                  fill={dsrPass ? 'var(--status-green)' : 'var(--status-amber)'}
                                />
                                <line
                                  x1={String(Math.round(dsrGate * 64))}
                                  y1="0"
                                  x2={String(Math.round(dsrGate * 64))}
                                  y2="6"
                                  stroke="var(--text-primary)"
                                  strokeWidth="1"
                                  strokeDasharray="1.5 1"
                                />
                              </svg>
                              <span className={`font-semibold w-10 text-right ${dsrPass ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'}`}>
                                {arm.deflatedSharpeRatio.toFixed(3)}
                              </span>
                            </div>
                          </td>
                          <td className={`py-2.5 px-3 text-right ${arm.pboEstimatePct <= 20 ? 'text-[var(--status-green)]' : arm.pboEstimatePct <= 40 ? 'text-[var(--status-amber)]' : 'text-[var(--status-red)]'}`}>
                            {arm.pboEstimatePct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-[var(--text-secondary)]">{arm.brierScore.toFixed(3)}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[var(--text-primary)]">{arm.status}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-6 text-center text-xs font-mono text-[var(--text-muted)]">
                Click Run Arm A / B / C Loop to execute purged walk-forward comparison with N-deflated DSR/PBO logging.
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'ARCH_GOVERNANCE' && (
        <div className="space-y-4">
          {/* Hard-Enforced Forbidden Action Matrix */}
          <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5 flex-wrap gap-2">
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[var(--text-primary)] uppercase">
                <ShieldCheck className="w-4 h-4 text-[var(--status-green)]" />
                <span>Forbidden Action Matrix (Risk Guardian Independent)</span>
              </div>
              <span className="text-xs font-mono text-[var(--status-green)]">ATLAS_LIVE_TRADING_ENABLED=false</span>
            </div>
            <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10px] text-[var(--text-muted)] uppercase text-left font-mono">
                    <th className="py-2.5 px-3 whitespace-nowrap">Rule</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Prohibited Action</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Structural Enforcement Layer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {GEMINI_FORBIDDEN_ACTIONS.map((rule) => (
                    <tr key={rule.id} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-[var(--status-red)] whitespace-nowrap">{rule.id}</td>
                      <td className="py-2.5 px-3 text-[var(--text-primary)]">{rule.prohibitedAction}</td>
                      <td className="py-2.5 px-3 font-mono text-[var(--text-secondary)]">{rule.enforcementLayer}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 9 Proposed Components & Phases 0-5 Crosswalk */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-2.5">
              <div className="text-xs font-mono font-semibold text-[var(--text-primary)] uppercase border-b border-[var(--border-subtle)] pb-2">
                9 Proposed Components ({GEMINI_ARCH_001_COMPONENTS.length}/9 Mapped)
              </div>
              <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden divide-y divide-[var(--border-subtle)] max-h-[340px] overflow-y-auto">
                {GEMINI_ARCH_001_COMPONENTS.map((comp) => (
                  <div key={comp.componentNumber} className="p-2.5 text-xs space-y-1 hover:bg-[var(--bg-elevated)]/60 transition-colors">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-[var(--accent-cyan)]">
                        {comp.componentNumber}. {comp.name}
                      </span>
                      <span className="text-[var(--status-green)]">{comp.status}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)]">{comp.mappedRepoPath}</div>
                    <div className="text-[var(--text-secondary)]">{comp.specification}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-3">
              <div className="text-xs font-mono font-semibold text-[var(--text-primary)] uppercase border-b border-[var(--border-subtle)] pb-2">
                Phases 0–5 Crosswalk &amp; 3 Audit Blockers
              </div>
              <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden divide-y divide-[var(--border-subtle)] max-h-[220px] overflow-y-auto">
                {GEMINI_ARCH_PHASES.map((ph) => (
                  <div key={ph.phaseNumber} className="p-2.5 text-xs space-y-0.5 hover:bg-[var(--bg-elevated)]/60 transition-colors">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-[var(--text-primary)]">{ph.phaseLabel}</span>
                      <span className="text-[var(--accent-cyan)]">{ph.status}</span>
                    </div>
                    <div className="text-[var(--text-secondary)]">{ph.acceptanceEvidence}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">Rollback: {ph.riskAndRollback}</div>
                  </div>
                ))}
              </div>

              <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden divide-y divide-[var(--border-subtle)]">
                {GEMINI_ARCH_BLOCKERS.map((b) => (
                  <div key={b.blockerId} className="text-xs font-mono p-2.5 hover:bg-[var(--bg-elevated)]/60 transition-colors">
                    <div className="text-[var(--status-amber)] font-semibold">{b.title}</div>
                    <div className="text-[var(--text-secondary)] mt-0.5">{b.atlasWorkspaceStatus}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

