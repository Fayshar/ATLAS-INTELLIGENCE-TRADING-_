import React from 'react';
import { Zap } from 'lucide-react';
import type { MarketAsset, Order } from '../../types/atlas';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../../domain/paperTradingEngine';
import type { L1CopilotProposal } from '../../domain/cloudAutonomyEngine';
import type { AutonomyLevel } from '../../domain/masGovernance';
import { authorizedFetch, safeParseJson } from '../../lib/apiClient';
import { persistL1CopilotProposal } from '../../lib/atlasPersistence';
import type { CopilotOverrideDraft, ExecutionDeskProps } from './executionTypes';

interface L1CopilotDeskPanelProps {
  autonomyLevel: AutonomyLevel;
  selectedAsset: MarketAsset;
  assets: MarketAsset[];
  onSelectAsset: (asset: MarketAsset) => void;
  onOpenCloudAutonomy?: () => void;
  onOrderSubmitted: ExecutionDeskProps['onOrderSubmitted'];
  firebaseUserUid?: string | null;
  pendingCopilotProposals: L1CopilotProposal[];
  setPendingCopilotProposals: React.Dispatch<React.SetStateAction<L1CopilotProposal[]>>;
  copilotBusyId: string | null;
  setCopilotBusyId: React.Dispatch<React.SetStateAction<string | null>>;
  copilotNotice: string | null;
  setCopilotNotice: React.Dispatch<React.SetStateAction<string | null>>;
  expandedCopilotId: string | null;
  setExpandedCopilotId: React.Dispatch<React.SetStateAction<string | null>>;
  copilotOverrideDrafts: Record<string, CopilotOverrideDraft>;
  setCopilotOverrideDrafts: React.Dispatch<
    React.SetStateAction<Record<string, CopilotOverrideDraft>>
  >;
  setSide: React.Dispatch<React.SetStateAction<'BUY' | 'SELL'>>;
  setOrderType: React.Dispatch<React.SetStateAction<'MARKET' | 'LIMIT' | 'TWAP' | 'ICEBERG'>>;
  setQuantity: React.Dispatch<React.SetStateAction<string>>;
  setPrice: React.Dispatch<React.SetStateAction<string>>;
  setExecutionMode: React.Dispatch<React.SetStateAction<'MANUAL' | 'ASSISTED' | 'AUTO'>>;
}

