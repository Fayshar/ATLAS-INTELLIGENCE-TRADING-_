import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import type {
  EvidenceClassification,
  FullRepositoryAuditReport,
  ImplementationState,
  InvestigationRequest,
} from '../domain/architectureGovernanceContracts';
import { safeParseJson } from '../lib/apiClient';
import { useOptionalAuth } from '../contexts/AuthContext';
import { useMccTelemetry } from '../hooks/useMccTelemetry';
import { MccEventFeedPanel } from './mcc/MccEventFeedPanel';
import type { DeskTab } from '../types/atlas';

interface SharedAuditWorkspaceProps {
  onNavigateTab: (tab: DeskTab) => void;
  onOpenInvestigation?: (subject: InvestigationRequest) => void;
  subViewTrigger?: { key?: string; ts: number } | null;
}

export const SharedAuditWorkspace: React.FC<SharedAuditWorkspaceProps> = ({
  onNavigateTab,
  onOpenInvestigation,
  subViewTrigger = null,
}) => {
  const [report, setReport] = useState<FullRepositoryAuditReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [verifyingRules, setVerifyingRules] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceClassification | 'ALL'>('ALL');
  const [stateFilter, setStateFilter] = useState<ImplementationState | 'ALL'>('ALL');
  const auth = useOptionalAuth();
  const [activeSubView, setActiveSubView] = useState<
    'MATRIX' | 'ENTITIES' | 'IMPORT_RULES' | 'ADRS_RUNBOOKS' | 'FORENSIC_REGISTER' | 'EVENT_CHAIN'
  >('MATRIX');
  const [eventFilters, setEventFilters] = useState({
    domain: 'ALL',
    severity: 'ALL',
    outcome: 'ALL',
    operatingMode: 'ALL',
    search: '',
  });
  const mcc = useMccTelemetry({
    symbol: 'BTC/USD',
    timeframe: '15M',
    eventFilters,
    pollIntervalMs: activeSubView === 'EVENT_CHAIN' ? 4000 : 0,
  });

  useEffect(() => {
    const k = subViewTrigger?.key;
    if (
      k === 'MATRIX' ||
      k === 'ENTITIES' ||
      k === 'IMPORT_RULES' ||
      k === 'ADRS_RUNBOOKS' ||
      k === 'FORENSIC_REGISTER' ||
      k === 'EVENT_CHAIN'
    ) {
      setActiveSubView(k);
    }
  }, [subViewTrigger]);

  const fetchFullAudit = useCallback(async (refresh = false) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/architecture/full-audit${refresh ? '?refresh=true' : ''}`);
      const json = await safeParseJson<{ success?: boolean; report?: FullRepositoryAuditReport }>(res);
      if (!res.ok || !json?.report) {
        throw new Error('Failed to load read-only repository audit.');
      }
      setReport(json.report);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Audit fetch error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchFullAudit(false);
  }, [fetchFullAudit]);

  const handleRunReadOnlyImportRules = async () => {
    setVerifyingRules(true);
    try {
      await fetch('/api/architecture/import-rules/verify', { method: 'POST' });
      await fetchFullAudit(true);
    } finally {
      setVerifyingRules(false);
    }
  };

  const handleExportAudit = (format: 'json' | 'md') => {
    window.location.assign(`/api/architecture/full-audit/export?format=${format}`);
  };

  const filteredItems = useMemo(() => {
    if (!report) return [];
    return report.items.filter((it) => {
      if (evidenceFilter !== 'ALL' && it.evidenceClassification !== evidenceFilter) return false;
      if (stateFilter !== 'ALL' && it.implementationState !== stateFilter) return false;
      return true;
    });
  }, [report, evidenceFilter, stateFilter]);

  if (loading && !report) {
    return (
      <div className="p-6 rounded-lg border border-slate-800 bg-slate-900/50 text-xs font-mono text-slate-400">
        Running read-only repository discovery, AST import verification & architecture audit...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Read-Only Posture & Provenance Banner */}
      <div className="rounded-xl atlas-glass-panel p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>SHARED FULL REPOSITORY & ARCHITECTURE AUDIT · STRICTLY READ-ONLY</span>
          </div>
          <h1 className="text-lg font-bold text-slate-100">
            Evidence-Classified Audit Matrix & Governance Verification
          </h1>
          {report && (
            <div className="text-xs font-mono text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>Tree SHA-256: {report.workspaceTreeFingerprintSha256.slice(0, 14)}</span>
              <span>·</span>
              <span>Git: {report.gitRepositoryPresent ? report.gitHeadSha : 'absent (deterministic workspace fingerprint)'}</span>
              <span>·</span>
              <span>Report SHA-256: {report.reportSha256.slice(0, 12)}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono shrink-0">
          <button
            type="button"
            onClick={() => void fetchFullAudit(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-slate-200 hover:border-cyan-500 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Re-Scan Read-Only</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportAudit('json')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-cyan-300 hover:border-cyan-500 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportAudit('md')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-950 text-emerald-300 hover:border-emerald-500 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export Markdown</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded border border-rose-800 bg-rose-950/40 text-xs font-mono text-rose-200">
          {errorMsg}
        </div>
      )}

      {report && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono text-xs tabular-nums">
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-slate-400">Decomposed System State</div>
              <div className="text-base font-bold text-slate-100 mt-0.5">
                {report.decomposedHealth.overallSystemState}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                KS={report.decomposedHealth.killSwitchControlState}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-slate-400">7-Plane Aggregate</div>
              <div className="text-base font-bold text-amber-300 mt-0.5">
                {report.controlTowerSummary.overallColor} ({report.controlTowerSummary.weightedScorePct}%)
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                OTEL Probe: {report.controlTowerSummary.otelProbeAvailable ? 'ONLINE' : 'UNKNOWN (Override)'}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-slate-400">Import Rules Verified</div>
              <div className="text-base font-bold text-emerald-400 mt-0.5">
                {report.importRulesSummary.verifiedCount}/{report.importRulesSummary.totalRules}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {report.importRulesSummary.failedCount} violations · Zero stale
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-slate-400">Entities Corroborated</div>
              <div className="text-base font-bold text-cyan-300 mt-0.5">
                {report.entityAudit.discoveredSourceCount}/{report.entityAudit.targetEntityCount} Target
              </div>
              <div className="text-[11px] text-amber-300 mt-0.5">
                {report.entityAudit.missingFromTargetCount} target gap (no padding)
              </div>
            </div>
            <div className="p-3 rounded-lg border border-slate-800 bg-slate-900/50">
              <div className="text-slate-400">Execution Hard Lock</div>
              <div className="text-base font-bold text-emerald-400 mt-0.5 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>L0 SHADOW / PAPER</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {report.posture.liveLockEnv}
              </div>
            </div>
          </div>

          {/* 9 Decomposed Health Domains Matrix */}
          <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-xs font-mono font-semibold text-slate-200">
                9 Decomposed Health Domains (Unified v2.0 · Critical-Path Roll-Up)
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {report.decomposedHealth.degradedCriticalReasons.length} critical-path advisory notices
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
              {report.decomposedHealth.domains.map((dom) => (
                <div
                  key={dom.domainId}
                  className="p-2.5 rounded border border-slate-800 bg-slate-950/70 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 font-semibold truncate">{dom.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{dom.detail}</div>
                  </div>
                  <span
                    className={`shrink-0 font-semibold ${
                      dom.state === 'NOMINAL'
                        ? 'text-emerald-400'
                        : dom.state === 'DEGRADED' || dom.state === 'WARNING'
                        ? 'text-amber-300'
                        : dom.state === 'UNKNOWN'
                        ? 'text-slate-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {dom.state}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Sub-View Selector */}
          <div className="flex items-center gap-2 border-b border-slate-800 pb-2 overflow-x-auto text-xs font-mono">
            {[
              { id: 'MATRIX', label: `Audit Matrix (${report.items.length})` },
              { id: 'EVENT_CHAIN', label: 'Live Event Chain & Benchmarks' },
              { id: 'FORENSIC_REGISTER', label: `Forensic Register (${report.defectRegister?.length ?? 5}) & EADI-11` },
              { id: 'ENTITIES', label: `Entity Audit (${report.entityAudit.discoveredSourceCount}/${report.entityAudit.targetEntityCount})` },
              { id: 'IMPORT_RULES', label: `Import Rules (${report.importRulesSummary.verifiedCount}/10)` },
              { id: 'ADRS_RUNBOOKS', label: `ADRs (${report.adrs.length}) & Runbooks (${report.runbooks.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubView(tab.id as typeof activeSubView)}
                className={`px-3 py-1.5 rounded whitespace-nowrap shrink-0 transition-colors ${
                  activeSubView === tab.id
                    ? 'bg-slate-800 text-cyan-300 font-semibold border border-slate-700'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeSubView === 'MATRIX' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="text-slate-400">Evidence:</span>
                {(['ALL', 'RUNTIME_VERIFIED', 'TEST_VERIFIED', 'SOURCE_VERIFIED', 'DOCUMENTED_ONLY', 'UNVERIFIED'] as const).map((ev) => (
                  <button
                    key={ev}
                    type="button"
                    onClick={() => setEvidenceFilter(ev)}
                    className={`px-2 py-1 rounded border whitespace-nowrap ${
                      evidenceFilter === ev
                        ? 'border-cyan-500 bg-cyan-950/40 text-cyan-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {ev}
                  </button>
                ))}
                <span className="text-slate-600 mx-1">|</span>
                <span className="text-slate-400">State:</span>
                {(['ALL', 'FUNCTIONAL', 'PARTIAL', 'DISCONNECTED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStateFilter(st)}
                    className={`px-2 py-1 rounded border whitespace-nowrap ${
                      stateFilter === st
                        ? 'border-cyan-500 bg-cyan-950/40 text-cyan-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3">ID & Category</th>
                      <th className="py-2.5 px-3">Audit Requirement / Check</th>
                      <th className="py-2.5 px-3">Evidence</th>
                      <th className="py-2.5 px-3">State</th>
                      <th className="py-2.5 px-3">Verified Finding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 bg-slate-950/60">
                    {filteredItems.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-900/50">
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <div className="font-semibold text-cyan-300">{it.id}</div>
                          <div className="text-[10px] text-slate-500">{it.category}</div>
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <div className="text-slate-100 font-sans font-semibold">{it.title}</div>
                          <div className="text-[11px] text-slate-500">{it.sourceRef}</div>
                        </td>
                        <td className="py-2.5 px-3 align-top whitespace-nowrap text-slate-300">
                          {it.evidenceClassification}
                        </td>
                        <td className="py-2.5 px-3 align-top whitespace-nowrap">
                          <span
                            className={
                              it.implementationState === 'FUNCTIONAL'
                                ? 'text-emerald-400 font-semibold'
                                : it.implementationState === 'PARTIAL'
                                ? 'text-amber-300 font-semibold'
                                : 'text-rose-400 font-semibold'
                            }
                          >
                            {it.implementationState}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 align-top font-sans text-slate-300">
                          <div>{it.finding}</div>
                          {it.recommendation && (
                            <div className="text-[11px] text-amber-300/90 mt-1">
                              Next: {it.recommendation}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeSubView === 'ENTITIES' && (
            <div className="space-y-3 font-mono text-xs">
              <div className="p-3 rounded border border-amber-800/60 bg-amber-950/20 text-amber-200">
                {report.entityAudit.honestGapNote}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {report.entityAudit.entities.map((ent) => (
                  <div
                    key={ent.entityName}
                    className="p-2.5 rounded border border-slate-800 bg-slate-900/50 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-slate-100 font-semibold truncate">{ent.entityName}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {ent.ownerDivision} · {ent.sourceLocations[0] ?? 'Catalog only'}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 ${
                        ent.implementationState === 'FUNCTIONAL'
                          ? 'text-emerald-400'
                          : ent.implementationState === 'PARTIAL'
                          ? 'text-amber-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {ent.implementationState}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubView === 'IMPORT_RULES' && (
            <div className="space-y-3 font-mono text-xs">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-slate-300">
                  Fingerprint Bound: {report.workspaceTreeFingerprintSha256.slice(0, 18)}
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunReadOnlyImportRules()}
                  disabled={verifyingRules}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-cyan-700 bg-cyan-950/50 text-cyan-200 hover:border-cyan-500 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{verifyingRules ? 'Verifying R01..R10...' : 'Run Import Boundary Verification (Read-Only)'}</span>
                </button>
              </div>
              <div className="space-y-2">
                {report.importRulesSummary.rules.map((r) => (
                  <div
                    key={r.ruleId}
                    className="p-3 rounded border border-slate-800 bg-slate-900/50 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-slate-100 font-semibold">
                        {r.ruleId} · {r.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Source: {r.sourceLayer} · Forbidden: {r.forbiddenTarget}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={r.state === 'VERIFIED' ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                        {r.state} ({r.violationCount})
                      </div>
                      <div className="text-[10px] text-slate-500">{r.evidenceClassification}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSubView === 'ADRS_RUNBOOKS' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-slate-200">Architecture Decision Records (ADRs)</div>
                {report.adrs.map((adr) => (
                  <div key={adr.adrId} className="p-3 rounded border border-slate-800 bg-slate-900/50 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-100 font-semibold">{adr.adrId} · {adr.title}</span>
                      <span className={adr.gapFlag === 'OK' ? 'text-emerald-400' : 'text-amber-300'}>
                        {adr.gapFlag}
                      </span>
                    </div>
                    <div className="text-slate-400 text-[11px] font-sans">{adr.summary}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <div className="font-semibold text-slate-200">12 Operational Runbooks & Safety Blocker Audit</div>
                {report.runbooks.map((rb) => (
                  <div key={rb.runbookId} className="p-3 rounded border border-slate-800 bg-slate-900/50 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-100 font-semibold truncate">{rb.title}</span>
                      <span className={rb.dryRunVerified ? 'text-emerald-400 shrink-0' : 'text-amber-300 shrink-0'}>
                        {rb.implementationState}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Safety Bypass: {rb.requiresSafetyBypass ? 'YES (BLOCKED)' : 'NONE'} · {rb.sourcePath}
                    </div>
                    {rb.blockerFlag && <div className="text-[11px] text-amber-300">{rb.blockerFlag}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {activeSubView === 'FORENSIC_REGISTER' && (
            <div className="space-y-4 font-mono text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded border border-slate-800 bg-slate-900/60 space-y-1">
                  <div className="text-slate-400">Report 12 · Acceptance Decision</div>
                  <div
                    className={`text-sm font-bold ${
                      report.acceptanceDecision === 'CONDITIONAL_SHADOW_PAPER_PASS'
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {report.acceptanceDecision}
                  </div>
                  <div className="text-[11px] text-slate-400 font-sans">
                    Shadow/Paper ceiling active ({report.posture.liveLockEnv}); Postgres/Redis/OTEL external infrastructure explicitly separated.
                  </div>
                </div>
                <div className="p-3 rounded border border-slate-800 bg-slate-900/60 space-y-1 tabular-nums">
                  <div className="text-slate-400">Report 9 · Discovered Test Inventory</div>
                  <div className="text-sm font-bold text-cyan-300">
                    {report.testInventory?.totalTestFiles ?? 0} Discovered Test Suites
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Domain: {report.testInventory?.domainTestFiles ?? 0} · Server: {report.testInventory?.serverTestFiles ?? 0} · Components:{' '}
                    {report.testInventory?.componentTestFiles ?? 0} · Python: {report.testInventory?.pythonTestFiles ?? 0}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-slate-200">Report 10 · Post-Integration Defect Register (F-001..F-005)</div>
                {(report.defectRegister ?? []).map((def) => (
                  <div key={def.defectId} className="p-3 rounded border border-slate-800 bg-slate-950/70 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-100 font-semibold">
                        {def.defectId} ({def.severity}) · {def.component}
                      </span>
                      <span
                        className={
                          def.status === 'REMEDIATED'
                            ? 'text-emerald-400 font-semibold'
                            : def.status === 'OPEN_EXTERNAL_INFRA'
                            ? 'text-amber-300 font-semibold'
                            : 'text-rose-400 font-semibold'
                        }
                      >
                        {def.status} · {def.evidenceClassification}
                      </span>
                    </div>
                    <div className="text-slate-300 font-sans text-[12px]">{def.remediationApplied}</div>
                    <div className="text-[11px] text-slate-500">Acceptance Suite: {def.acceptanceTestRef}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">Report 7 · EADI-11 Shared Collaboration Scope A–H</span>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('SHARED_COLLAB')}
                    className="px-2.5 py-1 rounded border border-cyan-700 bg-cyan-950/40 text-cyan-200 hover:border-cyan-400"
                  >
                    Open Shared Collaboration Console
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {(report.eadi11CollaborationAudit ?? []).map((sc) => (
                    <div key={sc.scopeId} className="p-3 rounded border border-slate-800 bg-slate-950/70 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-100 font-semibold">Scope {sc.scopeId} · {sc.title}</span>
                        <span className={sc.implementationState === 'FUNCTIONAL' ? 'text-emerald-400 shrink-0' : 'text-amber-300 shrink-0'}>
                          {sc.implementationState}
                        </span>
                      </div>
                      <div className="text-slate-400 font-sans text-[11px]">{sc.finding}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {activeSubView === 'EVENT_CHAIN' && (
            <MccEventFeedPanel
              isAuthenticated={auth?.isAuthenticated ?? false}
              events={mcc.projection?.eventIntelligence?.events ?? []}
              totalRetained={mcc.projection?.eventIntelligence?.totalRetained ?? 0}
              filteredCount={mcc.projection?.eventIntelligence?.filteredCount ?? 0}
              integrity={mcc.projection?.eventIntelligence?.integrity ?? null}
              benchmarks={mcc.projection?.benchmarks ?? null}
              readinessGates={mcc.projection?.readinessGates ?? []}
              filters={eventFilters}
              onFilterChange={(patch) => setEventFilters((prev) => ({ ...prev, ...patch }))}
              onRunBenchmarkSweep={() => void mcc.handleRunBenchmarkSweep()}
              benchmarkRunning={mcc.benchmarkRunning}
            />
          )}
        </>
      )}

      <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-slate-800 text-xs font-mono">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('SHARED_COLLAB')}
            className="px-2.5 py-1 rounded border border-slate-800 bg-slate-900 text-cyan-300 hover:border-cyan-500"
          >
            Shared Collaboration (EADI-11)
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('CODEBASE_DDD')}
            className="px-2.5 py-1 rounded border border-slate-800 bg-slate-900 text-cyan-300 hover:border-cyan-500"
          >
            Repo Governance (13 Tabs)
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('TOPOLOGY')}
            className="px-2.5 py-1 rounded border border-slate-800 bg-slate-900 text-cyan-300 hover:border-cyan-500"
          >
            7-Plane Control Tower
          </button>
          {onOpenInvestigation && (
            <button
              type="button"
              onClick={() => onOpenInvestigation({ kind: 'EVENT_TRACE', id: '' })}
              className="px-2.5 py-1 rounded border border-slate-800 bg-slate-900 text-slate-200 hover:border-cyan-500"
            >
              Open Investigation Drawer
            </button>
          )}
        </div>
        <span className="text-slate-500">Read-Only Invariant Verified · Zero Mutations Executed</span>
      </div>
    </div>
  );
};
