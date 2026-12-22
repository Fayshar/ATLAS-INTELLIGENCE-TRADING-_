import React from 'react';
import { Radio, RefreshCw, Search, ShieldCheck, Zap } from 'lucide-react';
import { formatUsd } from '../../lib/formatters';
import type {
  ApprovedBrokerId,
  ApprovedBrokerItem,
  BrokerAccountSnapshotView,
  UgandaProviderItem,
} from './executionTypes';

export interface PersonalBrokerConnectivityPanelProps {
  brokerSearch: string;
  setBrokerSearch: React.Dispatch<React.SetStateAction<string>>;
  ugandaProviders: UgandaProviderItem[];
  approvedBrokers: ApprovedBrokerItem[];
  enabledApprovedBrokers: ApprovedBrokerItem[];
  validatingConnections: boolean;
  togglingProviderId: string | null;
  syncingAccountId: string | null;
  cancelingExtOrderId: string | null;
  brokerAccountSnapshot: BrokerAccountSnapshotView | null;
  setBrokerAccountSnapshot: React.Dispatch<React.SetStateAction<BrokerAccountSnapshotView | null>>;
  probingProviderId: string | null;
  ugandaProbeFeedback: string | null;
  onSyncBrokerAccount: (providerId: ApprovedBrokerId) => void;
  onCancelExternalOrder: (providerId: ApprovedBrokerId, externalOrderId: string, symbol: string) => void;
  onAutoConnectAllBrokers: () => void;
  onValidateConnections: (providerId?: string) => void;
  onToggleApprovedProvider: (providerId: ApprovedBrokerId, nextEnabled: boolean) => void;
  onProbeUgandaProvider: (providerId: string) => void;
  onLoadBrokerConnectivityState: () => void;
  onNavigateToBrokers?: () => void;
}

