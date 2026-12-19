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
    <div className="space-y-6">
      {/* Governance Isolation Header & Gateway Telemetry */}
      <div className="p-5 atlas-glass-panel-glow rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Lock className="w-4 h-4 text-blue-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">
                ATLAS–Gemini Collaborative Research Gateway (ATLAS-GEMINI-ARCH-001 v1.0)
              </h3>
              <span className="text-[11px] font-mono text-emerald-400 font-semibold">
                · ADVISORY_ONLY · Execution PROHIBITED
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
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
                  className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeSubTab === tab.id
                      ? 'atlas-nav-active text-blue-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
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
              className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono text-blue-300 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>{isBenchmarking ? 'Benchmarking...' : 'Run Arm A / B / C Loop'}</span>
            </button>
          </div>
        </div>

        {telemetry && (
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-3">
              <span className="text-slate-400 block text-[11px]">Integration</span>
              <span className={telemetry.integrationEnabled ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {telemetry.integrationEnabled ? 'ENABLED' : 'KILL_SWITCH'}
              </span>
            </div>
            <div className="p-3">
              <span className="text-slate-400 block text-[11px]">Model · Secret Scope</span>
              <span className={telemetry.configured ? 'text-blue-300 font-semibold' : 'text-blue-300 font-semibold'}>
                {telemetry.configured ? telemetry.model : 'SERVER_KEY_UNCONFIGURED'}
              </span>
            </div>
            <div className="p-3">
              <span className="text-slate-400 block text-[11px]">Circuit Breaker</span>
              <span className={telemetry.circuitState === 'CLOSED' ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {telemetry.circuitState}
              </span>
            </div>
            <div className="p-3">
              <span className="text-slate-400 block text-[11px]">Valid / Rejected</span>
              <span className="text-slate-100 font-semibold">
                {telemetry.validCalls} / {telemetry.schemaRejectedCalls}
              </span>
            </div>
            <div className="p-3">
              <span className="text-slate-400 block text-[11px]">Fail-Closed Count</span>
              <span className="text-blue-300 font-semibold">{telemetry.unavailableCalls}</span>
            </div>
            <div className="p-3">
              <span className="text-slate-400 block text-[11px]">Tokens / Trials N</span>
              <span className="text-slate-100 font-semibold">
                {telemetry.cumulativeTokens} · N={telemetry.cumulativeTrialsTracked}
              </span>
            </div>
          </div>
        )}

        {lastDisagreement?.disagreed && (
          <div className="p-3 rounded-lg border border-blue-500/35 bg-blue-950/30 text-xs font-mono text-blue-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                VisualNumericalDisagreementDetected ({selectedAssetSymbol})
              </div>
              <div className="text-blue-300/90 mt-0.5">{lastDisagreement.reason}</div>
            </div>
          </div>
        )}
      </div>

      {activeSubTab === 'LIVE_GATEWAY' && (
        <>
          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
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
                  className="atlas-input w-full px-3 py-2 text-xs font-mono rounded-lg placeholder:text-slate-500"
                />
              </div>
              <div className="md:col-span-2">
                <button
                  type="button"
                  onClick={() => void handleExecuteCapability()}
                  disabled={isExecuting}
                  className="atlas-btn-primary w-full px-3 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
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
            <div className="text-[11px] font-mono text-slate-400">
              Selected Capability: {CAPABILITY_OPTIONS.find((c) => c.id === capability)?.desc}
            </div>
            {errorMsg && <div className="text-xs font-mono text-rose-400">{errorMsg}</div>}
          </div>

          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5 flex-wrap gap-2">
              <h4 className="text-xs font-bold font-mono text-slate-200 uppercase tracking-wider">
                Verified Research Briefs &amp; Schema Audit Trail ({briefs.length})
              </h4>
              <span className="text-xs font-mono text-slate-400">
                Zero order authority · Fail-closed UNAVAILABLE when server key unconfigured
              </span>
            </div>

            {briefs.length > 0 ? (
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50">
                {briefs.slice(0, 8).map((env) => (
                  <div
                    key={env.envelopeId}
                    className="p-3.5 space-y-2 text-xs font-mono hover:bg-slate-500/[0.04] transition-colors"
                  >
                    <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-1.5 tabular-nums">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-blue-300 font-semibold">{env.capability}</span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-200">{env.symbol} ({env.timeframe})</span>
                        <span className="text-slate-600">·</span>
                        <span
                          className={
                            env.status === 'VALID'
                              ? 'text-emerald-400 font-semibold'
                              : env.status === 'SCHEMA_REJECTED'
                              ? 'text-rose-400 font-semibold'
                              : 'text-blue-300 font-semibold'
                          }
                        >
                          {env.status}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">advisoryOnly={String(env.advisoryOnly)}</span>
                      </div>
                      <div className="text-slate-500">
                        {env.asOfUtc} · EAT {env.asOfEat.slice(11, 19)} · {env.latencyMs}ms
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 flex items-center gap-3 flex-wrap">
                      <span>req: {env.requestId}</span>
                      <span>inputHash: {env.inputHash.slice(0, 14)}…</span>
                      <span>dataset: {env.datasetManifestId}</span>
                    </div>

                    {env.status === 'VALID' && env.data ? (
                      <pre className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed bg-slate-900/[0.04] dark:bg-slate-950/60 p-3 rounded-lg border border-slate-300/70 dark:border-slate-700/60">
                        {JSON.stringify(env.data, null, 2)}
                      </pre>
                    ) : (
                      <div className="flex items-start gap-2 text-blue-300 text-xs">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div>{env.fallbackNote ?? 'Fail-closed unavailable'}</div>
                          {env.validationErrors.length > 0 && (
                            <div className="text-rose-400 mt-1">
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
              <div className="py-6 text-center text-xs font-mono text-slate-400">
                Execute a research capability or run the Arm A/B/C loop above to inspect signed advisory envelopes.
              </div>
            )}
          </div>
        </>
      )}

      {activeSubTab === 'ARM_BENCHMARKS' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {GEMINI_EVALUATION_ARMS.map((arm) => (
              <div key={arm.armId} className="p-4 atlas-glass-panel rounded-xl space-y-2 text-xs">
                <div className="font-mono font-bold text-blue-300">{arm.name}</div>
                <p className="text-slate-300 leading-relaxed">{arm.configuration}</p>
                <p className="text-slate-400 font-mono text-[11px] pt-2 border-t border-slate-300/70 dark:border-slate-700/60">
                  {arm.primaryQuestion}
                </p>
              </div>
            ))}
          </div>

          <div className="py-2.5 px-3.5 rounded-xl border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-xs font-mono text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span className="text-blue-300 font-semibold">Mandatory Quantitative Invariants:</span>
            <span>DSR &gt;= {GEMINI_VALIDATION_INVARIANTS.minDeflatedSharpeRatio}</span>
            <span>·</span>
            <span>ECE &lt;= {GEMINI_VALIDATION_INVARIANTS.maxExpectedCalibrationError}</span>
            <span>·</span>
            <span>PSI &lt;= {GEMINI_VALIDATION_INVARIANTS.maxPsiDrift}</span>
            <span>·</span>
            <span className="text-slate-400">{GEMINI_VALIDATION_INVARIANTS.closedBarCausalityRule}</span>
          </div>

          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="text-xs font-bold font-mono text-slate-200 uppercase tracking-wider border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              Immutable Research Trial Registry ({armRecords.length} logged runs)
            </div>
            {armRecords.length > 0 ? (
              <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                      <th className="py-2.5 px-3 whitespace-nowrap">Arm</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Hypothesis</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Trial N</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">DSR (Gate &gt;= 0.95)</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">PBO</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Brier</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                    {armRecords.slice(0, 12).map((arm) => (
                      <tr key={arm.experimentId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3 text-blue-300">{arm.armId}</td>
                        <td className="py-2.5 px-3 text-slate-200">{arm.hypothesisTitle}</td>
                        <td className="py-2.5 px-3 text-right text-slate-400">{arm.trialCountN}</td>
                        <td
                          className={`py-2.5 px-3 text-right font-semibold ${
                            arm.deflatedSharpeRatio >= GEMINI_VALIDATION_INVARIANTS.minDeflatedSharpeRatio
                              ? 'text-emerald-300'
                              : 'text-blue-300'
                          }`}
                        >
                          {arm.deflatedSharpeRatio.toFixed(3)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-blue-300">{arm.pboEstimatePct.toFixed(1)}%</td>
                        <td className="py-2.5 px-3 text-right text-slate-300">{arm.brierScore.toFixed(3)}</td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-200">{arm.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-6 text-center text-xs font-mono text-slate-400">
                Click Run Arm A / B / C Loop to execute purged walk-forward comparison with N-deflated DSR/PBO logging.
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'ARCH_GOVERNANCE' && (
        <div className="space-y-4">
          {/* Hard-Enforced Forbidden Action Matrix */}
          <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
              <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-100 uppercase">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Forbidden Action Matrix (Hard Enforced · Risk Guardian Independent)</span>
              </div>
              <span className="text-xs font-mono text-emerald-400">ATLAS_LIVE_TRADING_ENABLED=false</span>
            </div>
            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left font-mono">
                    <th className="py-2.5 px-3 whitespace-nowrap">Rule</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Prohibited Action</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Structural Enforcement Layer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {GEMINI_FORBIDDEN_ACTIONS.map((rule) => (
                    <tr key={rule.id} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-rose-300 whitespace-nowrap">{rule.id}</td>
                      <td className="py-2.5 px-3 text-slate-200">{rule.prohibitedAction}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-400">{rule.enforcementLayer}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 9 Proposed Components & Phases 0-5 Crosswalk */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="p-4 atlas-glass-panel rounded-xl space-y-2.5">
              <div className="text-xs font-mono font-bold text-slate-200 uppercase border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                9 Proposed Components ({GEMINI_ARCH_001_COMPONENTS.length}/9 Mapped)
              </div>
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-[340px] overflow-y-auto">
                {GEMINI_ARCH_001_COMPONENTS.map((comp) => (
                  <div key={comp.componentNumber} className="p-2.5 text-xs space-y-1 hover:bg-slate-500/[0.04] transition-colors">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-blue-300">
                        {comp.componentNumber}. {comp.name}
                      </span>
                      <span className="text-emerald-400">{comp.status}</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">{comp.mappedRepoPath}</div>
                    <div className="text-slate-300">{comp.specification}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
              <div className="text-xs font-mono font-bold text-slate-200 uppercase border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                Phases 0–5 Crosswalk &amp; 3 Audit Blockers
              </div>
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50 max-h-[220px] overflow-y-auto">
                {GEMINI_ARCH_PHASES.map((ph) => (
                  <div key={ph.phaseNumber} className="p-2.5 text-xs space-y-0.5 hover:bg-slate-500/[0.04] transition-colors">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-slate-100">{ph.phaseLabel}</span>
                      <span className="text-blue-300">{ph.status}</span>
                    </div>
                    <div className="text-slate-300">{ph.acceptanceEvidence}</div>
                    <div className="text-[11px] font-mono text-slate-500">Rollback: {ph.riskAndRollback}</div>
                  </div>
                ))}
              </div>

              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-700/50">
                {GEMINI_ARCH_BLOCKERS.map((b) => (
                  <div key={b.blockerId} className="text-xs font-mono p-2.5 hover:bg-slate-500/[0.04] transition-colors">
                    <div className="text-blue-300 font-semibold">{b.title}</div>
                    <div className="text-slate-300 mt-0.5">{b.atlasWorkspaceStatus}</div>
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

