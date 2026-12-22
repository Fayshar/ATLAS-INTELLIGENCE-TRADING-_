import React from 'react';
import { AlertTriangle, Lock, RefreshCw, ShieldCheck, Unlock } from 'lucide-react';
import type { MarketAsset } from '../../types/atlas';
import type {
  BrokerAdapterId,
  BrokerAdapterSession,
  BrokerDispatchReceipt,
  BrokerRoutingTier,
  ReconciliationItem,
} from '../../domain/brokerIntegration';
import { formatUsd } from '../../lib/formatters';

export interface BrokerIntegrationWorkbenchPanelProps {
  selectedAsset: MarketAsset;
  targetAdapterId: BrokerAdapterId;
  brokerSearch: string;
  activeBrokerTab: 'ADAPTERS' | 'RECONCILIATION' | 'DISPATCHES';
  setActiveBrokerTab: React.Dispatch<
    React.SetStateAction<'ADAPTERS' | 'RECONCILIATION' | 'DISPATCHES'>
  >;
  brokerFeedback: { type: 'SUCCESS' | 'ERROR'; message: string } | null;
  setBrokerFeedback: React.Dispatch<
    React.SetStateAction<{ type: 'SUCCESS' | 'ERROR'; message: string } | null>
  >;
  isReconciling: boolean;
  setIsReconciling: React.Dispatch<React.SetStateAction<boolean>>;
  busyAdapterId: string | null;
  setBusyAdapterId: React.Dispatch<React.SetStateAction<string | null>>;
  brokerAdapters: BrokerAdapterSession[];
  brokerReconciliations: ReconciliationItem[];
  brokerDispatches: BrokerDispatchReceipt[];
  onConfigureBroker: (
    adapterId: BrokerAdapterId,
    patch: {
      routingTier?: BrokerRoutingTier;
      enabled?: boolean;
      maxOrderNotionalUsd?: number;
      mfaArmed?: boolean;
    }
  ) => Promise<{ success: boolean; reason?: string }>;
  onBrokerSessionAction: (
    adapterId: BrokerAdapterId,
    action:
      | 'HEARTBEAT_PING'
      | 'DRAIN_TOKENS'
      | 'REFILL_TOKENS'
      | 'RECONNECT'
      | 'DISCONNECT'
      | 'SIMULATE_TIMEOUT_GUARD',
    symbol?: string
  ) => Promise<void>;
  onRunReconciliation: () => Promise<void>;
}