export const PersonalBrokerConnectivityPanel: React.FC<PersonalBrokerConnectivityPanelProps> = ({
  brokerSearch,
  setBrokerSearch,
  ugandaProviders,
  approvedBrokers,
  enabledApprovedBrokers,
  validatingConnections,
  togglingProviderId,
  syncingAccountId,
  cancelingExtOrderId,
  brokerAccountSnapshot,
  setBrokerAccountSnapshot,
  probingProviderId,
  ugandaProbeFeedback,
  onSyncBrokerAccount: handleSyncBrokerAccount,
  onCancelExternalOrder: handleCancelExternalOrder,
  onAutoConnectAllBrokers: handleAutoConnectAllBrokers,
  onValidateConnections: handleValidateConnections,
  onToggleApprovedProvider: handleToggleApprovedProvider,
  onProbeUgandaProvider: handleProbeUgandaProvider,
  onLoadBrokerConnectivityState: loadBrokerConnectivityState,
  onNavigateToBrokers,
}) => {
  return (
      <div className="p-4 atlas-glass-panel rounded-xl space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-blue-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-100">
                Personal &amp; Limited-Capital Broker Connectivity (Uganda Eligible)
              </h3>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              CMA-compatible MT4/MT5 bridges (Exness, HFM, XM, CMTrading), international FX/CFD brokers (Deriv, OANDA), global crypto exchanges (Binance, Bybit, OKX), and US/Global equities (Alpaca, IBKR) for Uganda. All API keys live strictly in server Secrets.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={brokerSearch}
                onChange={(e) => setBrokerSearch(e.target.value)}
                placeholder="Filter brokers, rails..."
                aria-label="Filter brokers"
                className="atlas-input pl-8 pr-2.5 py-1.5 text-xs font-mono rounded-lg text-slate-100 placeholder:text-slate-500 w-44"
              />
            </div>
            <button
              type="button"
              disabled={validatingConnections}
              onClick={() => void handleAutoConnectAllBrokers()}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg atlas-btn-primary flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{validatingConnections ? 'Connecting...' : 'Auto-Connect All'}</span>
            </button>
            <button
              type="button"
              disabled={validatingConnections}
              onClick={() => void handleValidateConnections()}
              className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {validatingConnections ? 'Validating Providers...' : 'Validate Enabled Providers'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void loadBrokerConnectivityState()}
              className="px-3 py-1.5 text-xs font-mono font-medium rounded-lg atlas-glass-subnode text-slate-200 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh Providers</span>
            </button>
          </div>
        </div>

        {/* Approved Server-Env Broker Adapters (Interactive Table) */}
        {approvedBrokers.length > 0 && (
          <div className="pt-2 border-t border-slate-300/70 dark:border-slate-700/60 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="text-xs font-mono">
                <span className="font-bold text-slate-200">
                  Approved Adapter Pre-Route Validation ({approvedBrokers.length} Uganda-Eligible Venues)
                </span>
                <span className="text-slate-400 ml-2">
                  Configured providers auto-enable &amp; auto-verify for smart routing.
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                <span>
                  Enabled: {enabledApprovedBrokers.length} · Verified:{' '}
                  {enabledApprovedBrokers.filter((p) => p.verifiedForRouting).length}
                </span>
                {onNavigateToBrokers && (
                  <button
                    type="button"
                    onClick={onNavigateToBrokers}
                    className="text-blue-400 hover:text-blue-300 underline whitespace-nowrap"
                  >
                    Open Broker Dashboard
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Provider</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Host &amp; Mode</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Server Env</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                  {approvedBrokers
                    .filter((cfg) => {
                      const q = brokerSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        cfg.providerId.toLowerCase().includes(q) ||
                        cfg.endpointHost.toLowerCase().includes(q) ||
                        cfg.connectionStatus.toLowerCase().includes(q)
                      );
                    })
                    .map((cfg) => {
                      const isToggling = togglingProviderId === cfg.providerId;
                      const statusColor = cfg.verifiedForRouting
                        ? 'text-emerald-400'
                        : cfg.connectionStatus === 'ERROR'
                        ? 'text-rose-400'
                        : cfg.enabled
                        ? 'text-blue-300'
                        : 'text-slate-500';
                      return (
                        <tr key={cfg.providerId} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 px-3.5 font-bold text-slate-100">{cfg.providerId}</td>
                          <td className="py-2.5 px-3.5 text-slate-400">
                            {cfg.endpointHost} · {cfg.environmentMode}
                          </td>
                          <td className={`py-2.5 px-3.5 font-bold ${statusColor}`}>
                            {cfg.connectionStatus}
                          </td>
                          <td className="py-2.5 px-3.5 max-w-[220px] truncate">
                            <span className={cfg.configured ? 'text-emerald-400' : 'text-blue-300'}>
                              {cfg.configured
                                ? `Configured (${cfg.maskedCredentialHint ?? '****'})`
                                : `Missing ${(cfg.missingEnvVars ?? []).join(', ') || 'Server Env'}`}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={() =>
                                  void handleToggleApprovedProvider(cfg.providerId, !cfg.enabled)
                                }
                                className={`px-2 py-1 rounded-md text-[10px] border whitespace-nowrap transition-colors ${
                                  cfg.enabled
                                    ? 'bg-emerald-500/18 border-emerald-400/40 text-emerald-300'
                                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {isToggling
                                  ? 'Updating...'
                                  : cfg.enabled
                                  ? 'Enabled (Gate Active)'
                                  : 'Disabled'}
                              </button>
                              {cfg.configured && (
                                <button
                                  type="button"
                                  disabled={syncingAccountId === cfg.providerId}
                                  onClick={() => void handleSyncBrokerAccount(cfg.providerId)}
                                  className="px-2 py-1 rounded-md atlas-glass-subnode text-emerald-300 hover:text-emerald-200 text-[10px] whitespace-nowrap disabled:opacity-50"
                                >
                                  {syncingAccountId === cfg.providerId ? 'Syncing...' : 'Account'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={validatingConnections}
                                onClick={() => void handleValidateConnections(cfg.providerId)}
                                className="px-2 py-1 rounded-md atlas-glass-subnode text-blue-300 hover:text-blue-200 text-[10px] whitespace-nowrap"
                              >
                                Verify
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {brokerAccountSnapshot && (
              <div className="mt-3 p-3.5 rounded-xl border border-slate-300/70 dark:border-slate-700/60 font-mono text-xs space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                  <div>
                    <span className="font-bold text-slate-100">
                      {brokerAccountSnapshot.providerId} Live Account Snapshot
                    </span>
                    <span className="ml-2 text-[11px] text-blue-300">
                      {brokerAccountSnapshot.environmentMode} · {brokerAccountSnapshot.status}
                      {brokerAccountSnapshot.accountHint
                        ? ` (${brokerAccountSnapshot.accountHint})`
                        : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] tabular-nums">
                    <span className="text-slate-400">
                      Equity:{' '}
                      <strong className="text-emerald-300">
                        {brokerAccountSnapshot.equity.toLocaleString()} {brokerAccountSnapshot.currency}
                      </strong>
                    </span>
                    <span className="text-slate-400">
                      Buying Power:{' '}
                      <strong className="text-blue-300">
                        {brokerAccountSnapshot.buyingPower.toLocaleString()}{' '}
                        {brokerAccountSnapshot.currency}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setBrokerAccountSnapshot(null)}
                      className="text-slate-400 hover:text-slate-200 underline"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {brokerAccountSnapshot.openOrders.length > 0 ? (
                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-400 font-semibold">
                      Open Broker Orders ({brokerAccountSnapshot.openOrders.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px] tabular-nums">
                        <thead>
                          <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                            <th className="py-2.5 px-3.5 whitespace-nowrap">External ID</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                            <th className="py-2.5 px-3.5 whitespace-nowrap">Side · Type</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Qty</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Status</th>
                            <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                          {brokerAccountSnapshot.openOrders.map((ord) => (
                            <tr key={ord.externalOrderId} className="hover:bg-blue-500/5">
                              <td className="py-2.5 px-3.5 text-slate-400">{ord.externalOrderId}</td>
                              <td className="py-2.5 px-3.5 text-slate-200 font-bold">{ord.symbol}</td>
                              <td className="py-2.5 px-3.5">
                                <span
                                  className={
                                    ord.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                                  }
                                >
                                  {ord.side}
                                </span>{' '}
                                {ord.orderType}
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-slate-300">
                                {ord.quantity}
                              </td>
                              <td className="py-2.5 px-3.5 text-right text-blue-300">{ord.status}</td>
                              <td className="py-2.5 px-3.5 text-right">
                                <button
                                  type="button"
                                  disabled={cancelingExtOrderId === ord.externalOrderId}
                                  onClick={() =>
                                    void handleCancelExternalOrder(
                                      brokerAccountSnapshot.providerId,
                                      ord.externalOrderId,
                                      ord.symbol
                                    )
                                  }
                                  className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-200 hover:bg-rose-500/25 text-[10px] transition-colors"
                                >
                                  {cancelingExtOrderId === ord.externalOrderId
                                    ? 'Canceling...'
                                    : 'Cancel'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    No open pending orders on {brokerAccountSnapshot.providerId}. Open positions:{' '}
                    {brokerAccountSnapshot.openPositions.length}.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {ugandaProbeFeedback && (
          <div className="p-3 rounded-lg border border-blue-500/35 bg-blue-950/30 text-xs font-mono text-blue-200">
            {ugandaProbeFeedback}
          </div>
        )}

        {ugandaProviders.length === 0 ? (
          <div className="py-4 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400">
            Sign in with your operator account to inspect live server-side personal broker readiness (MT4/MT5 Bridge, Deriv, Binance, Bybit, OKX, Alpaca, OANDA, IBKR, Exness).
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-300/70 dark:border-slate-700/60">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Broker</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">State</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Min Deposit &amp; Rails</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Assets &amp; Env</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Diagnostic Status</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                {ugandaProviders
                  .filter((prov) => {
                    const q = brokerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      prov.providerName.toLowerCase().includes(q) ||
                      prov.providerId.toLowerCase().includes(q) ||
                      (prov.fundingRails ?? []).some((r) => r.toLowerCase().includes(q)) ||
                      (prov.assetClasses ?? []).some((c) => c.toLowerCase().includes(q))
                    );
                  })
                  .map((prov) => {
                    const isBusy = probingProviderId === prov.providerId;
                    const badgeColor =
                      prov.connectionState === 'CONNECTED_LIVE' ||
                      prov.connectionState === 'CONNECTED_PAPER_SANDBOX'
                        ? 'text-emerald-400'
                        : prov.connectionState === 'PUBLIC_PING_ONLY'
                        ? 'text-blue-300'
                        : prov.connectionState === 'ERROR'
                        ? 'text-rose-400'
                        : 'text-blue-300';

                    return (
                      <tr key={prov.providerId} className="hover:bg-blue-500/5 transition-colors">
                        <td className="py-2.5 px-3.5">
                          <div className="font-bold text-slate-100 font-sans text-sm">
                            {prov.providerName}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {prov.supportsDirectApiExecution ? 'API Execution Ready' : 'Manual MT5 Companion'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div className={`font-bold ${badgeColor}`}>{prov.connectionState}</div>
                          {prov.lastLatencyMs !== null && (
                            <div className="text-[10px] text-slate-400">{prov.lastLatencyMs}ms</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-300">
                          <div>${prov.minDepositUsd} min</div>
                          <div className="text-[10px] text-slate-400 max-w-[180px] truncate">
                            {(prov.fundingRails ?? []).join(', ') || 'Card / Wire / P2P'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-400 max-w-[200px]">
                          <div className="truncate text-slate-300">
                            {(prov.assetClasses ?? []).join(', ') || 'Multi-Asset'}
                          </div>
                          {(prov.requiredEnvVars ?? []).length > 0 && (
                            <div className={`text-[10px] truncate ${prov.configuredViaServerEnv ? 'text-emerald-400' : 'text-blue-300'}`}>
                              {(prov.requiredEnvVars ?? []).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-[11px] text-slate-300 max-w-[260px]">
                          {prov.statusDetail}
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleProbeUgandaProvider(prov.providerId)}
                            className="px-2.5 py-1 rounded-md atlas-glass-subnode text-blue-300 hover:text-blue-200 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                          >
                            {isBusy ? 'Probing...' : 'Verify'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>
  );
};
