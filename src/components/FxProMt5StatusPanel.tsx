import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Lock,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import type { FxProConnectorRuntimeSnapshot } from '../domain/fxproMt5Connector';
import { ProvenanceBadge } from './ProvenanceBadge';

interface FxProStatusResponse {
  success?: boolean;
  phase?: string;
  readOnly?: boolean;
  executionEnabled?: boolean;
  liveTradingEnabled?: boolean;
  config?: {
    enabled: boolean;
    bridgeId: string;
    serverLabel: string;
    allowedDemoServers: string[];
    expectedLoginConfigured: boolean;
    sharedSecretConfigured: boolean;
    maxQuoteAgeMs: number;
    passwordStoredInAtlas: boolean;
  };
  snapshot?: FxProConnectorRuntimeSnapshot;
  serverTimeUtc?: string;
  error?: string;
  reason?: string;
}

export const FxProMt5StatusPanel: React.FC = () => {
  const { isAuthenticated, sessionVersion } = useAuth();
  const [data, setData] = useState<FxProStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadFxProStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/brokers/fxpro-mt5/status');
      const parsed = await safeParseJson<FxProStatusResponse>(res);
      if (!res.ok || !parsed.success) {
        if (res.status === 401 || res.status === 403) {
          setErrorMsg('Sign in with an authorized operator role to inspect FxPro MT5 telemetry.');
        } else {
          setErrorMsg(parsed.reason || parsed.error || `HTTP ${res.status}`);
        }
        return;
      }
      setData(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch FxPro MT5 status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      void loadFxProStatus();
    }
  }, [isAuthenticated, sessionVersion, loadFxProStatus]);

  const snap = data?.snapshot;
  const quotes = snap ? Object.values(snap.quotes) : [];
  const candlesEntries = snap ? Object.entries(snap.candlesBySymbol) : [];

  const provenanceTag = !snap
    ? 'UNAVAILABLE'
    : snap.connectionState === 'CONNECTED_DEMO_VERIFIED' && snap.accountMode === 'DEMO'
    ? snap.staleQuotesCount > 0 && quotes.every((q) => q.stale)
      ? 'STALE'
      : 'PAPER'
    : 'UNVERIFIED';

  return (
    <section
      aria-label="FxPro MetaTrader 5 Phase D2 Read-Only Connector"
      className="p-4 sm:p-5 atlas-glass-panel rounded-xl space-y-4"
    >
      {/* Header & Strict Read-Only Lock Notice */}
      <div className="flex items-start justify-between flex-wrap gap-4 border-b border-slate-300/70 dark:border-slate-700/60 pb-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Server className="w-4 h-4 text-blue-400 shrink-0" />
            <h3 className="text-sm font-bold text-slate-100">
              FxPro MetaTrader 5 Bridge (Phase D2 · Read-Only Demo Observation)
            </h3>
            <ProvenanceBadge
              tag={provenanceTag}
              label={
                snap?.accountMode === 'DEMO' && snap.connectionState === 'CONNECTED_DEMO_VERIFIED'
                  ? 'DEMO VERIFIED'
                  : snap?.accountMode ?? 'UNVERIFIED'
              }
            />
            <span className="inline-flex items-center gap-1 text-emerald-300 font-mono text-[10px] font-semibold">
              <span aria-hidden="true" className="text-slate-600">·</span>
              <Lock className="w-3 h-3 shrink-0" />
              <span>ZERO EXECUTION · READ-ONLY</span>
            </span>
          </div>
          <p className="text-xs text-slate-400 font-mono">
            Broker: FxPro · Platform: MetaTrader 5 · Server Label: {data?.config?.serverLabel ?? 'FxPro-MT5'}
            {' · '}Bridge ID: {data?.config?.bridgeId ?? 'fxpro-mt5-win-bridge-1'}
            {' · '}Passwords in ATLAS: Never Stored / Never Transmitted
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadFxProStatus()}
          disabled={loading || !isAuthenticated}
          className="px-3 py-1.5 text-xs font-mono font-semibold rounded-md atlas-glass-subnode text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing...' : 'Refresh MT5 Telemetry'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-lg bg-blue-500/[0.08] border border-blue-500/35 text-xs font-mono text-blue-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-blue-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!snap ? (
        <div className="pt-4 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono text-slate-400 space-y-1.5">
          <div className="text-slate-200 font-semibold">
            Awaiting Windows Python MT5 Bridge Telemetry
          </div>
          <div>
            Start <code className="text-amber-300">python -m bridge.fxpro_mt5.main</code> on your Windows host alongside the MetaTrader 5 terminal logged into your FxPro Demo account. Account mode remains <strong className="text-amber-300">UNVERIFIED</strong> until <code className="text-slate-300">ACCOUNT_TRADE_MODE_DEMO</code> and server <code className="text-slate-300">FxPro-MT5</code> are cryptographically attested.
          </div>
        </div>
      ) : (
        <>
          {/* Connection & Identity Verification Matrix */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 divide-y 2xl:divide-y-0 divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
            <div className="p-3">
              <div className="text-slate-400 text-[11px] font-sans">Connection State</div>
              <div
                className={`mt-1 font-bold ${
                  snap.connectionState === 'CONNECTED_DEMO_VERIFIED'
                    ? 'text-emerald-400'
                    : snap.connectionState === 'IDENTITY_LOCKOUT' ||
                      snap.connectionState === 'AUTH_FAILED'
                    ? 'text-rose-400'
                    : 'text-blue-300'
                }`}
              >
                {snap.connectionState}
              </div>
            </div>

            <div className="p-3">
              <div className="text-slate-400 text-[11px] font-sans">Account Mode</div>
              <div
                className={`mt-1 font-bold ${
                  snap.accountMode === 'DEMO' ? 'text-emerald-400' : 'text-blue-300'
                }`}
              >
                {snap.accountMode}
              </div>
            </div>

            <div className="p-3">
              <div className="text-slate-400 text-[11px] font-sans">Masked Login</div>
              <div className="mt-1 font-bold text-slate-200">{snap.loginMasked ?? 'UNSET'}</div>
            </div>

            <div className="p-3">
              <div className="text-slate-400 text-[11px] font-sans">Verified Server</div>
              <div className="mt-1 font-bold text-blue-300 truncate">
                {snap.verifiedServer ?? 'UNVERIFIED'}
              </div>
            </div>

            <div className="p-3">
              <div className="text-slate-400 text-[11px] font-sans">Equity / Balance</div>
              <div className="mt-1 font-bold text-slate-100">
                {snap.account
                  ? `${snap.account.equity.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${snap.account.currency}`
                  : 'N/A'}
              </div>
            </div>

            <div className="p-3">
              <div className="text-slate-400 text-[11px] font-sans">Data Hygiene</div>
              <div className="mt-1 text-slate-300">
                Stale {snap.staleQuotesCount} · Dup {snap.duplicateTicksDroppedCount} · Rej{' '}
                {snap.invalidPayloadsRejectedCount}
              </div>
            </div>
          </div>

          {snap.lastErrorCode && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-500/[0.08] border border-rose-500/35 text-xs font-mono text-rose-200 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>
                  <strong>{snap.lastErrorCode}:</strong> {snap.lastErrorMessage ?? 'Bridge failure reported'}
                </span>
              </div>
              <span className="text-slate-400 tabular-nums">
                Reconnect attempts: {snap.reconnectAttempts} · Backoff: {snap.nextReconnectDelayMs}ms
              </span>
            </div>
          )}

          {/* Account Telemetry + Normalized Quotes */}
          <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50">
            <div className="lg:col-span-5 p-4 space-y-2.5 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                <span className="font-bold text-slate-200 flex items-center gap-1.5 font-sans">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  Read-Only Account &amp; Margin Telemetry
                </span>
                <span className="text-slate-400">
                  {snap.lastTelemetryUtc ? `${snap.lastTelemetryUtc.slice(11, 19)} UTC` : 'No frame'}
                </span>
              </div>
              {snap.account ? (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <span className="text-slate-400 block font-sans text-[11px]">Balance</span>
                    <span className="text-slate-100 font-semibold">
                      {snap.account.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                      {snap.account.currency}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-sans text-[11px]">Free Margin</span>
                    <span className="text-blue-300 font-semibold">
                      {snap.account.freeMargin.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                      {snap.account.currency}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-sans text-[11px]">Used Margin</span>
                    <span className="text-slate-200">
                      {snap.account.margin.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                      {snap.account.currency}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-sans text-[11px]">Floating P&amp;L</span>
                    <span
                      className={`font-semibold ${
                        snap.account.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {snap.account.profit >= 0 ? '+' : ''}
                      {snap.account.profit.toFixed(2)} {snap.account.currency}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-sans text-[11px]">Leverage</span>
                    <span className="text-slate-200">1:{snap.account.leverage}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-sans text-[11px]">Positions / Orders / Deals</span>
                    <span className="text-slate-200">
                      {snap.openPositions.length} / {snap.pendingOrders.length} / {snap.recentDeals.length}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="py-4 text-slate-400">
                  No verified Demo account snapshot received yet.
                </div>
              )}
            </div>

            <div className="lg:col-span-7 p-4 space-y-2.5 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2">
                <span className="font-bold text-slate-200 flex items-center gap-1.5 font-sans">
                  <Activity className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  Normalized FxPro Quotes ({quotes.length}) · Candle Series ({candlesEntries.length})
                </span>
                <span className="text-slate-400">UTC Canonical</span>
              </div>

              {quotes.length === 0 ? (
                <div className="py-4 text-slate-400">
                  No normalized symbol quotes ingested yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-300/70 dark:border-slate-700/60">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] text-[11px] text-slate-400 uppercase">
                        <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                        <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Bid</th>
                        <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Ask</th>
                        <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Spread</th>
                        <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Freshness</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
                      {quotes.slice(0, 8).map((q) => (
                        <tr key={q.symbol} className="hover:bg-blue-500/5 transition-colors">
                          <td className="py-2.5 px-3.5 font-bold text-slate-200">{q.symbol}</td>
                          <td className="py-2.5 px-3.5 text-right text-slate-200">
                            {q.bid.toFixed(q.digits)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right text-slate-200">
                            {q.ask.toFixed(q.digits)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right text-blue-300">
                            {q.spreadPoints} pts ({q.spreadBps} bps)
                          </td>
                          <td
                            className={`py-2.5 px-3.5 text-right font-semibold ${
                              q.stale ? 'text-blue-400' : 'text-emerald-400'
                            }`}
                          >
                            {q.stale ? `STALE (${q.ageMs}ms)` : `FRESH (${q.ageMs}ms)`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Read-Only Positions & Reconciliation Summary */}
          {snap.reconciliation && (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-xs font-mono flex items-center justify-between flex-wrap gap-3 tabular-nums">
              <div className="text-slate-300">
                <strong>Read-Only Reconciliation:</strong> Positions{' '}
                {snap.reconciliation.positionsCount} · Pending Orders{' '}
                {snap.reconciliation.pendingOrdersCount} · Historical Deals{' '}
                {snap.reconciliation.dealsCount}
              </div>
              <div
                className={`font-semibold ${
                  snap.reconciliation.driftCount > 0 ? 'text-blue-300' : 'text-emerald-400'
                }`}
              >
                {snap.reconciliation.driftCount > 0
                  ? `${snap.reconciliation.driftCount} symbol drift vs ATLAS paper shadow observed (non-mutating)`
                  : 'Reconciled clean (read-only mirror)'}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