export const BrokerIntegrationWorkbenchPanel: React.FC<BrokerIntegrationWorkbenchPanelProps> = ({
  selectedAsset,
  targetAdapterId,
  brokerSearch,
  activeBrokerTab,
  setActiveBrokerTab,
  brokerFeedback,
  setBrokerFeedback,
  isReconciling,
  setIsReconciling,
  busyAdapterId,
  setBusyAdapterId,
  brokerAdapters,
  brokerReconciliations,
  brokerDispatches,
  onConfigureBroker,
  onBrokerSessionAction,
  onRunReconciliation,
}) => {
  return (
      <div id="execution-broker-plane" className="p-4 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">
                Controlled Broker Integration & Routing Plane
              </h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Graduated venue routing tiers (Paper Sim, Shadow Mirror, Sandbox API, MFA-Gated Live), token-bucket backpressure, timeout halt guards, and position reconciliation.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="atlas-segmented-group rounded-lg text-xs font-mono">
              {([
                { id: 'ADAPTERS', label: `Venue Adapters (${brokerAdapters.length})` },
                {
                  id: 'RECONCILIATION',
                  label: `Reconciliation (${brokerReconciliations.filter((r) => r.status === 'OPEN').length} open)`,
                },
                { id: 'DISPATCHES', label: `Dispatch Log (${brokerDispatches.length})` },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveBrokerTab(tab.id)}
                  className={`px-3 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeBrokerTab === tab.id
                      ? 'bg-blue-500/18 text-blue-200 font-semibold border border-blue-500/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={isReconciling}
              onClick={async () => {
                setIsReconciling(true);
                setBrokerFeedback(null);
                try {
                  await onRunReconciliation();
                  setBrokerFeedback({
                    type: 'SUCCESS',
                    message: 'Reconciliation sweep complete: OMS lots synced with venue custody statements and uncertain symbol halts cleared.',
                  });
                } finally {
                  setIsReconciling(false);
                }
              }}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReconciling ? 'animate-spin' : ''}`} />
              <span>{isReconciling ? 'Reconciling...' : 'Run Full Reconciliation'}</span>
            </button>
          </div>
        </div>

        {/* Uncertain Order State / Reconciliation Alert Banner */}
        {brokerAdapters.some((a) => (a.uncertainSymbols ?? []).length > 0) && (
          <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/40 flex items-center justify-between flex-wrap gap-3 text-xs font-mono">
            <div className="flex items-center gap-2 text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                ORDER_STATE_UNCERTAIN HALT ACTIVE:{' '}
                {brokerAdapters
                  .filter((a) => (a.uncertainSymbols ?? []).length > 0)
                  .map((a) => `${a.adapterId} [${(a.uncertainSymbols ?? []).join(', ')}]`)
                  .join(' · ')}{' '}
                — New routing locked pending drop-copy reconciliation.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveBrokerTab('RECONCILIATION')}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 border border-rose-400/40 whitespace-nowrap shrink-0 transition-colors"
            >
              Inspect Queue
            </button>
          </div>
        )}

        {brokerFeedback && (
          <div
            className={`p-3 rounded-lg border text-xs font-mono ${
              brokerFeedback.type === 'SUCCESS'
                ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-950/40 border-rose-500/35 text-rose-300'
            }`}
          >
            {brokerFeedback.message}
          </div>
        )}

        {/* Tab 1: Venue Adapters & Safety Gates (Compact Interactive Table) */}
        {activeBrokerTab === 'ADAPTERS' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Venue Adapter</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status &amp; Gate</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Routing Tier</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Venue Cap</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Token Bucket</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Lat / ACK / Rej / TO</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Session Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {brokerAdapters
                  .filter((adapter) => {
                    const q = brokerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      adapter.venueName.toLowerCase().includes(q) ||
                      adapter.adapterId.toLowerCase().includes(q) ||
                      adapter.protocol.toLowerCase().includes(q)
                    );
                  })
                  .map((adapter) => {
                    const tokenPct =
                      adapter.rateLimitCapacity > 0
                        ? Math.round((adapter.rateLimitTokens / adapter.rateLimitCapacity) * 100)
                        : 0;
                    const isSelectedVenue = adapter.adapterId === targetAdapterId;
                    const statusColor =
                      adapter.sessionStatus === 'CONNECTED'
                        ? 'text-emerald-400'
                        : adapter.sessionStatus === 'THROTTLED'
                        ? 'text-blue-400'
                        : adapter.sessionStatus === 'RECONCILING'
                        ? 'text-rose-400'
                        : 'text-slate-400';
                    const isBusy = busyAdapterId === adapter.adapterId;

                    return (
                      <tr
                        key={adapter.adapterId}
                        className={isSelectedVenue ? 'bg-blue-500/10' : 'hover:bg-blue-500/5 transition-colors'}
                      >
                        <td className="py-2.5 px-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-100">{adapter.venueName}</span>
                            {isSelectedVenue && (
                              <span className="text-[10px] text-blue-400">(Active)</span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {adapter.adapterId} · {adapter.protocol}
                          </div>
                          {(adapter.uncertainSymbols ?? []).length > 0 && (
                            <div className="text-[10px] text-rose-300 mt-0.5">
                              Halted: {(adapter.uncertainSymbols ?? []).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div className={`font-bold ${statusColor}`}>{adapter.sessionStatus}</div>
                          {adapter.routingTier === 'GUARDED_LIVE_GATED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyAdapterId(adapter.adapterId);
                                setBrokerFeedback(null);
                                try {
                                  const res = await onConfigureBroker(adapter.adapterId, {
                                    mfaArmed: !adapter.mfaArmed,
                                  });
                                  if (!res.success && res.reason) {
                                    setBrokerFeedback({ type: 'ERROR', message: res.reason });
                                  }
                                } finally {
                                  setBusyAdapterId(null);
                                }
                              }}
                              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold transition-colors ${
                                adapter.mfaArmed
                                  ? 'bg-emerald-500/18 border-emerald-400/40 text-emerald-300'
                                  : 'bg-blue-500/18 border-blue-400/40 text-blue-200'
                              }`}
                            >
                              {adapter.mfaArmed ? (
                                <Unlock className="w-2.5 h-2.5" />
                              ) : (
                                <Lock className="w-2.5 h-2.5" />
                              )}
                              <span>{adapter.mfaArmed ? 'Disarm MFA' : 'Arm MFA'}</span>
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <select
                            aria-label={`Routing tier for ${adapter.venueName}`}
                            value={adapter.routingTier}
                            disabled={isBusy}
                            onChange={async (e) => {
                              setBusyAdapterId(adapter.adapterId);
                              setBrokerFeedback(null);
                              try {
                                const res = await onConfigureBroker(adapter.adapterId, {
                                  routingTier: e.target.value as BrokerRoutingTier,
                                });
                                if (!res.success && res.reason) {
                                  setBrokerFeedback({ type: 'ERROR', message: res.reason });
                                }
                              } finally {
                                setBusyAdapterId(null);
                              }
                            }}
                            className="px-2 py-1 atlas-input rounded text-[11px] text-slate-200"
                          >
                            <option value="PAPER_SIM">PAPER_SIM</option>
                            <option value="SHADOW_MIRROR">SHADOW_MIRROR</option>
                            <option value="SANDBOX_API">SANDBOX_API</option>
                            <option value="GUARDED_LIVE_GATED">GUARDED_LIVE_GATED</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3.5">
                          <select
                            aria-label={`Venue cap for ${adapter.venueName}`}
                            value={adapter.maxOrderNotionalUsd}
                            disabled={isBusy}
                            onChange={async (e) => {
                              setBusyAdapterId(adapter.adapterId);
                              try {
                                await onConfigureBroker(adapter.adapterId, {
                                  maxOrderNotionalUsd: Number(e.target.value),
                                });
                              } finally {
                                setBusyAdapterId(null);
                              }
                            }}
                            className="px-2 py-1 atlas-input rounded text-[11px] text-slate-200 tabular-nums"
                          >
                            {[250_000, 500_000, 1_500_000, 2_000_000, 2_500_000, 5_000_000].map(
                              (cap) => (
                                <option key={cap} value={cap}>
                                  ${(cap / 1_000_000).toFixed(2)}M
                                </option>
                              )
                            )}
                          </select>
                        </td>
                        <td className="py-2.5 px-3.5 min-w-[125px]">
                          <div className={tokenPct === 0 ? 'text-[var(--status-red)] font-bold text-[10px]' : 'text-[var(--text-secondary)] text-[10px]'}>
                            {adapter.rateLimitTokens}/{adapter.rateLimitCapacity} ({tokenPct}%)
                          </div>
                          <svg viewBox="0 0 100 6" className="w-full h-1.5 mt-1 overflow-visible" aria-hidden="true">
                            <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                            <rect
                              x="0"
                              y="0"
                              width={Math.min(100, Math.max(tokenPct > 0 ? 2 : 0, tokenPct))}
                              height="6"
                              rx="3"
                              fill={
                                tokenPct === 0
                                  ? 'var(--status-red)'
                                  : tokenPct < 30
                                  ? 'var(--status-amber)'
                                  : 'var(--status-green)'
                              }
                            />
                          </svg>
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap text-[11px]">
                          <span className="text-slate-200">{adapter.latencyMs}ms</span>
                          <span className="text-slate-500"> · </span>
                          <span className="text-emerald-400">{adapter.acksCount}</span>
                          <span className="text-slate-500">/</span>
                          <span className="text-blue-300">{adapter.rejectsCount}</span>
                          <span className="text-slate-500">/</span>
                          <span className={adapter.timeoutsCount > 0 ? 'text-rose-400 font-bold' : 'text-slate-300'}>
                            {adapter.timeoutsCount}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onBrokerSessionAction(adapter.adapterId, 'HEARTBEAT_PING')
                              }
                              className="px-2 py-1 rounded atlas-glass-subnode text-[10px] text-slate-300 hover:text-blue-200 whitespace-nowrap"
                            >
                              Ping
                            </button>
                            {adapter.rateLimitTokens > 0 ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void onBrokerSessionAction(adapter.adapterId, 'DRAIN_TOKENS')
                                }
                                className="px-2 py-1 rounded atlas-glass-subnode text-[10px] text-blue-300 whitespace-nowrap"
                              >
                                Drain
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void onBrokerSessionAction(adapter.adapterId, 'REFILL_TOKENS')
                                }
                                className="px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] text-emerald-300 whitespace-nowrap"
                              >
                                Refill
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onBrokerSessionAction(
                                  adapter.adapterId,
                                  'SIMULATE_TIMEOUT_GUARD',
                                  isSelectedVenue ? selectedAsset.symbol : undefined
                                )
                              }
                              className="px-2 py-1 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] text-rose-300 whitespace-nowrap"
                            >
                              Timeout
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void onBrokerSessionAction(
                                  adapter.adapterId,
                                  adapter.enabled ? 'DISCONNECT' : 'RECONNECT'
                                )
                              }
                              className="px-2 py-1 rounded atlas-glass-subnode text-[10px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
                            >
                              {adapter.enabled ? 'Disconnect' : 'Reconnect'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Reconciliation & Timeout Guard Queue */}
        {activeBrokerTab === 'RECONCILIATION' && (
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Adapter</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Issue Type</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">OMS Qty</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Custody Qty</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Delta</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {brokerReconciliations.map((item) => (
                  <tr key={item.id} className="hover:bg-blue-500/5 transition-colors">
                    <td className="py-2.5 px-3.5 font-bold text-slate-200">{item.adapterId}</td>
                    <td className="py-2.5 px-3.5 text-blue-300 font-semibold">{item.symbol}</td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={
                          item.issueType === 'MATCHED'
                            ? 'text-emerald-400'
                            : 'text-rose-400 font-bold'
                        }
                      >
                        {item.issueType}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">
                      {item.omsQty.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3.5 text-right text-slate-300">
                      {item.brokerQty.toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 px-3.5 text-right font-semibold ${
                        item.deltaQty === 0 ? 'text-slate-500' : 'text-rose-400'
                      }`}
                    >
                      {item.deltaQty === 0 ? '0' : item.deltaQty.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={
                          item.status === 'RECONCILED'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-blue-300 font-bold'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{item.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Adapter Dispatch & Shadow Comparison Log */}
        {activeBrokerTab === 'DISPATCHES' && (
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            {brokerDispatches.length === 0 ? (
              <div className="py-10 text-center text-xs font-mono text-slate-400 border-t border-slate-300/70 dark:border-slate-700/60">
                No broker dispatches recorded yet in this session. Submit an order above or test a session timeout guard to inspect adapter telemetry.
              </div>
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Time</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">OMS / Broker ID</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Adapter & Tier</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Instrument</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Notional</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">ACK Latency</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Shadow Δ (bps)</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {brokerDispatches.map((d) => (
                    <tr key={d.receiptId} className="hover:bg-blue-500/5 transition-colors">
                      <td className="py-2.5 px-3.5 text-slate-400 text-[11px]">{d.timestamp}</td>
                      <td className="py-2.5 px-3.5 text-slate-300 text-[11px]">
                        {d.orderId} · {d.brokerOrderId}
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-200">
                        {d.adapterId} · <span className="text-blue-300">{d.routingTier}</span>
                      </td>
                      <td className="py-2.5 px-3.5">
                        <span
                          className={`font-bold mr-1.5 ${
                            d.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {d.side}
                        </span>
                        <span className="text-slate-200">{d.symbol}</span>
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-slate-200">
                        ${d.notionalUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-slate-300">{d.ackLatencyMs}ms</td>
                      <td className="py-2.5 px-3.5 text-right text-slate-300">
                        {d.shadowSlippageDeltaBps === null
                          ? '—'
                          : `${d.shadowSlippageDeltaBps >= 0 ? '+' : ''}${d.shadowSlippageDeltaBps} bps`}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <span
                          className={
                            d.status === 'TIMEOUT_UNCERTAIN' || d.status === 'REJECTED'
                              ? 'text-rose-400 font-bold'
                              : d.status === 'SHADOW_COMPARED'
                              ? 'text-blue-300 font-semibold'
                              : 'text-emerald-400 font-semibold'
                          }
                        >
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
  );
};
