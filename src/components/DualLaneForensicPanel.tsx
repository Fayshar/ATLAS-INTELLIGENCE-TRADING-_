import React, { useEffect, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import type {
  DualLaneEvaluationReport,
  LongTermState,
  MicroProfitConfig,
  PositionSnapshot,
} from '../domain/dualLaneStrategies';
import type { Forensic15ScenarioSuiteReport } from '../domain/forensicBacktester';
import type { ResearchExperimentArmRecord } from '../domain/intelligenceGatewayPort';
import { CheckCircle2, Play, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';

interface DualLaneForensicPanelProps {
  mode: 'DUAL_LANE_ENGINES' | 'FORENSIC_AUDIT';
  selectedAssetSymbol: string;
  onRecordAudit?: (action: string, details: string) => void;
}

export const DualLaneForensicPanel: React.FC<DualLaneForensicPanelProps> = ({
  mode,
  selectedAssetSymbol,
  onRecordAudit,
}) => {
  const { sessionVersion, isAuthenticated } = useAuth();

  const [microConfig, setMicroConfig] = useState<MicroProfitConfig>({
    minNetProfitQuote: 18,
    maxLossQuote: 45,
    maxHoldMs: 720_000,
    cooldownMs: 120_000,
  });
  const [microPositions, setMicroPositions] = useState<PositionSnapshot[]>([]);
  const [longTermStates, setLongTermStates] = useState<LongTermState[]>([]);
  const [laneReport, setLaneReport] = useState<DualLaneEvaluationReport | null>(null);
  const [loadingLanes, setLoadingLanes] = useState(false);
  const [laneError, setLaneError] = useState<string | null>(null);

  const [forensicReport, setForensicReport] = useState<Forensic15ScenarioSuiteReport | null>(null);
  const [loadingForensic, setLoadingForensic] = useState(false);
  const [armRecords, setArmRecords] = useState<ResearchExperimentArmRecord[]>([]);
  const [trialsCount, setTrialsCount] = useState(0);
  const [runningBenchmark, setRunningBenchmark] = useState(false);

  const loadLanes = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setLaneReport(null);
      setLoadingLanes(false);
      return;
    }
    setLoadingLanes(true);
    try {
      const res = await authorizedFetch('/api/strategy/lanes/overview');
      if (isCancelled?.()) return;
      if (res.status === 401 || res.status === 403) {
        setLaneReport(null);
        return;
      }
      const data = await safeParseJson(res);
      if (!isCancelled?.() && res.ok && data.success) {
        if (data.microConfig) setMicroConfig(data.microConfig);
        if (Array.isArray(data.microPositions)) setMicroPositions(data.microPositions);
        if (Array.isArray(data.longTermStates)) setLongTermStates(data.longTermStates);
        if (data.report) setLaneReport(data.report);
        setLaneError(null);
      }
    } catch {
      if (!isCancelled?.()) setLaneError('Unable to reach Dual-Lane Strategy service');
    } finally {
      if (!isCancelled?.()) setLoadingLanes(false);
    }
  };

  const loadForensicAndArms = async (isCancelled?: () => boolean) => {
    if (!isAuthenticated) {
      setLoadingForensic(false);
      return;
    }
    setLoadingForensic(true);
    try {
      const [resF, resG] = await Promise.all([
        authorizedFetch('/api/strategy/forensic-audit'),
        authorizedFetch('/api/gemini/research/overview'),
      ]);
      if (isCancelled?.()) return;
      if (resF.ok) {
        const dataF = await safeParseJson(resF);
        if (!isCancelled?.() && dataF.success && dataF.latest) {
          setForensicReport(dataF.latest);
        }
      }
      if (resG.ok) {
        const dataG = await safeParseJson(resG);
        if (!isCancelled?.() && dataG.success) {
          if (Array.isArray(dataG.armRecords)) setArmRecords(dataG.armRecords);
          if (typeof dataG.trialsCount === 'number') setTrialsCount(dataG.trialsCount);
        }
      }
    } catch {
      // Ignore auth or transient unavailability
    } finally {
      if (!isCancelled?.()) setLoadingForensic(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    if (mode === 'DUAL_LANE_ENGINES') {
      void loadLanes(isCancelled);
    } else {
      void loadForensicAndArms(isCancelled);
    }
    return () => {
      cancelled = true;
    };
  }, [mode, sessionVersion, isAuthenticated]);

  const handleEvaluateLanes = async (extra?: {
    rolloverUtcIso?: string;
    toggleThesisPositionId?: string;
  }) => {
    setLoadingLanes(true);
    setLaneError(null);
    try {
      const res = await authorizedFetch('/api/strategy/lanes/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          microConfig,
          ...extra,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.reason || data.error || `HTTP ${res.status}`);
      }
      if (data.microConfig) setMicroConfig(data.microConfig);
      if (Array.isArray(data.microPositions)) setMicroPositions(data.microPositions);
      if (Array.isArray(data.longTermStates)) setLongTermStates(data.longTermStates);
      if (data.report) setLaneReport(data.report);
      onRecordAudit?.(
        'DUAL_LANE_EVALUATED',
        `System A (${data.report.microDecisions.length}) & System B (${data.report.longTermUpdates.length}) evaluated`
      );
    } catch (err) {
      setLaneError(err instanceof Error ? err.message : 'Dual-lane evaluation failed');
    } finally {
      setLoadingLanes(false);
    }
  };

  const handleRunForensicSuite = async () => {
    setLoadingForensic(true);
    try {
      const res = await authorizedFetch('/api/strategy/forensic-audit/run', {
        method: 'POST',
      });
      const data = await safeParseJson(res);
      if (res.ok && data.success && data.latest) {
        setForensicReport(data.latest);
        onRecordAudit?.(
          'FORENSIC_15_SCENARIO_AUDIT_RUN',
          `${data.latest.passedCount}/${data.latest.totalScenarios} scenarios passed`
        );
      }
    } finally {
      setLoadingForensic(false);
    }
  };

  const handleRunArmBenchmark = async () => {
    setRunningBenchmark(true);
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
      if (res.ok && data.success) {
        if (Array.isArray(data.arms)) {
          setArmRecords((prev) => [...data.arms, ...prev].slice(0, 30));
        }
        if (typeof data.updatedTrialsCount === 'number') {
          setTrialsCount(data.updatedTrialsCount);
        }
        onRecordAudit?.(
          'ARM_ABC_BENCHMARK_RUN',
          `${selectedAssetSymbol} · Trials N=${data.updatedTrialsCount}`
        );
      }
    } finally {
      setRunningBenchmark(false);
    }
  };

  if (mode === 'DUAL_LANE_ENGINES') {
    const risk = laneReport?.crossLaneRisk;
    return (
      <div className="space-y-6">
        {/* Header & Cross-Lane Margin Summary */}
        <div className="p-5 atlas-glass-panel-glow rounded-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                Dual-Lane Execution Partition: System A (`micro_harvest`) &amp; System B (`long_term_hold`)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {laneReport?.isolationNote ??
                  'Strict strategy_id ledger partition with Unified Cross-Lane Margin & Drawdown Guardian.'}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  void handleEvaluateLanes({
                    rolloverUtcIso: new Date('2026-11-18T22:00:00.000Z').toISOString(),
                  })
                }
                disabled={loadingLanes}
                className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono text-blue-300 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                Simulate Wed 3x Rollover
              </button>
              <button
                type="button"
                onClick={() => void handleEvaluateLanes()}
                disabled={loadingLanes}
                className="atlas-btn-primary px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingLanes ? 'animate-spin' : ''}`} />
                <span>Evaluate Dual Lanes</span>
              </button>
            </div>
          </div>

          {laneError && (
            <div className="text-xs font-mono text-rose-400">{laneError}</div>
          )}

          {risk && (
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
              <div className="p-3">
                <span className="text-slate-400 block text-[11px]">Micro Lane Notional</span>
                <span className="text-blue-300 font-semibold">${risk.microLaneNotionalQuote.toLocaleString()}</span>
              </div>
              <div className="p-3">
                <span className="text-slate-400 block text-[11px]">Long-Term Notional</span>
                <span className="text-emerald-300 font-semibold">${risk.longTermLaneNotionalQuote.toLocaleString()}</span>
              </div>
              <div className="p-3">
                <span className="text-slate-400 block text-[11px]">Combined Gross</span>
                <span className="text-slate-100 font-semibold">${risk.totalGrossNotionalQuote.toLocaleString()}</span>
              </div>
              <div className="p-3">
                <span className="text-slate-400 block text-[11px]">Margin Util</span>
                <span className={risk.marginUtilizationPct <= 80 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                  {risk.marginUtilizationPct}%
                </span>
              </div>
              <div className="p-3">
                <span className="text-slate-400 block text-[11px]">Combined Float PnL</span>
                <span className={risk.combinedFloatingPnlQuote >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                  {risk.combinedFloatingPnlQuote >= 0 ? '+' : ''}${risk.combinedFloatingPnlQuote.toLocaleString()}
                </span>
              </div>
              <div className="p-3">
                <span className="text-slate-400 block text-[11px]">Cross-Lane Gate</span>
                <span className={risk.newEntriesPermitted ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                  {risk.newEntriesPermitted ? 'ARMED' : 'BLOCKED'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* System A Configuration & Positions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 p-4 atlas-glass-panel rounded-xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              <h4 className="text-xs font-bold font-mono text-blue-300 uppercase tracking-wider">
                System A · micro_harvest Config
              </h4>
            </div>
            <div className="space-y-2.5 text-xs font-mono tabular-nums">
              <label className="block">
                <span className="text-slate-400 block mb-1">Min Net Profit (Quote $)</span>
                <input
                  type="number"
                  step="0.5"
                  value={microConfig.minNetProfitQuote}
                  onChange={(e) =>
                    setMicroConfig((prev) => ({ ...prev, minNetProfitQuote: Number(e.target.value) }))
                  }
                  className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
                />
              </label>
              <label className="block">
                <span className="text-slate-400 block mb-1">Hard Max Loss (Quote $)</span>
                <input
                  type="number"
                  step="1"
                  value={microConfig.maxLossQuote}
                  onChange={(e) =>
                    setMicroConfig((prev) => ({ ...prev, maxLossQuote: Number(e.target.value) }))
                  }
                  className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
                />
              </label>
              <label className="block">
                <span className="text-slate-400 block mb-1">Stagnation Max Hold (seconds)</span>
                <input
                  type="number"
                  step="30"
                  value={Math.round(microConfig.maxHoldMs / 1000)}
                  onChange={(e) =>
                    setMicroConfig((prev) => ({ ...prev, maxHoldMs: Number(e.target.value) * 1000 }))
                  }
                  className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
                />
              </label>
              <label className="block">
                <span className="text-slate-400 block mb-1">Anti-Churn Cooldown (seconds)</span>
                <input
                  type="number"
                  step="15"
                  value={Math.round(microConfig.cooldownMs / 1000)}
                  onChange={(e) =>
                    setMicroConfig((prev) => ({ ...prev, cooldownMs: Number(e.target.value) * 1000 }))
                  }
                  className="atlas-input w-full px-2.5 py-1.5 rounded-lg"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-8 p-4 atlas-glass-panel rounded-xl space-y-3">
            <h4 className="text-xs font-bold font-mono text-slate-200 uppercase tracking-wider border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
              System A Net-of-Friction Decision Table ({microPositions.length} open)
            </h4>
            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                    <th className="py-2.5 px-3 whitespace-nowrap">Position · Symbol</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Gross PnL</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Est Friction</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Net PnL</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {(laneReport?.microDecisions ?? []).map((d) => (
                    <tr key={d.positionId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3 text-slate-200">
                        {d.positionId} · <span className="text-blue-300">{d.symbol}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">
                        ${d.grossPnlQuote.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-blue-300">
                        -${d.estimatedFrictionQuote.toFixed(2)}
                      </td>
                      <td className={`py-2.5 px-3 text-right font-semibold ${d.netPnlQuote >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        ${d.netPnlQuote.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <span className={d.shouldExit ? 'text-blue-300 font-semibold' : 'text-emerald-400 font-semibold'}>
                          {d.action}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {(laneReport?.microDecisions ?? []).length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-400">
                        Sign in to evaluate live micro_harvest lane decisions.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* System B Compounding Hold & Trailing Stop Table */}
        <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
            <h4 className="text-xs font-bold font-mono text-emerald-400 uppercase tracking-wider">
              System B · long_term_hold Monotonic Trailing Ratchet &amp; Carry Ledger ({longTermStates.length} open)
            </h4>
            <span className="text-xs font-mono text-slate-400">
              Survives process restarts · Strictly partitioned from System A
            </span>
          </div>
          <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                  <th className="py-2.5 px-3 whitespace-nowrap">Position · Symbol</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Entry</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Extreme Fav</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Active Stop</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">BE Lock</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Swap Carry</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">R-Mult</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {(laneReport?.longTermUpdates ?? []).map((u) => (
                  <tr key={u.nextState.positionId} className="hover:bg-blue-500/5 transition-colors">
                    <td className="py-2.5 px-3 text-slate-200">
                      {u.nextState.positionId} · <span className="text-emerald-300">{u.nextState.symbol}</span> ({u.nextState.side})
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-300">
                      {u.nextState.entryPrice.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-blue-300">
                      {u.nextState.extremeFavorablePrice.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-blue-300 font-semibold">
                      {u.nextState.activeStopPrice.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span className={u.nextState.breakevenLocked ? 'text-emerald-400' : 'text-slate-500'}>
                        {u.nextState.breakevenLocked ? 'LOCKED' : 'OPEN'}
                      </span>
                    </td>
                    <td className={`py-2.5 px-3 text-right ${u.nextState.accruedSwapQuote >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${u.nextState.accruedSwapQuote.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-200">
                      {(u.decision.rMultiple ?? 0).toFixed(2)}R
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          void handleEvaluateLanes({
                            toggleThesisPositionId: u.nextState.positionId,
                          })
                        }
                        className="atlas-glass-subnode px-2 py-0.5 text-[11px] text-slate-300 rounded-md whitespace-nowrap shrink-0"
                      >
                        {u.nextState.thesisInvalidated ? 'Restore Thesis' : `${u.decision.action}`}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // FORENSIC_AUDIT mode
  return (
    <div className="space-y-6">
      {/* Forensic 15-Scenario Runner Header */}
      <div className="p-5 atlas-glass-panel-glow rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-slate-100">
              Forensic Backtesting Integrity &amp; 15-Scenario Verification Matrix (ATLAS V2.0)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Closes DEF-001 through DEF-006: Bid/Ask asymmetry, gap-through stops, causal clock guard, Wednesday 3x carry &amp; deterministic manifests.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunArmBenchmark()}
              disabled={runningBenchmark}
              className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono text-blue-300 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningBenchmark ? 'Running Arms...' : `Run Arm A/B/C Benchmark (${selectedAssetSymbol})`}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRunForensicSuite()}
              disabled={loadingForensic}
              className="atlas-btn-primary px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{loadingForensic ? 'Verifying...' : 'Run 15-Scenario Suite'}</span>
            </button>
          </div>
        </div>

        {forensicReport ? (
          <div className="space-y-4">
            {/* Defect Closure Strip */}
            <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono">
              {forensicReport.defectRegister.map((d) => (
                <div
                  key={d.defectId}
                  className="p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-200">{d.defectId}</span>
                    <span className={d.status === 'CLOSED' ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                      {d.status}
                    </span>
                  </div>
                  <div className="text-slate-400 text-[11px] leading-snug">{d.title}</div>
                  <div className="text-slate-500 text-[11px]">
                    Verified by: {d.verificationScenarios.join(', ')}
                  </div>
                </div>
              ))}
            </div>

            {/* 15 Scenarios Hairline Table */}
            <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
              <table className="w-full text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                    <th className="py-2.5 px-3 whitespace-nowrap">Scenario</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Defect</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Invariant Verified</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Observed Output</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Manifest SHA-256</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {forensicReport.scenarios.map((s) => (
                    <tr key={s.scenarioId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3 text-slate-100 whitespace-nowrap">
                        <span className="text-blue-300 font-semibold">{s.scenarioId}</span> · {s.title}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">{s.defectCovered}</td>
                      <td className="py-2.5 px-3 text-slate-300 max-w-xs">{s.expectedInvariant}</td>
                      <td className="py-2.5 px-3 text-slate-300">{s.observedResult}</td>
                      <td className="py-2.5 px-3 text-slate-500">{s.manifestSha256.slice(0, 14)}…</td>
                      <td className="py-2.5 px-3 text-right">
                        <span className={`inline-flex items-center gap-1 font-semibold ${s.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {s.passed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          {s.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="py-6 border-y border-slate-300/70 dark:border-slate-700/60 text-center text-xs font-mono text-slate-400">
            Click &ldquo;Run 15-Scenario Suite&rdquo; to execute forensic backtesting invariant checks.
          </div>
        )}
      </div>

      {/* Arm A / B / C Collaborative Benchmark Table */}
      <div className="p-4 atlas-glass-panel rounded-xl space-y-3">
        <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
          <h4 className="text-xs font-bold font-mono text-slate-200 uppercase tracking-wider">
            Arm A (Baseline) vs Arm B (Gemini Research) vs Arm C (Adversarial Critic) · Trials N={trialsCount}
          </h4>
          <span className="text-xs font-mono text-slate-400">
            DSR &amp; PBO multi-trial deflation enforced
          </span>
        </div>

        {armRecords.length > 0 ? (
          <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-xl">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                  <th className="py-2.5 px-3 whitespace-nowrap">Arm · ID</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Hypothesis</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Trial N</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">OOS Sharpe</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">DSR</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">PBO</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Net bps</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {armRecords.slice(0, 12).map((arm) => (
                  <tr key={arm.experimentId} className="hover:bg-blue-500/5 transition-colors">
                    <td className="py-2.5 px-3 text-blue-300 whitespace-nowrap">
                      {arm.armId} <span className="text-slate-500">({arm.symbol})</span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-200">{arm.hypothesisTitle}</td>
                    <td className="py-2.5 px-3 text-right text-slate-400">{arm.trialCountN}</td>
                    <td className="py-2.5 px-3 text-right text-slate-100 font-semibold">{arm.sharpeOos.toFixed(2)}</td>
                    <td className="py-2.5 px-3 text-right text-emerald-300">{arm.deflatedSharpeRatio.toFixed(3)}</td>
                    <td className="py-2.5 px-3 text-right text-blue-300">{arm.pboEstimatePct.toFixed(1)}%</td>
                    <td className={`py-2.5 px-3 text-right ${arm.netReturnAfterCostsBps >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {arm.netReturnAfterCostsBps >= 0 ? '+' : ''}{arm.netReturnAfterCostsBps.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span
                        className={`font-semibold ${
                          arm.status === 'VALIDATED'
                            ? 'text-emerald-400'
                            : arm.status === 'REJECTED'
                            ? 'text-rose-400'
                            : 'text-blue-300'
                        }`}
                      >
                        {arm.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-6 text-center text-xs font-mono text-slate-400">
            No Arm A/B/C comparison runs logged yet. Click &ldquo;Run Arm A/B/C Benchmark&rdquo; above to log DSR/PBO trials.
          </div>
        )}
      </div>
    </div>
  );
};
