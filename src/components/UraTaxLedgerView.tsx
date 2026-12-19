import React, { useEffect, useState } from 'react';
import { Clock, Download, FileText } from 'lucide-react';
import type { EatTimeParts, GmosSessionWindowResult } from '../domain/gmosCalendar';
import type { UraLedgerEntry, UraLedgerSummary } from '../domain/uraTaxLedger';
import { authorizedFetch, safeParseJson } from '../lib/apiClient';
import { useAuth } from '../contexts/AuthContext';

export const UraTaxLedgerView: React.FC = () => {
  const { isAuthenticated, sessionVersion } = useAuth();
  const [usdUgxRate, setUsdUgxRate] = useState<number>(3720);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState<'CSV' | 'PDF' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<UraLedgerSummary | null>(null);
  const [entries, setEntries] = useState<UraLedgerEntry[]>([]);
  const [gmosEat, setGmosEat] = useState<EatTimeParts | null>(null);
  const [gmosWindows, setGmosWindows] = useState<GmosSessionWindowResult[]>([]);

  const loadLedger = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authorizedFetch(`/api/ura/ledger?usdUgxRate=${encodeURIComponent(usdUgxRate)}`);
      if (res.status === 401) {
        setError('Sign in to access EAT (UTC+3) GMOS Schedule and URA Tax Ledger exports.');
        return;
      }
      const data = await safeParseJson<{
        success?: boolean;
        summary?: UraLedgerSummary;
        entries?: UraLedgerEntry[];
        gmosNowEat?: EatTimeParts;
        gmosWindows?: GmosSessionWindowResult[];
        reason?: string;
      }>(res);
      if (!res.ok || !data.success) {
        setError(data.reason || 'Failed to load URA tax ledger.');
        return;
      }
      if (data.summary) setSummary(data.summary);
      if (Array.isArray(data.entries)) setEntries(data.entries);
      if (data.gmosNowEat) setGmosEat(data.gmosNowEat);
      if (Array.isArray(data.gmosWindows)) setGmosWindows(data.gmosWindows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach URA ledger endpoint.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void loadLedger();
    } else {
      setError('Sign in to view URA Tax Ledger & EAT (UTC+3) GMOS session schedule.');
    }
  }, [isAuthenticated, sessionVersion, usdUgxRate]);

  const handleDownload = async (format: 'CSV' | 'PDF') => {
    setDownloading(format);
    setError(null);
    try {
      const ext = format === 'CSV' ? 'csv' : 'pdf';
      const res = await authorizedFetch(`/api/ura/export.${ext}?usdUgxRate=${encodeURIComponent(usdUgxRate)}`);
      if (!res.ok) {
        setError(`Export failed (HTTP ${res.status}).`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `atlas-ura-tax-ledger.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to download ${format} export.`);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="p-5 atlas-glass-panel-glow rounded-xl flex items-center justify-between flex-wrap gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-300" />
            <h2 className="text-base font-bold text-slate-100 tracking-tight">
              GMOS Uganda EAT (UTC+3) Schedule &amp; URA Tax Ledger
            </h2>
          </div>
          <div className="flex items-center flex-wrap gap-2 text-xs font-mono text-slate-400 mt-1 tabular-nums">
            <span>Kampala EAT (UTC+3, Zero DST): {gmosEat?.eatTimestampIso ?? 'Calculating...'}</span>
            <span aria-hidden="true">·</span>
            <span>Primary Broker Rail: IBKR Institutional</span>
            <span aria-hidden="true">·</span>
            <span>P2P UGX Mobile Money: Prohibited by Policy</span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-2 text-xs font-mono text-slate-300">
            <span>USD/UGX:</span>
            <input
              type="number"
              min={1000}
              max={10000}
              value={usdUgxRate}
              onChange={(e) => setUsdUgxRate(Math.max(1000, Number(e.target.value) || 3720))}
              className="atlas-input w-20 px-2 py-1.5 rounded-lg tabular-nums"
            />
          </label>
          <button
            type="button"
            disabled={!isAuthenticated || downloading !== null}
            onClick={() => void handleDownload('CSV')}
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-semibold rounded-lg text-blue-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading === 'CSV' ? 'Exporting...' : 'Download CSV'}</span>
          </button>
          <button
            type="button"
            disabled={!isAuthenticated || downloading !== null}
            onClick={() => void handleDownload('PDF')}
            className="atlas-btn-primary px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading === 'PDF' ? 'Exporting...' : 'Download PDF'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 border border-blue-500/35 bg-blue-500/[0.06] rounded-lg text-xs font-mono text-blue-300">
          {error}
        </div>
      )}

      {/* GMOS Session Matrix */}
      <div className="p-5 atlas-glass-panel rounded-xl space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
          <Clock className="w-4 h-4 text-blue-300" />
          <span>Active GMOS Asset-Class Session Windows (Africa/Kampala EAT)</span>
        </div>
        <div className="border border-slate-300/70 dark:border-slate-700/60 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 bg-slate-500/[0.04] text-xs font-mono tabular-nums">
          {gmosWindows.map((win) => (
            <div key={win.symbol} className="p-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-100 font-bold">{win.symbol} · {win.assetClass}</span>
                <span
                  className={
                    win.tradeableNow
                      ? win.overlapPrimeWindow
                        ? 'text-emerald-400 font-semibold'
                        : 'text-blue-300'
                      : 'text-rose-400 font-semibold'
                  }
                >
                  {win.statusLabel}
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                Sessions: {win.activeSessions.join(', ')} · Mult {win.sizingMultiplier.toFixed(2)}x
              </div>
              <div className="text-[11px] text-slate-500">{win.reasons[0]}</div>
            </div>
          ))}
        </div>
      </div>

      {/* URA Summary & Tax Ledger */}
      {summary && (
        <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-700/50 text-xs font-mono tabular-nums">
          <div className="p-3.5">
            <div className="text-slate-400 text-[11px]">Tax Year (EAT)</div>
            <div className="text-sm font-bold text-slate-100 mt-1">{summary.taxYearEat}</div>
          </div>
          <div className="p-3.5">
            <div className="text-slate-400 text-[11px]">Total Notional (USD)</div>
            <div className="text-sm font-bold text-slate-100 mt-1">
              ${summary.totalNotionalUsd.toLocaleString()}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-slate-400 text-[11px]">Net Realized PnL (USD)</div>
            <div
              className={`text-sm font-bold mt-1 ${
                summary.totalNetRealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              ${summary.totalNetRealizedPnlUsd.toLocaleString()}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-slate-400 text-[11px]">Net Realized PnL (UGX)</div>
            <div
              className={`text-sm font-bold mt-1 ${
                summary.totalNetRealizedPnlUgx >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              UGX {summary.totalNetRealizedPnlUgx.toLocaleString()}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-slate-400 text-[11px]">Est. Taxable Gain (UGX)</div>
            <div className="text-sm font-bold text-blue-300 mt-1">
              UGX {summary.estimatedTaxableGainUgx.toLocaleString()}
            </div>
          </div>
        </div>
      )}

      <div className="p-5 atlas-glass-panel rounded-xl overflow-x-auto">
        <div className="flex items-center justify-between mb-3">
          <div className="text-xs font-semibold text-slate-200">
            Itemized URA Capital Gains &amp; Trading Income Ledger ({entries.length} fills)
          </div>
          {loading && <span className="text-xs font-mono text-slate-400">Syncing...</span>}
        </div>
        <div className="overflow-x-auto border border-slate-300/70 dark:border-slate-700/60 rounded-lg bg-slate-500/[0.04]">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className="bg-slate-500/[0.04] text-slate-400 border-b border-slate-300/70 dark:border-slate-700/60 uppercase text-[11px]">
                <th className="py-2.5 px-3.5 whitespace-nowrap">EAT Timestamp</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Symbol</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Venue</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Side</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Notional USD</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Fee USD</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Net USD</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Net UGX</th>
                <th className="py-2.5 px-3.5 whitespace-nowrap">Classification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/50">
              {entries.map((row) => (
                <tr key={row.entryId} className="hover:bg-blue-500/5 transition-colors">
                  <td className="py-2.5 px-3.5 text-slate-400">{row.timestampEatIso}</td>
                  <td className="py-2.5 px-3.5 text-slate-100 font-semibold">{row.symbol}</td>
                  <td className="py-2.5 px-3.5 text-slate-300">{row.venue}</td>
                  <td className={`py-2.5 px-3.5 ${row.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {row.side}
                  </td>
                  <td className="py-2.5 px-3.5 text-right text-slate-300">${row.notionalUsd.toLocaleString()}</td>
                  <td className="py-2.5 px-3.5 text-right text-slate-400">${row.commissionUsd.toFixed(2)}</td>
                  <td
                    className={`py-2.5 px-3.5 text-right font-semibold ${
                      row.netRealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    ${row.netRealizedPnlUsd.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3.5 text-right text-blue-300">
                    UGX {row.netRealizedPnlUgx.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3.5 text-slate-400">{row.classification}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
