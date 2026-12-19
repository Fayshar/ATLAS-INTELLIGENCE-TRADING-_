import React, { useEffect, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import {
  ASSET_CLASS_LABELS,
  type ContinuousResearchSummary,
  type InstrumentStrategyPortfolio,
  type ShadowPromotionProposal,
  type StatisticalValidationReport,
  type TradingAssetClass,
} from '../domain/tradingIntelligence';
import { BarChart3, CheckCircle2, FlaskConical, RefreshCw, Send, XCircle } from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';

interface StrategyValidationPanelProps {
  onRecordResearchAudit?: (action: string, details: string) => void;
}

export const StrategyValidationPanel: React.FC<StrategyValidationPanelProps> = ({
  onRecordResearchAudit,
}) => {
  const { sessionVersion } = useAuth();
  const [portfolios, setPortfolios] = useState<InstrumentStrategyPortfolio[]>([]);
  const [reports, setReports] = useState<StatisticalValidationReport[]>([]);
  const [proposals, setProposals] = useState<ShadowPromotionProposal[]>([]);
  const [researchLedger, setResearchLedger] = useState<ContinuousResearchSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedSymbol, setSelectedSymbol] = useState<string>('XAUUSD');
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>('STRAT-XAU-REALYIELD');
  const [numTrials, setNumTrials] = useState<number>(6);
  const [validating, setValidating] = useState<boolean>(false);
  const [activeReport, setActiveReport] = useState<StatisticalValidationReport | null>(null);

  // Pillar VII Shadow Proposal Submission
  const [proposalRationale, setProposalRationale] = useState<string>('');
  const [submittingProposal, setSubmittingProposal] = useState<boolean>(false);
  const [proposalFeedback, setProposalFeedback] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await authorizedFetch('/api/intel/pillars/overview');
      const data = await safeParseJson<{
        success?: boolean;
        portfolios?: InstrumentStrategyPortfolio[];
        validationReports?: StatisticalValidationReport[];
        proposals?: ShadowPromotionProposal[];
        researchLedger?: ContinuousResearchSummary;
        error?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || `HTTP ${res.status}`);
        return;
      }
      setPortfolios(data.portfolios ?? []);
      setReports(data.validationReports ?? []);
      setProposals(data.proposals ?? []);
      setResearchLedger(data.researchLedger ?? null);
      if (!activeReport && data.validationReports && data.validationReports.length > 0) {
        setActiveReport(data.validationReports[0]);
      }
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch portfolios and validation.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [sessionVersion]);

  const handleRunValidation = async () => {
    setValidating(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/intel/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategyId: selectedStrategyId,
          instrumentSymbol: selectedSymbol,
          numTrials,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        report?: StatisticalValidationReport;
        error?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success || !data.report) {
        setErrorMsg(data.reason || data.error || `Validation failed (HTTP ${res.status}). Sign in with Analyst, Trader, or Owner.`);
        return;
      }
      setActiveReport(data.report);
      onRecordResearchAudit?.(
        'STATISTICAL_VALIDATION_RUN',
        `${data.report.strategyId} (${data.report.instrumentSymbol}) · t=${data.report.tStatistic}, DSR=${data.report.deflatedSharpe}, Brier=${data.report.brierScore}`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Validation request failed.');
    } finally {
      setValidating(false);
    }
  };

  const handleSubmitShadowProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    const port = portfolios.find((p) => p.instrumentSymbol === selectedSymbol) ?? portfolios[0];
    const assetClass: TradingAssetClass = port?.assetClass ?? 'PRECIOUS_METALS';
    setSubmittingProposal(true);
    setProposalFeedback(null);
    try {
      const res = await authorizedFetch('/api/intel/discovery/propose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategyId: selectedStrategyId,
          strategyName: port?.strategyName ?? `${selectedSymbol} Systematic Sleeve`,
          instrumentSymbol: selectedSymbol,
          assetClass,
          rationale:
            proposalRationale.trim() ||
            `Pillar VII statistical validation passed for ${selectedSymbol}; requesting Risk Guardian Paper approval.`,
          validationReportId: activeReport?.reportId ?? null,
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        proposal?: ShadowPromotionProposal;
        error?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success || !data.proposal) {
        setProposalFeedback(data.reason || data.error || `Proposal failed (HTTP ${res.status}).`);
        return;
      }
      setProposalFeedback(
        `Queued ${data.proposal.proposalId} as ${data.proposal.status} — manual Risk Guardian sign-off required in Risk Desk.`
      );
      setProposalRationale('');
      onRecordResearchAudit?.(
        'SHADOW_PROPOSAL_QUEUED',
        `${data.proposal.proposalId} (${data.proposal.strategyId}) queued PENDING_GUARDIAN_REVIEW`
      );
      await loadData();
    } catch (err) {
      setProposalFeedback(err instanceof Error ? err.message : 'Proposal submission failed.');
    } finally {
      setSubmittingProposal(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/35 rounded-xl text-xs font-mono text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Pillar III: Instrument-Specific Strategy Portfolios */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100">
              Pillar III · Instrument-Specific Strategy Portfolios ({portfolios.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-1.5 text-xs font-mono rounded-lg atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-lg bg-slate-500/[0.04]">
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase text-left">
                <th className="py-2.5 px-3 whitespace-nowrap">Instrument · Class</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Portfolio Strategy</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Stage</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Allocation</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Net Edge (Cost-Adj)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">OOS Sharpe</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Brier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50 tabular-nums">
              {portfolios.map((p) => (
                <tr
                  key={p.portfolioId}
                  onClick={() => {
                    setSelectedSymbol(p.instrumentSymbol);
                    setSelectedStrategyId(p.strategyId);
                  }}
                  className={`cursor-pointer transition-colors ${
                    selectedSymbol === p.instrumentSymbol ? 'bg-blue-500/12' : 'hover:bg-blue-500/5'
                  }`}
                >
                  <td className="py-2.5 px-3">
                    <div className="text-slate-100 font-semibold">{p.instrumentSymbol}</div>
                    <div className="text-slate-500">{ASSET_CLASS_LABELS[p.assetClass]}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="text-slate-200">{p.strategyName}</div>
                    <div className="text-slate-500">{p.strategyId}</div>
                  </td>
                  <td
                    className={`py-2.5 px-3 font-semibold ${
                      p.lifecycleStage === 'PAPER' ? 'text-emerald-400' : 'text-blue-300'
                    }`}
                  >
                    {p.lifecycleStage}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-200">
                    ${p.capitalAllocationUsd.toLocaleString()} ({p.weightPct}%)
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-400 font-semibold">
                    +{p.expectedNetEdgeBps.toFixed(1)} bps
                  </td>
                  <td className="py-2.5 px-3 text-right text-blue-300">{p.sharpeOos.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-200">{p.brierScore.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pillar I: Statistical Validation & Brier Calibration Lab + Pillar VII Shadow Submission */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 p-5 atlas-glass-panel rounded-xl space-y-4 text-xs font-mono">
          <div className="border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
            <h4 className="text-sm font-semibold text-slate-100">
              Pillar I · Statistical Validation &amp; Calibration Runner
            </h4>
            <p className="text-slate-400 font-sans mt-1">
              Runs Student&apos;s t-stat, Deflated Sharpe (trials-adjusted), 70/30 OOS degradation ratio, and Brier reliability scoring.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-slate-400 mb-1">Instrument Portfolio</label>
              <select
                value={selectedSymbol}
                onChange={(e) => {
                  const sym = e.target.value;
                  setSelectedSymbol(sym);
                  const found = portfolios.find((p) => p.instrumentSymbol === sym);
                  if (found) setSelectedStrategyId(found.strategyId);
                }}
                className="atlas-input w-full px-3 py-2 rounded-lg text-slate-100"
              >
                {portfolios.map((p) => (
                  <option key={p.portfolioId} value={p.instrumentSymbol}>
                    {p.instrumentSymbol} · {p.strategyId}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Multiple-Testing Trials (Deflated Sharpe)</label>
              <input
                type="number"
                min={1}
                max={200}
                value={numTrials}
                onChange={(e) => setNumTrials(Math.max(1, Number(e.target.value)))}
                className="atlas-input w-full px-3 py-2 rounded-lg text-slate-100 tabular-nums"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleRunValidation()}
              disabled={validating}
              className="atlas-btn-primary w-full py-2.5 px-4 text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {validating ? 'Running Statistical Gate...' : 'Run Validation & Brier Calibration'}
            </button>
          </div>

          {/* Pillar VII Shadow Proposal Form */}
          <form onSubmit={handleSubmitShadowProposal} className="pt-4 border-t border-slate-300/70 dark:border-slate-700/60 space-y-3">
            <div className="text-slate-200 font-semibold">
              Pillar VII · Submit Shadow Discovery for Guardian Review
            </div>
            <input
              type="text"
              value={proposalRationale}
              onChange={(e) => setProposalRationale(e.target.value)}
              placeholder={`Research rationale for ${selectedSymbol} shadow strategy...`}
              className="atlas-input w-full px-3 py-2 rounded-lg text-slate-100"
            />
            <button
              type="submit"
              disabled={submittingProposal}
              className="w-full py-2 px-4 text-xs font-mono font-semibold bg-emerald-500/10 border border-emerald-500/35 hover:bg-emerald-500/20 text-emerald-300 rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submittingProposal ? 'Submitting Shadow Proposal...' : 'Queue Shadow Proposal (Manual Paper Gate)'}</span>
            </button>
            {proposalFeedback && (
              <div className="text-blue-300 leading-snug">{proposalFeedback}</div>
            )}
          </form>
        </div>

        {/* Right Column: Statistical Report & Recharts Calibration Curve */}
        <div className="lg:col-span-7 p-5 atlas-glass-panel rounded-xl space-y-4 min-w-0">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-3 gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0" />
              <h4 className="text-sm font-semibold text-slate-100">
                Probability Calibration Reliability &amp; Gate Report
              </h4>
            </div>
            {activeReport && (
              <span
                className={`text-xs font-mono font-semibold flex items-center gap-1 shrink-0 ${
                  activeReport.passedStatisticalGate ? 'text-emerald-400' : 'text-blue-300'
                }`}
              >
                {activeReport.passedStatisticalGate ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" />
                )}
                <span>{activeReport.passedStatisticalGate ? 'GATE PASSED' : 'REVIEW'}</span>
              </span>
            )}
          </div>

          {activeReport ? (
            <div className="space-y-4">
              <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] text-xs font-mono tabular-nums">
                <div className="p-3">
                  <div className="text-slate-400">t-Stat</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">{activeReport.tStatistic.toFixed(2)}</div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">p-Value</div>
                  <div className="text-sm font-bold text-blue-300 mt-0.5">{activeReport.pValue.toFixed(4)}</div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">Deflated Sharpe</div>
                  <div className="text-sm font-bold text-emerald-400 mt-0.5">{activeReport.deflatedSharpe.toFixed(2)}</div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">OOS Retention</div>
                  <div className="text-sm font-bold text-slate-100 mt-0.5">{activeReport.oosDegradationRatio.toFixed(2)}x</div>
                </div>
                <div className="p-3">
                  <div className="text-slate-400">Brier Score</div>
                  <div className="text-sm font-bold text-emerald-400 mt-0.5">{activeReport.brierScore.toFixed(4)}</div>
                </div>
              </div>

              <div className="h-56 w-full min-w-0 border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] rounded-lg p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={activeReport.calibrationBins}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(56, 189, 248, 0.08)" />
                    <XAxis dataKey="binLabel" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <YAxis domain={[0, 1]} tick={{ fill: '#94a3b8', fontSize: 10 }} width={40} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#071124',
                        borderColor: 'rgba(34, 211, 238, 0.35)',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    />
                    <Bar dataKey="observedWinFreq" name="Observed Win Freq" fill="#10b981" fillOpacity={0.65} />
                    <Line
                      type="monotone"
                      dataKey="meanPredictedProb"
                      name="Predicted Probability"
                      stroke="#3b82f6"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
              Select a portfolio and run <strong className="text-blue-300">Validation &amp; Brier Calibration</strong> to inspect out-of-sample calibration bins.
            </div>
          )}

          {/* Pillar VII Concept Reliability Summary */}
          {researchLedger && (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono text-slate-400">
                <span>Pillar VII · Concept Reliability &amp; Drift</span>
                <span className="tabular-nums">
                  Pending: {researchLedger.pendingProposalsCount} · Paper Approved: {researchLedger.approvedPaperCount}
                </span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
                {researchLedger.conceptReliability.map((c) => (
                  <div key={c.conceptId} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-300 truncate">{c.conceptName}</span>
                    <span className={c.driftState === 'NOMINAL' ? 'text-emerald-400 shrink-0' : 'text-blue-300 shrink-0'}>
                      Hit {c.hitRatePct}% · Brier {c.brierScore.toFixed(3)} · {c.driftState}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Validation Reports */}
      {reports.length > 0 && (
        <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
          <div className="text-xs font-mono font-semibold text-slate-300 tabular-nums">
            Recent Statistical Validation Reports ({reports.length}) · Pending Shadow Proposals ({proposals.filter((p) => p.status === 'PENDING_GUARDIAN_REVIEW').length})
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            {reports.slice(0, 6).map((r) => (
              <div
                key={r.reportId}
                onClick={() => setActiveReport(r)}
                className="py-2.5 flex items-center justify-between gap-4 cursor-pointer hover:bg-blue-500/5 px-2.5 rounded-lg transition-colors"
              >
                <span className="text-blue-300 font-semibold">{r.reportId}</span>
                <span className="text-slate-200">{r.instrumentSymbol} · {r.strategyId}</span>
                <span className="text-slate-400">t={r.tStatistic.toFixed(2)} · p={r.pValue.toFixed(4)}</span>
                <span className={r.passedStatisticalGate ? 'text-emerald-400' : 'text-blue-300'}>
                  Brier {r.brierScore.toFixed(4)} · {r.passedStatisticalGate ? 'PASSED' : 'REVIEW'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
