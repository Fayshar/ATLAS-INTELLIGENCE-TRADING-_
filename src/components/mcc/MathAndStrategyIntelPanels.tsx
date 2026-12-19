import React from 'react';
import { DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG, type MasterScreenObjectiveConfig, type MccCommandType, type ResearchComparisonMode } from '../../domain/mccTelemetry';
import { formatUsd } from '../../lib/formatters';

interface MathIntelligencePanelProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  projection: any;
  onDispatchCommand: (type: MccCommandType, payload?: Record<string, unknown>) => Promise<unknown>;
}

export const MathIntelligencePanel: React.FC<MathIntelligencePanelProps> = ({
  projection,
  onDispatchCommand,
}) => {
  const math = projection?.mathematicalIntelligence;
  const masterCfg: MasterScreenObjectiveConfig =
    projection?.masterScreenConfig ?? DEFAULT_MASTER_SCREEN_OBJECTIVE_CONFIG;

  if (!math) {
    return (
      <div className="p-4 rounded-xl atlas-glass-panel text-xs font-mono text-slate-400">
        Loading live Bayesian calibration &amp; mathematical intelligence stream...
      </div>
    );
  }

  return (
    <section className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
        <div>
          <h3 className="text-sm font-bold text-slate-100">
            Live Mathematical Calibration &amp; Competing Hypotheses
          </h3>
          <p className="text-xs font-mono text-slate-400">
            Model {math.modelVersion} · Window {math.windowBars} bars (N={math.sampleSize}) · Hash {math.provenanceHash?.slice(0, 12)}
          </p>
        </div>
        <span
          className={`text-xs font-mono font-semibold ${
            math.calibration?.calibrationGatePassed ? 'text-emerald-300' : 'text-blue-300'
          }`}
        >
          {math.calibration?.calibrationGatePassed ? 'Calibrated (ECE <= 0.05)' : 'Uncalibrated Gate'}
        </span>
      </div>

      {math.calibration?.warningReason && (
        <div className="p-2.5 rounded-lg bg-blue-950/40 border border-blue-700/70 text-xs font-mono text-blue-200">
          {math.calibration.warningReason}
        </div>
      )}

      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] text-xs font-mono tabular-nums">
        <div className="p-2.5">
          <div className="text-slate-400">ECE / Brier / LogLoss</div>
          <div className="text-slate-100 font-semibold mt-0.5">
            {math.calibration?.ece} / {math.calibration?.brierScore} / {math.calibration?.logLoss}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-slate-400">Entropy / KL Gain</div>
          <div className="text-slate-100 font-semibold mt-0.5">
            {math.entropyBits}b · +{math.informationGainKl}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-slate-400">Hurst / Multiscale</div>
          <div className="text-slate-100 font-semibold mt-0.5">
            H={math.hurstExponent} · {math.multiscaleAlignmentPct}%
          </div>
        </div>
      </div>

      <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-lg bg-slate-500/[0.04]">
        <table className="w-full text-left text-xs font-mono">
          <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
            <tr>
              <th className="py-2.5 px-3.5 whitespace-nowrap">Hypothesis</th>
              <th className="py-2.5 px-3.5 whitespace-nowrap">Raw Score</th>
              <th className="py-2.5 px-3.5 whitespace-nowrap">Calibrated p</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
            {(math.hypotheses ?? []).map((h: {
              id: string;
              rawScore: number;
              calibratedPosterior: number | null;
              rationale: string;
            }) => (
              <tr key={h.id} className="hover:bg-blue-500/5 transition-colors">
                <td className="py-2.5 px-3.5">
                  <div className="text-slate-200 font-semibold">{h.id}</div>
                  <div className="text-[11px] text-slate-500">{h.rationale}</div>
                </td>
                <td className="py-2.5 px-3.5 text-slate-300">{h.rawScore}</td>
                <td className="py-2.5 px-3.5">
                  {h.calibratedPosterior !== null ? (
                    <span className="text-blue-300 font-bold">
                      {(h.calibratedPosterior * 100).toFixed(1)}%
                    </span>
                  ) : (
                    <span className="text-blue-300 text-[11px]">WITHHELD</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {math.quantumResearchComparison && (
        <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-blue-300 font-semibold">
              Quantum-Inspired vs Classical Comparison (Research Only)
            </span>
            <div className="flex items-center gap-0.5 p-0.5 atlas-segmented-group rounded-lg text-[11px]">
              {(['CLASSICAL_ONLY', 'CLASSICAL_VS_QUANTUM'] as ResearchComparisonMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void onDispatchCommand('SetActiveResearchExperiment', { researchComparisonMode: mode })}
                  className={`px-2 py-0.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    masterCfg.researchComparisonMode === mode
                      ? 'bg-blue-500/18 border border-blue-500/35 text-blue-200 font-semibold'
                      : 'border border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'CLASSICAL_ONLY' ? 'Classical Only' : 'Classical vs Quantum'}
                </button>
              ))}
            </div>
          </div>
          <div className="text-slate-300 tabular-nums">
            Classical ({math.quantumResearchComparison.classicalBaseline.modelId}): Sharpe Est{' '}
            {math.quantumResearchComparison.classicalBaseline.sharpeEstimate} · CVaR99{' '}
            {math.quantumResearchComparison.classicalBaseline.cvar99Pct}%
          </div>
          {masterCfg.researchComparisonMode === 'CLASSICAL_VS_QUANTUM' && (
            <div className="text-slate-400">
              Challenger ({math.quantumResearchComparison.quantumInspiredChallenger.modelId}):{' '}
              {math.quantumResearchComparison.quantumInspiredChallenger.promotionVerdict} ·{' '}
              {math.quantumResearchComparison.quantumInspiredChallenger.explanation}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

interface StrategyCandidatesPanelProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  projection: any;
  selectedSymbol: string;
}

export const StrategyCandidatesPanel: React.FC<StrategyCandidatesPanelProps> = ({
  projection,
  selectedSymbol,
}) => {
  const strat = projection?.strategyIntelligence;
  const math = projection?.mathematicalIntelligence;

  return (
    <section className="atlas-glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
        <div>
          <h3 className="text-sm font-bold text-slate-100">
            Live Strategy Candidate Queue (Strictly Separated from OMS Orders)
          </h3>
          <p className="text-xs font-mono text-slate-400 mt-0.5">
            {strat?.candidatePolicyNote ?? 'Strategy candidates possess zero order-routing authority until authorized by Risk Guardian.'}
          </p>
        </div>
        <span className="text-xs font-mono text-blue-300 tabular-nums">
          4-Way Arbitration: {math?.fourWayUtility?.action ?? 'WAIT'} (Net E[R] = {math?.fourWayUtility?.expectedNetUtilityR ?? 0}R)
        </span>
      </div>

      <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04]">
        <div className="xl:col-span-8 overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
              <tr>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Candidate / Strategy</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Direction &amp; Entry</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Stop / Target</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Net R · cR</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Eligibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
              {(strat?.candidates ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 px-3 text-slate-500">
                    No active trade candidates emitted for {selectedSymbol} in current regime (Abstention active).
                  </td>
                </tr>
              ) : (
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                strat.candidates.map((c: any) => (
                  <tr key={c.candidateId} className="hover:bg-blue-500/5 transition-colors">
                    <td className="py-2.5 px-3.5">
                      <div className="text-slate-100 font-semibold">{c.strategyId} v{c.strategyVersion}</div>
                      <div className="text-[10px] text-slate-500">{c.candidateId}</div>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span className={c.proposedDirection === 'BUY' ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                        {c.proposedDirection}
                      </span>{' '}
                      <span className="text-slate-300">{c.entryHypothesis}</span>
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-300">
                      SL {c.stopPriceProposal} · TP {c.targetPriceProposal}
                    </td>
                    <td className="py-2.5 px-3.5">
                      <div className="text-blue-300">{c.expectedNetR}R</div>
                      <div className="text-[10px] text-slate-400">cR={c.frictionRatioCr} · w={c.weightMultiplier}x</div>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span className={c.eligibility ? 'text-blue-300 font-semibold' : 'text-blue-300 font-semibold'}>
                        {c.lifecycleState}
                      </span>
                      {c.rejectionOrDownweightReason && (
                        <div className="text-[10px] text-slate-500 mt-0.5">{c.rejectionOrDownweightReason}</div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="xl:col-span-4 p-3.5 space-y-2 text-xs font-mono tabular-nums">
          <div className="text-emerald-300 font-semibold">Approved Paper / Shadow OMS Book</div>
          <div className="flex justify-between text-slate-400">
            <span>Working Orders:</span>
            <span className="text-slate-100 font-semibold">{strat?.approvedWorkingOrders?.length ?? 0}</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Open Positions:</span>
            <span className="text-slate-100 font-semibold">{strat?.openPositions?.length ?? 0}</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Recorded Fills:</span>
            <span className="text-slate-100 font-semibold">{strat?.recentFillsCount ?? 0}</span>
          </div>
          {(strat?.openPositions ?? []).slice(0, 4).map((p: { symbol: string; side: string; quantity: number; unrealizedPnlUsd: number }) => (
            <div key={p.symbol} className="pt-1.5 border-t border-slate-300/70 dark:border-slate-700/60 flex justify-between">
              <span className="text-slate-200">{p.symbol} ({p.side} {p.quantity})</span>
              <span className={p.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {formatUsd(p.unrealizedPnlUsd)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
