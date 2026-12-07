import React, { useEffect, useState } from 'react';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';
import {
  ALL_TRADING_ASSET_CLASSES,
  type AssetClassCapitalCapsUsd,
  ASSET_CLASS_LABELS,
  type PortfolioRiskAndCorrelationSummary,
  type ShadowPromotionProposal,
  type TradingAssetClass,
} from '../domain/tradingIntelligence';
import { AlertTriangle, CheckCircle2, ShieldCheck, SlidersHorizontal, XCircle } from 'lucide-react';

export const RiskGuardianPillarsPanel: React.FC = () => {
  const { sessionVersion } = useAuth();
  const [riskAllocation, setRiskAllocation] = useState<PortfolioRiskAndCorrelationSummary | null>(null);
  const [capsDraft, setCapsDraft] = useState<Record<TradingAssetClass, string>>({
    FOREX: '2500000',
    PRECIOUS_METALS: '1500000',
    EQUITY_INDEX: '3000000',
    CRYPTOCURRENCY: '2250000',
    ENERGY: '1250000',
    COMMODITY: '1000000',
    FIXED_INCOME: '2000000',
  });
  const [proposals, setProposals] = useState<ShadowPromotionProposal[]>([]);
  const [editingCaps, setEditingCaps] = useState<boolean>(false);
  const [savingCaps, setSavingCaps] = useState<boolean>(false);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadGuardianData = async () => {
    try {
      const res = await authorizedFetch('/api/intel/pillars/overview');
      const data = await safeParseJson<{
        success?: boolean;
        riskAllocation?: PortfolioRiskAndCorrelationSummary;
        assetClassCapsUsd?: AssetClassCapitalCapsUsd;
        proposals?: ShadowPromotionProposal[];
      }>(res);
      if (!res.ok || !data.success) return;
      if (data.riskAllocation) setRiskAllocation(data.riskAllocation);
      if (data.assetClassCapsUsd && !editingCaps) {
        const next: Record<string, string> = {};
        for (const cls of ALL_TRADING_ASSET_CLASSES) {
          next[cls] = String(data.assetClassCapsUsd[cls] ?? 1_500_000);
        }
        setCapsDraft(next as Record<TradingAssetClass, string>);
      }
      if (Array.isArray(data.proposals)) setProposals(data.proposals);
    } catch {
      // Preserve last verified state
    }
  };

  useEffect(() => {
    void loadGuardianData();
  }, [sessionVersion]);

  const handleSaveBudgets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCaps(true);
    setFeedback(null);
    try {
      const capsPayload: Record<string, number> = {};
      for (const cls of ALL_TRADING_ASSET_CLASSES) {
        const v = Number(capsDraft[cls]);
        if (!Number.isFinite(v) || v < 50_000) {
          setFeedback(`Cap for ${ASSET_CLASS_LABELS[cls]} must be at least $50,000.`);
          setSavingCaps(false);
          return;
        }
        capsPayload[cls] = v;
      }
      const res = await authorizedFetch('/api/intel/risk-budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caps: capsPayload }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        riskAllocation?: PortfolioRiskAndCorrelationSummary;
        error?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setFeedback(data.reason || data.error || `Failed to save asset-class caps (HTTP ${res.status}).`);
        return;
      }
      if (data.riskAllocation) setRiskAllocation(data.riskAllocation);
      setEditingCaps(false);
      setFeedback('Asset-class capital allocation budgets updated cleanly.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save asset-class budgets.');
    } finally {
      setSavingCaps(false);
    }
  };

  const handleReviewProposal = async (
    proposalId: string,
    decision: 'APPROVE_PAPER' | 'REJECT'
  ) => {
    setBusyProposalId(proposalId);
    setFeedback(null);
    try {
      const res = await authorizedFetch(`/api/intel/proposals/${encodeURIComponent(proposalId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          reviewNote:
            decision === 'APPROVE_PAPER'
              ? 'Manual Risk Guardian approval granted for Paper portfolio.'
              : 'Rejected by Risk Guardian review.',
        }),
      });
      const data = await safeParseJson<{
        success?: boolean;
        proposal?: ShadowPromotionProposal;
        error?: string;
        reason?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setFeedback(
          data.reason ||
            data.error ||
            `Guardian review blocked (HTTP ${res.status}). Only Risk Officer or Owner can promote shadow strategies to Paper.`
        );
        return;
      }
      setFeedback(`Proposal ${proposalId} marked ${data.proposal?.status}. Live execution remains disabled.`);
      await loadGuardianData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Review request failed.');
    } finally {
      setBusyProposalId(null);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="p-3 bg-slate-900/60 border border-slate-700 rounded-lg text-xs font-mono text-cyan-300 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-200 underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Pillar VI: Asset-Class Capital Allocation & Correlated Cluster Exposure */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-100">
                Pillar VI · Asset-Class Capital Allocation Budgets
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setEditingCaps((v) => !v)}
              className="px-2.5 py-1 text-xs font-mono rounded border border-slate-700 bg-slate-950 text-slate-200 hover:border-cyan-500 flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
              <span>{editingCaps ? 'Cancel' : 'Edit Caps'}</span>
            </button>
          </div>

          {editingCaps ? (
            <form onSubmit={handleSaveBudgets} className="space-y-3 text-xs font-mono">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ALL_TRADING_ASSET_CLASSES.map((cls) => (
                  <div key={cls}>
                    <label className="block text-slate-400 mb-1">{ASSET_CLASS_LABELS[cls]} Cap ($)</label>
                    <input
                      type="number"
                      min={50000}
                      step={50000}
                      value={capsDraft[cls]}
                      onChange={(e) =>
                        setCapsDraft((prev) => ({ ...prev, [cls]: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded text-slate-100 tabular-nums"
                    />
                  </div>
                ))}
              </div>
              <button
                type="submit"
                disabled={savingCaps}
                className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded disabled:opacity-50"
              >
                {savingCaps ? 'Saving...' : 'Apply Asset-Class Caps'}
              </button>
            </form>
          ) : (
            <div className="space-y-3 text-xs font-mono tabular-nums">
              {(riskAllocation?.assetClassAllocations ?? []).map((alloc) => (
                <div key={alloc.assetClass} className="space-y-1">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>
                      {alloc.label} · {alloc.positionsCount} pos
                    </span>
                    <span className={alloc.breached ? 'text-rose-400 font-semibold' : 'text-slate-200'}>
                      ${Math.round(alloc.grossExposureUsd).toLocaleString()} / ${alloc.capUsd.toLocaleString()} ({alloc.utilizationPct}%)
                    </span>
                  </div>
                  <div className="w-full bg-slate-800 h-1.5 rounded overflow-hidden">
                    <div
                      className={`h-full rounded transition-all ${
                        alloc.breached
                          ? 'bg-rose-500'
                          : alloc.utilizationPct > 75
                          ? 'bg-amber-400'
                          : 'bg-cyan-400'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(2, alloc.utilizationPct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Correlated Exposure Clusters */}
        <div className="lg:col-span-6 p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Pillar VI · Correlated Cluster Exposure Monitor
            </h3>
            <span
              className={`text-xs font-mono font-semibold ${
                riskAllocation?.anyClusterBreach ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {riskAllocation?.anyClusterBreach ? 'CLUSTER BREACH' : 'CLUSTERS NOMINAL'}
            </span>
          </div>

          <div className="divide-y divide-slate-800/60 text-xs font-mono tabular-nums">
            {(riskAllocation?.correlatedClusters ?? []).map((cl) => (
              <div key={cl.clusterId} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-200 font-semibold">{cl.clusterName}</span>
                  <span className={cl.breached ? 'text-rose-400 font-bold' : 'text-cyan-300 font-semibold'}>
                    {cl.equityPct}% / {cl.maxRecommendedPct}% equity
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>
                    Active legs: {cl.memberSymbols.length > 0 ? cl.memberSymbols.join(', ') : 'Flat'}
                  </span>
                  <span>${Math.round(cl.grossNotionalUsd).toLocaleString()}</span>
                </div>
                {cl.breached && (
                  <div className="text-rose-400 flex items-center gap-1 pt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Cluster concentration exceeds Risk Guardian limit.</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Pillar VII -> VI Shadow Promotion Approval Queue */}
      <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-lg space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Shadow Promotion Approval Queue (Manual Risk Guardian Gate)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Continuous Research proposals enter strictly in SHADOW mode and require Risk Officer or Owner authorization to promote to PAPER. Live execution remains locked.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {proposals.filter((p) => p.status === 'PENDING_GUARDIAN_REVIEW').length} pending review
          </span>
        </div>

        {proposals.length === 0 ? (
          <div className="p-6 text-center text-xs font-mono text-slate-400 bg-slate-950/50 rounded">
            No shadow discovery proposals queued yet. Submit a validated candidate from Strategy Laboratory.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60 text-xs font-mono">
            {proposals.map((prop) => (
              <div
                key={prop.proposalId}
                className="py-3 flex items-center justify-between flex-wrap gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-cyan-300 font-semibold">{prop.proposalId}</span>
                    <span className="text-slate-100 font-semibold">{prop.strategyName}</span>
                    <span className="text-slate-400">
                      · {prop.instrumentSymbol} · {ASSET_CLASS_LABELS[prop.assetClass]}
                    </span>
                  </div>
                  <div className="text-slate-400 font-sans">{prop.rationale}</div>
                  <div className="text-slate-500">
                    Proposed by {prop.proposedBy}
                    {prop.validationReportId ? ` · Report ${prop.validationReportId}` : ''}
                    {prop.reviewedBy ? ` · Reviewed by ${prop.reviewedBy}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {prop.status === 'PENDING_GUARDIAN_REVIEW' ? (
                    <>
                      <button
                        type="button"
                        disabled={busyProposalId === prop.proposalId}
                        onClick={() => void handleReviewProposal(prop.proposalId, 'APPROVE_PAPER')}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded flex items-center gap-1 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve to Paper</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyProposalId === prop.proposalId}
                        onClick={() => void handleReviewProposal(prop.proposalId, 'REJECT')}
                        className="px-3 py-1.5 bg-slate-950 border border-rose-800 hover:bg-rose-950/60 text-rose-300 font-semibold rounded flex items-center gap-1 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </>
                  ) : (
                    <span
                      className={`font-semibold ${
                        prop.status === 'APPROVED_PAPER' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {prop.status}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