export const L1CopilotDeskPanel: React.FC<L1CopilotDeskPanelProps> = ({
  autonomyLevel,
  selectedAsset,
  assets,
  onSelectAsset,
  onOpenCloudAutonomy,
  onOrderSubmitted,
  firebaseUserUid,
  pendingCopilotProposals,
  setPendingCopilotProposals,
  copilotBusyId,
  setCopilotBusyId,
  copilotNotice,
  setCopilotNotice,
  expandedCopilotId,
  setExpandedCopilotId,
  copilotOverrideDrafts,
  setCopilotOverrideDrafts,
  setSide,
  setOrderType,
  setQuantity,
  setPrice,
  setExecutionMode,
}) => {
  if (autonomyLevel === 'L0_SHADOW_PAPER' && pendingCopilotProposals.length === 0) {
    return null;
  }

  return (
    <div className="p-4 atlas-glass-panel border-blue-500/25 rounded-xl space-y-3 font-mono text-xs">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Zap className="w-4 h-4 text-blue-400 shrink-0" />
          <span className="font-bold text-slate-100 font-sans text-sm">
            L1 Assisted Co-Pilot Sign-Off Queue
          </span>
          <span className="text-[11px] text-blue-300 tabular-nums">
            · {pendingCopilotProposals.length} Pending · ATR &ge; 1.2x · Friction c/R &le; 10%
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={copilotBusyId !== null}
            onClick={async () => {
              setCopilotBusyId('SCAN');
              setCopilotNotice(null);
              try {
                const res = await authorizedFetch('/api/cloud/autonomy/copilot-proposals/scan', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ targetSymbol: selectedAsset.symbol }),
                });
                const data = await safeParseJson<{
                  reason?: string;
                  stagedProposals?: L1CopilotProposal[];
                  summary?: { proposals?: L1CopilotProposal[] };
                }>(res);
                if (data?.summary?.proposals) {
                  setPendingCopilotProposals(
                    data.summary.proposals.filter(
                      (p) => p.status === 'PENDING_OPERATOR_SIGNOFF'
                    )
                  );
                }
                if (firebaseUserUid && data?.stagedProposals?.length) {
                  void Promise.allSettled(
                    data.stagedProposals
                      .slice(0, 6)
                      .map((p) => persistL1CopilotProposal(firebaseUserUid, p))
                  );
                }
                setCopilotNotice(data?.reason ?? 'Scanned L1 setup for selected symbol.');
              } finally {
                setCopilotBusyId(null);
              }
            }}
            className="px-3 py-1.5 rounded-lg atlas-btn-primary text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {copilotBusyId === 'SCAN' ? 'Scanning...' : `Scan ${selectedAsset.symbol}`}
          </button>
          {onOpenCloudAutonomy && (
            <button
              type="button"
              onClick={onOpenCloudAutonomy}
              className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-slate-300 hover:text-blue-200 text-[11px] whitespace-nowrap shrink-0 transition-colors"
            >
              Open Co-Pilot Console
            </button>
          )}
        </div>
      </div>

      {copilotNotice && (
        <div className="text-[11px] text-blue-300">{copilotNotice}</div>
      )}

      {pendingCopilotProposals.length === 0 ? (
        <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] text-slate-400">
          No pending L1 Co-Pilot proposals awaiting sign-off. Click Scan {selectedAsset.symbol} or wait for autonomous signal staging.
        </div>
      ) : (
        <div className="border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] divide-y divide-slate-200 dark:divide-slate-700/50 rounded-lg">
          {pendingCopilotProposals.slice(0, 4).map((prop) => {
            const isExpanded = expandedCopilotId === prop.proposalId;
            const draft: CopilotOverrideDraft = copilotOverrideDrafts[prop.proposalId] ?? {
              entryType: prop.entryType,
              quantity: String(prop.quantity),
              limitPrice: String(prop.proposedEntryPrice),
              stopPrice: String(prop.stopPrice),
              takeProfitPrice: String(prop.takeProfitPrice),
              note: '',
            };
            const updateDraft = (patch: Partial<CopilotOverrideDraft>) => {
              setCopilotOverrideDrafts((prev) => ({
                ...prev,
                [prop.proposalId]: { ...draft, ...patch },
              }));
            };

            const decideProposal = async (action: 'APPROVE' | 'REJECT') => {
              setCopilotBusyId(prop.proposalId);
              setCopilotNotice(null);
              try {
                const payload: Record<string, unknown> = { action };
                if (draft.note.trim()) {
                  payload.note = draft.note.trim();
                }
                if (action === 'APPROVE') {
                  payload.entryType = draft.entryType;
                  const parsedQty = Number(draft.quantity);
                  const parsedLimit = Number(draft.limitPrice);
                  const parsedStop = Number(draft.stopPrice);
                  const parsedTp = Number(draft.takeProfitPrice);
                  if (Number.isFinite(parsedQty) && parsedQty > 0 && parsedQty !== prop.quantity) {
                    payload.quantity = parsedQty;
                  }
                  if (
                    draft.entryType === 'LIMIT' &&
                    Number.isFinite(parsedLimit) &&
                    parsedLimit > 0 &&
                    parsedLimit !== prop.proposedEntryPrice
                  ) {
                    payload.limitPrice = parsedLimit;
                  }
                  if (
                    Number.isFinite(parsedStop) &&
                    parsedStop > 0 &&
                    parsedStop !== prop.stopPrice
                  ) {
                    payload.stopPrice = parsedStop;
                  }
                  if (
                    Number.isFinite(parsedTp) &&
                    parsedTp > 0 &&
                    parsedTp !== prop.takeProfitPrice
                  ) {
                    payload.takeProfitPrice = parsedTp;
                  }
                }

                const res = await authorizedFetch(
                  `/api/cloud/autonomy/copilot-proposals/${encodeURIComponent(prop.proposalId)}/decide`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                  }
                );
                const data = await safeParseJson<{
                  success?: boolean;
                  message?: string;
                  reason?: string;
                  orderId?: string;
                  executionStatus?: string;
                  proposal?: L1CopilotProposal;
                  summary?: { proposals?: L1CopilotProposal[] };
                }>(res);
                if (data?.summary?.proposals) {
                  setPendingCopilotProposals(
                    data.summary.proposals.filter(
                      (p) => p.status === 'PENDING_OPERATOR_SIGNOFF'
                    )
                  );
                }
                if (firebaseUserUid && data?.proposal) {
                  void persistL1CopilotProposal(firebaseUserUid, data.proposal).catch(() => {});
                }
                if (action === 'APPROVE' && res.ok && data?.success && data.proposal) {
                  setExpandedCopilotId(null);
                  const portfolioRes = await authorizedFetch('/api/paper/portfolio');
                  const portfolioData = portfolioRes.ok
                    ? await safeParseJson<{
                        positions?: PaperPosition[];
                        workingOrders?: Order[];
                        fills?: PaperFillRecord[];
                        snapshot?: PortfolioRiskSnapshot;
                        limits?: PaperRiskLimits;
                      }>(portfolioRes)
                    : null;
                  const decProp = data.proposal;
                  const execStatus =
                    data.executionStatus === 'FILLED' ||
                    data.executionStatus === 'PARTIALLY_FILLED'
                      ? data.executionStatus
                      : 'NEW';
                  const matchingWorking = portfolioData?.workingOrders?.find(
                    (w) => w.id === (data.orderId ?? decProp.orderId ?? decProp.proposalId)
                  );
                  const execOrder: Order = matchingWorking ?? {
                    id: data.orderId ?? decProp.orderId ?? decProp.proposalId,
                    symbol: decProp.symbol,
                    side: decProp.side,
                    type: decProp.entryType,
                    quantity: decProp.quantity,
                    filledQuantity: execStatus === 'FILLED' ? decProp.quantity : 0,
                    remainingQuantity: execStatus === 'FILLED' ? 0 : decProp.quantity,
                    price: decProp.proposedEntryPrice,
                    executedPrice: execStatus === 'FILLED' ? decProp.proposedEntryPrice : undefined,
                    notional: decProp.notionalUsd,
                    status: execStatus,
                    executionMode: 'ASSISTED',
                    venue: 'PAPER_SIM',
                    timestamp: new Date().toLocaleTimeString(),
                    feeBps: decProp.entryType === 'MARKET' ? 4 : 2,
                  };
                  const portfolioPayload =
                    portfolioData?.positions &&
                    portfolioData.workingOrders &&
                    portfolioData.fills &&
                    portfolioData.snapshot &&
                    portfolioData.limits
                      ? {
                          positions: portfolioData.positions,
                          workingOrders: portfolioData.workingOrders,
                          fills: portfolioData.fills,
                          snapshot: portfolioData.snapshot,
                          limits: portfolioData.limits,
                        }
                      : undefined;
                  onOrderSubmitted(execOrder, decProp.proposalId, portfolioPayload, 0);
                }
                setCopilotNotice(
                  data?.message ??
                    data?.reason ??
                    (action === 'APPROVE' ? 'Proposal signed off.' : 'Proposal rejected.')
                );
              } finally {
                setCopilotBusyId(null);
              }
            };

            return (
              <div key={prop.proposalId} className="p-3 space-y-2.5">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0 tabular-nums">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-blue-300 font-bold">
                        Rank {prop.compositeRankScore.toFixed(1)}
                      </span>
                      <span
                        className={`font-bold ${
                          prop.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {prop.side} {prop.quantity} {prop.symbol}
                      </span>
                      <span className="text-slate-400">{prop.strategyId}</span>
                      <span className="text-slate-500">({prop.proposalId})</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Entry {prop.proposedEntryPrice} ({prop.entryType}) · Stop {prop.stopPrice} ({prop.stopDistanceAtrMultiple}x ATR) · TP {prop.takeProfitPrice} · c/R {(prop.frictionCostRatio * 100).toFixed(1)}% · R={prop.expectedGainR.toFixed(2)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCopilotId(isExpanded ? null : prop.proposalId)
                      }
                      className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 text-[11px] whitespace-nowrap transition-colors"
                    >
                      {isExpanded ? 'Hide Overrides' : 'Edit & Review'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const matchAsset = assets.find((a) => a.symbol === prop.symbol);
                        if (matchAsset) onSelectAsset(matchAsset);
                        setSide(prop.side);
                        setOrderType(prop.entryType);
                        setQuantity(String(prop.quantity));
                        setPrice(String(prop.proposedEntryPrice));
                        setExecutionMode('ASSISTED');
                        setCopilotNotice(
                          `Loaded ${prop.proposalId} (${prop.side} ${prop.quantity} ${prop.symbol}) into Paper Order Entry Ticket.`
                        );
                      }}
                      className="px-2.5 py-1 rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 text-[11px] whitespace-nowrap transition-colors"
                    >
                      Load Ticket
                    </button>
                    <button
                      type="button"
                      disabled={copilotBusyId !== null}
                      onClick={() => void decideProposal('APPROVE')}
                      className="px-2.5 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                    >
                      Approve &amp; Execute
                    </button>
                    <button
                      type="button"
                      disabled={copilotBusyId !== null}
                      onClick={() => void decideProposal('REJECT')}
                      className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50 transition-colors"
                    >
                      Reject
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pt-2.5 border-t border-slate-300/70 dark:border-slate-700/60 grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-2 text-[11px]">
                    <div>
                      <label className="text-slate-400 block mb-1">Order Type</label>
                      <select
                        value={draft.entryType}
                        onChange={(e) =>
                          updateDraft({
                            entryType: e.target.value === 'MARKET' ? 'MARKET' : 'LIMIT',
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100"
                      >
                        <option value="LIMIT">LIMIT</option>
                        <option value="MARKET">MARKET</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Quantity</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={draft.quantity}
                        onChange={(e) => updateDraft({ quantity: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">
                        {draft.entryType === 'LIMIT' ? 'Limit Price' : 'Market Mark'}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        disabled={draft.entryType !== 'LIMIT'}
                        value={draft.limitPrice}
                        onChange={(e) => updateDraft({ limitPrice: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Stop (&ge; 1.2x ATR)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={draft.stopPrice}
                        onChange={(e) => updateDraft({ stopPrice: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Take Profit</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={draft.takeProfitPrice}
                        onChange={(e) => updateDraft({ takeProfitPrice: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Sign-Off Note</label>
                      <input
                        type="text"
                        maxLength={240}
                        value={draft.note}
                        onChange={(e) => updateDraft({ note: e.target.value })}
                        placeholder="Operator rationale"
                        className="w-full px-2.5 py-1.5 rounded-lg atlas-input text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
