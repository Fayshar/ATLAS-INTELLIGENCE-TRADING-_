import React, { useCallback, useEffect, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type { MarketAsset } from '../types/atlas';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  GitBranch,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';

interface ConceptCalibrationEntry {
  conceptId: string;
  conceptName: string;
  category: string;
  historicalReliabilityPct: number | null;
  calibrationStatus: 'UNCALIBRATED' | 'PRELIMINARY' | 'EMPIRICAL_CALIBRATED';
  sampleSize: number;
  posteriorMean: number | null;
  brierScore: number | null;
  activeNow: boolean;
  rationale: string;
}

interface CalibrationLedger {
  sampleSize: number;
  calibrationStatus: 'UNCALIBRATED' | 'PRELIMINARY' | 'CALIBRATED';
  brierScore: number | null;
  expectedCalibrationError: number | null;
}

interface KnowledgeGraphLineageNode {
  nodeId: string;
  nodeType: string;
  label: string;
  calibrationStatus?: string;
  sampleSize?: number;
}

interface CandidateEntry {
  candidate: {
    candidateId: string;
    name: string;
    architecture: string;
    version: string;
    status: string;
    observedSampleSize: number;
    candidateSharpeOos: number;
    candidateEce: number | null;
    maxPsiDrift: number;
    isolationEnforced: true;
    canAccessExecution: false;
    canMutateRiskPolicy: false;
    stagedBy: string;
    stagedAtIso: string;
  };
  comparison: {
    gateReady: boolean;
    sharpeDelta: number;
    eceCompliant: boolean;
    psiCompliant: boolean;
    sampleSizeCompliant: boolean;
    blockers: string[];
  } | null;
}

interface CognitiveIntelligencePanelProps {
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset?: (asset: MarketAsset) => void;
}

export const CognitiveIntelligencePanel: React.FC<CognitiveIntelligencePanelProps> = ({
  assets,
  selectedAsset,
  onSelectAsset,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [timeframe, setTimeframe] = useState<'5M' | '15M' | '1H' | '1D'>('15M');
  const [concepts, setConcepts] = useState<ConceptCalibrationEntry[]>([]);
  const [ledger, setLedger] = useState<CalibrationLedger | null>(null);
  const [archiveEventsCount, setArchiveEventsCount] = useState<number>(0);
  const [lineageNodes, setLineageNodes] = useState<KnowledgeGraphLineageNode[]>([]);
  const [lineageEdgesCount, setLineageEdgesCount] = useState<number>(0);
  const [lineageQueryNode, setLineageQueryNode] = useState<string>('');
  const [candidates, setCandidates] = useState<CandidateEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningCycle, setRunningCycle] = useState<boolean>(false);
  const [stagingCandidate, setStagingCandidate] = useState<boolean>(false);
  const [newCandidateName, setNewCandidateName] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conceptFilter, setConceptFilter] = useState<'ALL' | 'ACTIVE'>('ALL');

  const visibleConcepts = concepts.filter((c) => conceptFilter === 'ALL' || c.activeNow);

  const loadCognitiveState = useCallback(
    async (isCancelled?: () => boolean) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const sym = encodeURIComponent(selectedAsset.symbol);
        const nodeParam = lineageQueryNode.trim()
          ? `&nodeId=${encodeURIComponent(lineageQueryNode.trim())}`
          : '';
        const [calRes, kgRes, candRes] = await Promise.all([
          authorizedFetch(`/api/intelligence/concepts/calibration?symbol=${sym}&timeframe=${timeframe}`),
          authorizedFetch(`/api/intelligence/knowledge-graph/lineage?symbol=${sym}&maxDepth=8${nodeParam}`),
          authorizedFetch('/api/quant/models/candidates'),
        ]);

        if (isCancelled?.()) return;

        if (calRes.ok) {
          const calJson = await safeParseJson<{
            success?: boolean;
            concepts?: ConceptCalibrationEntry[];
            ledger?: CalibrationLedger;
            archiveMeta?: { lineCount?: number };
          }>(calRes);
          if (calJson.success) {
            setConcepts(Array.isArray(calJson.concepts) ? calJson.concepts : []);
            setLedger(calJson.ledger ?? null);
            setArchiveEventsCount(Number(calJson.archiveMeta?.lineCount ?? 0));
          }
        }

        if (kgRes.ok) {
          const kgJson = await safeParseJson<{
            success?: boolean;
            reachableNodes?: KnowledgeGraphLineageNode[];
            totalNodes?: number;
            totalEdges?: number;
          }>(kgRes);
          if (kgJson.success) {
            setLineageNodes(Array.isArray(kgJson.reachableNodes) ? kgJson.reachableNodes : []);
            setLineageEdgesCount(Number(kgJson.totalEdges ?? 0));
          }
        }

        if (candRes.ok) {
          const candJson = await safeParseJson<{
            success?: boolean;
            candidates?: CandidateEntry[];
          }>(candRes);
          if (candJson.success) {
            setCandidates(Array.isArray(candJson.candidates) ? candJson.candidates : []);
          }
        }
      } catch (err) {
        if (!isCancelled?.()) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load cognitive intelligence state.');
        }
      } finally {
        if (!isCancelled?.()) setLoading(false);
      }
    },
    [selectedAsset.symbol, timeframe, lineageQueryNode]
  );

  useEffect(() => {
    let cancelled = false;
    void loadCognitiveState(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadCognitiveState]);

  const handleRunLearningCycle = async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningCycle(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/intelligence/learning-cycle/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: selectedAsset.symbol, timeframe }),
      });
      const json = await safeParseJson<{
        success?: boolean;
        error?: string;
        cycle?: { cycleId?: string; outcomesProcessed?: number; ece?: number | null };
      }>(res);
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || `Learning cycle failed (HTTP ${res.status})`);
      } else {
        setStatusMsg(
          `Empirical learning cycle ${json.cycle?.cycleId ?? ''} completed (${json.cycle?.outcomesProcessed ?? 0} causal outcomes).`
        );
        await loadCognitiveState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Learning cycle request failed.');
    } finally {
      setRunningCycle(false);
    }
  };

  const handleStageCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    if (!newCandidateName.trim()) return;
    setStagingCandidate(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/quant/models/candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newCandidateName.trim(),
          architecture: 'Empirical Shadow Candidate',
          targetHorizon: timeframe,
        }),
      });
      const json = await safeParseJson<{ success?: boolean; error?: string; candidate?: { candidateId?: string } }>(res);
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || `Failed to stage candidate (HTTP ${res.status})`);
      } else {
        setNewCandidateName('');
        setStatusMsg(`Staged isolated candidate ${json.candidate?.candidateId ?? ''} with execution & risk locked.`);
        await loadCognitiveState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to stage candidate model.');
    } finally {
      setStagingCandidate(false);
    }
  };

  const handleProposePromotion = async (candidateId: string) => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch(
        `/api/quant/models/candidates/${encodeURIComponent(candidateId)}/propose-promotion`,
        { method: 'POST' }
      );
      const json = await safeParseJson<{ success?: boolean; error?: string; blockers?: string[] }>(res);
      if (!res.ok || !json.success) {
        setErrorMsg(
          json.blockers && json.blockers.length > 0
            ? `${json.error}: ${json.blockers.join(' · ')}`
            : json.error || 'Promotion proposal blocked by empirical gates.'
        );
      } else {
        setStatusMsg(`Shadow promotion proposal submitted for Guardian approval (autoDeployed=false).`);
        await loadCognitiveState();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Promotion proposal failed.');
    }
  };

  const eceValue = ledger?.expectedCalibrationError ?? null;
  const ecePct = eceValue !== null ? Math.min(100, Math.round((eceValue / 0.1) * 100)) : 0;
  const brierValue = ledger?.brierScore ?? null;
  const brierPct = brierValue !== null ? Math.min(100, Math.round((brierValue / 0.35) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* Control Header */}
      <section className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-muted)] flex-wrap">
              <Brain className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
              <span className="text-[var(--accent-cyan)] font-semibold">Empirical Cognitive Calibration &amp; Lineage</span>
              <span>·</span>
              <span className="text-[var(--status-green)] flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Advisory Only · Execution/Risk Locked
              </span>
            </div>
            <h2 className="text-base font-semibold text-[var(--text-primary)] tracking-tight">
              Bayesian Concept Posteriors, Knowledge Graph &amp; Isolated Candidate Sandbox
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            {onSelectAsset && (
              <select
                value={selectedAsset.symbol}
                onChange={(e) => {
                  const found = assets.find((a) => a.symbol === e.target.value);
                  if (found) onSelectAsset(found);
                }}
                aria-label="Select asset for cognitive calibration"
                className="atlas-input px-2.5 py-1.5 rounded-lg"
              >
                {assets.slice(0, 12).map((a) => (
                  <option key={a.symbol} value={a.symbol}>
                    {a.symbol}
                  </option>
                ))}
              </select>
            )}
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as '5M' | '15M' | '1H' | '1D')}
              aria-label="Select timeframe"
              className="atlas-input px-2.5 py-1.5 rounded-lg"
            >
              <option value="5M">5M</option>
              <option value="15M">15M</option>
              <option value="1H">1H</option>
              <option value="1D">1D</option>
            </select>
            <button
              type="button"
              onClick={() => void loadCognitiveState()}
              disabled={loading}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] px-3 py-1.5 text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[var(--accent-cyan)] ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRunLearningCycle()}
              disabled={runningCycle}
              className="atlas-btn-primary px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningCycle ? 'Running Cycle...' : 'Run Learning Cycle'}</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="p-2.5 rounded-lg border border-[var(--status-green)]/40 bg-[var(--status-green)]/10 text-xs font-mono text-[var(--text-primary)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--status-green)] shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-2.5 rounded-lg border border-[var(--status-red)]/40 bg-[var(--status-red)]/10 text-xs font-mono text-[var(--text-primary)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--status-red)] shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Empirical Telemetry KPI Strip with Inline SVG Calibration Gauges */}
      <section className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
        <div className="p-4 space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Calibration Status</div>
          <div
            className={`text-sm font-bold ${
              ledger?.calibrationStatus === 'CALIBRATED'
                ? 'text-[var(--status-green)]'
                : ledger?.calibrationStatus === 'PRELIMINARY'
                ? 'text-[var(--status-amber)]'
                : 'text-[var(--accent-cyan)]'
            }`}
          >
            {ledger?.calibrationStatus ?? 'UNCALIBRATED'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Causal Outcomes: <span className="text-[var(--text-primary)]">{ledger?.sampleSize ?? 0}</span>
          </div>
        </div>
        <div className="p-4 space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Expected Calibration Error</div>
          <div
            className={`text-sm font-bold ${
              eceValue === null
                ? 'text-[var(--text-muted)]'
                : eceValue <= 0.05
                ? 'text-[var(--status-green)]'
                : 'text-[var(--status-red)]'
            }`}
          >
            {eceValue !== null ? eceValue.toFixed(4) : 'UNCALIBRATED'}
          </div>
          <svg width="100%" height="8" viewBox="0 0 120 8" className="block" aria-hidden="true">
            <rect x="0" y="2" width="120" height="4" rx="2" fill="var(--border-subtle)" />
            {eceValue !== null && (
              <rect
                x="0"
                y="2"
                width={String(Math.round((ecePct / 100) * 120))}
                height="4"
                rx="2"
                fill={eceValue <= 0.05 ? 'var(--status-green)' : 'var(--status-red)'}
              />
            )}
            <line x1="60" y1="0" x2="60" y2="8" stroke="var(--text-primary)" strokeWidth="1" strokeDasharray="2 1" />
          </svg>
          <div className="text-[10px] text-[var(--text-muted)]">Gate Target: &lt;= 0.0500 (dashed)</div>
        </div>
        <div className="p-4 space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Empirical Brier Score</div>
          <div
            className={`text-sm font-bold ${
              brierValue === null
                ? 'text-[var(--text-muted)]'
                : brierValue <= 0.2
                ? 'text-[var(--status-green)]'
                : brierValue <= 0.25
                ? 'text-[var(--status-amber)]'
                : 'text-[var(--status-red)]'
            }`}
          >
            {brierValue !== null ? brierValue.toFixed(4) : 'N/A'}
          </div>
          <svg width="100%" height="8" viewBox="0 0 120 8" className="block" aria-hidden="true">
            <rect x="0" y="2" width="120" height="4" rx="2" fill="var(--border-subtle)" />
            {brierValue !== null && (
              <rect
                x="0"
                y="2"
                width={String(Math.round((brierPct / 100) * 120))}
                height="4"
                rx="2"
                fill={brierValue <= 0.2 ? 'var(--status-green)' : brierValue <= 0.25 ? 'var(--status-amber)' : 'var(--status-red)'}
              />
            )}
            <line x1="86" y1="0" x2="86" y2="8" stroke="var(--status-amber)" strokeWidth="1" strokeDasharray="2 1" />
          </svg>
          <div className="text-[10px] text-[var(--text-muted)]">0.25 coin-flip baseline · Beta(1,1)</div>
        </div>
        <div className="p-4 space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">Knowledge Graph Lineage</div>
          <div className="text-sm font-bold text-[var(--status-green)]">
            {lineageNodes.length} nodes · {lineageEdgesCount} edges
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Archive Events: <span className="text-[var(--text-primary)]">{archiveEventsCount}</span>
          </div>
        </div>
      </section>

      {/* Concept Posteriors Table */}
      <section className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              Concept Calibration Registry ({visibleConcepts.length}/{concepts.length})
            </h3>
            <div className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-md text-[10px] font-mono">
              {(['ALL', 'ACTIVE'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setConceptFilter(mode)}
                  className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                    conceptFilter === mode
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {mode === 'ALL' ? 'All' : 'Active Now'}
                </button>
              ))}
            </div>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Zero-Sample Guard Active (UNCALIBRATED at N = 0)
          </span>
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
            ))}
          </div>
        ) : visibleConcepts.length === 0 ? (
          <div className="py-4 border-t border-[var(--border-subtle)] text-xs font-mono text-[var(--text-muted)]">
            {concepts.length === 0
              ? 'No concepts evaluated yet. Run an empirical learning cycle to ingest causal bar excursions.'
              : 'No concepts currently ACTIVE_NOW for this symbol and timeframe.'}
          </div>
        ) : (
          <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10px] text-[var(--text-muted)] uppercase">
                  <th className="py-2.5 px-3 whitespace-nowrap">Concept</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">State</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">N</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Reliability</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Brier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {visibleConcepts.map((c) => {
                  const rel = c.historicalReliabilityPct;
                  const relColor =
                    rel === null
                      ? 'var(--text-muted)'
                      : rel >= 60
                      ? 'var(--status-green)'
                      : rel >= 48
                      ? 'var(--status-amber)'
                      : 'var(--status-red)';
                  return (
                    <tr key={c.conceptId} className="hover:bg-[var(--bg-elevated)]/60 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-[var(--text-primary)]">{c.conceptName}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{c.category}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={c.activeNow ? 'text-[var(--status-green)] font-semibold' : 'text-[var(--text-muted)]'}>
                          {c.activeNow ? 'ACTIVE_NOW' : 'INACTIVE'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">{c.calibrationStatus}</td>
                      <td className="py-2.5 px-3 text-right text-[var(--text-primary)]">{c.sampleSize}</td>
                      <td className="py-2.5 px-3 text-right">
                        {rel !== null ? (
                          <div className="inline-flex items-center gap-2 justify-end">
                            <svg width="56" height="6" viewBox="0 0 56 6" className="shrink-0" aria-hidden="true">
                              <rect x="0" y="1" width="56" height="4" rx="2" fill="var(--border-subtle)" />
                              <rect
                                x="0"
                                y="1"
                                width={String(Math.round((Math.max(0, Math.min(100, rel)) / 100) * 56))}
                                height="4"
                                rx="2"
                                fill={relColor}
                              />
                            </svg>
                            <span className="font-semibold w-11 text-right" style={{ color: relColor }}>
                              {rel.toFixed(1)}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)]">UNCALIBRATED</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[var(--text-secondary)]">
                        {c.brierScore !== null ? c.brierScore.toFixed(4) : 'N/A'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Isolated Candidate Model Sandbox + Knowledge Graph Lineage */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Candidate Sandbox */}
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
              <span>Isolated Candidate Models ({candidates.length})</span>
            </h3>
            <span className="text-[11px] font-mono text-[var(--status-green)]">Guardian Review Required</span>
          </div>

          <form onSubmit={(e) => void handleStageCandidate(e)} className="flex items-center gap-2 text-xs font-mono">
            <input
              type="text"
              value={newCandidateName}
              onChange={(e) => setNewCandidateName(e.target.value)}
              placeholder="Stage shadow candidate name..."
              className="atlas-input flex-1 px-2.5 py-1.5 rounded-lg text-xs"
            />
            <button
              type="submit"
              disabled={stagingCandidate || !newCandidateName.trim()}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)] px-3 py-1.5 text-[var(--accent-cyan)] flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Stage Sandbox</span>
            </button>
          </form>

          {candidates.length === 0 ? (
            <div className="pt-4 border-t border-[var(--border-subtle)] text-xs font-mono text-[var(--text-muted)]">
              No isolated candidates staged. Stage a candidate to evaluate against the active champion.
            </div>
          ) : (
            <div className="border border-[var(--border-subtle)] rounded-lg divide-y divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
              {candidates.map(({ candidate, comparison }) => (
                <div key={candidate.candidateId} className="p-3 space-y-1.5 bg-[var(--bg-canvas)]/40">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)] truncate">
                      {candidate.name} · {candidate.version}
                    </span>
                    <span className={comparison?.gateReady ? 'text-[var(--status-green)] font-semibold shrink-0' : 'text-[var(--status-amber)] shrink-0'}>
                      {candidate.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    N={candidate.observedSampleSize} · Sharpe Δ {comparison ? comparison.sharpeDelta.toFixed(2) : 'N/A'} · PSI{' '}
                    <span className={candidate.maxPsiDrift >= 0.2 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'}>
                      {candidate.maxPsiDrift.toFixed(3)}
                    </span>{' '}
                    · Exec:{candidate.canAccessExecution ? 'Y' : 'LOCKED'}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className={`text-[11px] ${comparison?.gateReady ? 'text-[var(--status-green)]' : 'text-[var(--text-muted)]'}`}>
                      {comparison?.gateReady
                        ? 'Eligible for Guardian review'
                        : comparison?.blockers[0] ?? 'Evaluating empirical gates'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleProposePromotion(candidate.candidateId)}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)] px-2.5 py-1 text-[var(--text-primary)] text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Propose Promotion
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Knowledge Graph Lineage Traversal */}
        <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
              <span>Knowledge Graph Lineage</span>
            </h3>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">Asset · Regime · Concept · Model</span>
          </div>

          <input
            type="text"
            value={lineageQueryNode}
            onChange={(e) => setLineageQueryNode(e.target.value)}
            placeholder="Filter start nodeId (optional)..."
            className="atlas-input w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
          />

          {lineageNodes.length === 0 ? (
            <div className="pt-4 border-t border-[var(--border-subtle)] text-xs font-mono text-[var(--text-muted)]">
              No Knowledge Graph snapshot materialized yet for {selectedAsset.symbol}.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto border border-[var(--border-subtle)] rounded-lg divide-y divide-[var(--border-subtle)] text-xs font-mono">
              {lineageNodes.slice(0, 20).map((node) => (
                <div key={node.nodeId} className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-[var(--bg-elevated)]/60 transition-colors">
                  <div className="min-w-0">
                    <div className="text-[var(--text-primary)] truncate">{node.label}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">{node.nodeType} · {node.nodeId}</div>
                  </div>
                  <div
                    className={`text-[11px] shrink-0 flex items-center gap-1 ${
                      node.calibrationStatus === 'EMPIRICAL_CALIBRATED'
                        ? 'text-[var(--status-green)]'
                        : 'text-[var(--accent-cyan)]'
                    }`}
                  >
                    {node.calibrationStatus === 'EMPIRICAL_CALIBRATED' ? (
                      <CheckCircle2 className="w-3 h-3 text-[var(--status-green)]" />
                    ) : null}
                    <span>{node.calibrationStatus ?? 'NODE'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
