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

  return (
    <div className="space-y-4">
      {/* Control Header */}
      <section className="rounded-lg border border-slate-800 bg-slate-950/90 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <Brain className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-cyan-300 font-semibold">Empirical Cognitive Calibration &amp; Lineage</span>
              <span>·</span>
              <span className="text-emerald-300 flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Advisory Only · No Execution/Risk Access
              </span>
            </div>
            <h2 className="text-base font-bold text-slate-100">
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
                className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-200"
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
              className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-200"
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
              className="px-3 py-1.5 rounded border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRunLearningCycle()}
              disabled={runningCycle}
              className="px-3 py-1.5 rounded border border-cyan-600 bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-200 font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningCycle ? 'Running Cycle...' : 'Run Learning Cycle'}</span>
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="p-2.5 rounded border border-emerald-800/70 bg-emerald-950/30 text-xs font-mono text-emerald-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-2.5 rounded border border-rose-800/70 bg-rose-950/30 text-xs font-mono text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Empirical Telemetry KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Calibration Status</div>
          <div className="text-sm font-bold text-cyan-300 mt-1">
            {ledger?.calibrationStatus ?? 'UNCALIBRATED'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Causal Outcomes: {ledger?.sampleSize ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Expected Calibration Error</div>
          <div className="text-sm font-bold text-slate-100 mt-1">
            {ledger?.expectedCalibrationError !== null && ledger?.expectedCalibrationError !== undefined
              ? ledger.expectedCalibrationError.toFixed(4)
              : 'UNCALIBRATED'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Gate Target: &lt;= 0.0500</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Empirical Brier Score</div>
          <div className="text-sm font-bold text-slate-100 mt-1">
            {ledger?.brierScore !== null && ledger?.brierScore !== undefined
              ? ledger.brierScore.toFixed(4)
              : 'N/A'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Beta(1,1) Prior Applied</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="text-[11px] text-slate-400">Knowledge Graph Lineage</div>
          <div className="text-sm font-bold text-emerald-300 mt-1">
            {lineageNodes.length} nodes · {lineageEdgesCount} edges
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            NDJSON Archive Events: {archiveEventsCount}
          </div>
        </div>
      </section>

      {/* Concept Posteriors Table */}
      <section className="rounded-lg border border-slate-800 bg-slate-950/80 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
            Concept Calibration Registry ({concepts.length})
          </h3>
          <span className="text-[11px] font-mono text-slate-500">
            Zero-Sample Guard Active (Returns UNCALIBRATED at N = 0)
          </span>
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 rounded bg-slate-900/60 border border-slate-800/60 animate-pulse" />
            ))}
          </div>
        ) : concepts.length === 0 ? (
          <div className="p-4 rounded border border-slate-800 bg-slate-900/40 text-xs font-mono text-slate-400">
            No concepts evaluated yet. Run an empirical learning cycle to ingest causal bar excursions.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-800 rounded">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[11px] text-slate-400 uppercase">
                  <th className="py-2 px-3">Concept</th>
                  <th className="py-2 px-3">State</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">N</th>
                  <th className="py-2 px-3 text-right">Reliability</th>
                  <th className="py-2 px-3 text-right">Brier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {concepts.map((c) => (
                  <tr key={c.conceptId} className="hover:bg-slate-900/50">
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-200">{c.conceptName}</div>
                      <div className="text-[11px] text-slate-500">{c.category}</div>
                    </td>
                    <td className="py-2 px-3">
                      <span className={c.activeNow ? 'text-emerald-300 font-semibold' : 'text-slate-500'}>
                        {c.activeNow ? 'ACTIVE_NOW' : 'INACTIVE'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-300">{c.calibrationStatus}</td>
                    <td className="py-2 px-3 text-right text-slate-200">{c.sampleSize}</td>
                    <td className="py-2 px-3 text-right font-semibold text-cyan-300">
                      {c.historicalReliabilityPct !== null
                        ? `${c.historicalReliabilityPct.toFixed(1)}%`
                        : 'UNCALIBRATED'}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-400">
                      {c.brierScore !== null ? c.brierScore.toFixed(4) : 'N/A'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Isolated Candidate Model Sandbox + Knowledge Graph Lineage */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Candidate Sandbox */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-cyan-400" />
              <span>Isolated Candidate Models ({candidates.length})</span>
            </h3>
            <span className="text-[11px] font-mono text-emerald-300">Guardian Review Required</span>
          </div>

          <form onSubmit={(e) => void handleStageCandidate(e)} className="flex items-center gap-2 text-xs font-mono">
            <input
              type="text"
              value={newCandidateName}
              onChange={(e) => setNewCandidateName(e.target.value)}
              placeholder="Stage shadow candidate name..."
              className="flex-1 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-200 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={stagingCandidate || !newCandidateName.trim()}
              className="px-3 py-1.5 rounded border border-slate-700 bg-slate-900 hover:border-cyan-500 text-cyan-300 flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Stage Sandbox</span>
            </button>
          </form>

          {candidates.length === 0 ? (
            <div className="p-4 rounded border border-slate-800 bg-slate-900/40 text-xs font-mono text-slate-400">
              No isolated candidates staged. Stage a candidate to evaluate against the active champion.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70 border border-slate-800 rounded text-xs font-mono tabular-nums">
              {candidates.map(({ candidate, comparison }) => (
                <div key={candidate.candidateId} className="p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100 truncate">
                      {candidate.name} · {candidate.version}
                    </span>
                    <span className="text-cyan-300 shrink-0">{candidate.status}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    N={candidate.observedSampleSize} · Sharpe Δ {comparison ? comparison.sharpeDelta.toFixed(2) : 'N/A'} · PSI{' '}
                    {candidate.maxPsiDrift.toFixed(3)} · Exec:{candidate.canAccessExecution ? 'Y' : 'LOCKED'}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500">
                      {comparison?.gateReady
                        ? 'Eligible for Guardian review'
                        : comparison?.blockers[0] ?? 'Evaluating empirical gates'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleProposePromotion(candidate.candidateId)}
                      className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900 hover:border-cyan-500 text-slate-200 text-[11px] whitespace-nowrap"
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
        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5 text-cyan-400" />
              <span>Knowledge Graph Lineage</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-500">Asset · Regime · Concept · Model</span>
          </div>

          <input
            type="text"
            value={lineageQueryNode}
            onChange={(e) => setLineageQueryNode(e.target.value)}
            placeholder="Filter start nodeId (optional)..."
            className="w-full px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 placeholder:text-slate-500"
          />

          {lineageNodes.length === 0 ? (
            <div className="p-4 rounded border border-slate-800 bg-slate-900/40 text-xs font-mono text-slate-400">
              No Knowledge Graph snapshot materialized yet for {selectedAsset.symbol}.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70 border border-slate-800 rounded text-xs font-mono">
              {lineageNodes.slice(0, 20).map((node) => (
                <div key={node.nodeId} className="px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-200 truncate">{node.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{node.nodeType} · {node.nodeId}</div>
                  </div>
                  <div className="text-[11px] text-cyan-300 shrink-0 flex items-center gap-1">
                    {node.calibrationStatus === 'EMPIRICAL_CALIBRATED' ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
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
