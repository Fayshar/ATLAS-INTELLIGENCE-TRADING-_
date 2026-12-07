import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSearch,
  FileText,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { authorizedFetch, safeParseJson } from '../../../src/lib/apiClient';
import { useAuth } from '../../../src/contexts/AuthContext';
import type {
  PaperFillRecord,
  PaperPosition,
  PaperRiskLimits,
  PortfolioRiskSnapshot,
} from '../../../src/domain/paperTradingEngine';
import type { DataQualityEvent } from '../../../src/domain/marketInfrastructure';
import type { HourlyPnLPoint, MarketAsset, Order } from '../../../src/types/atlas';
import {
  generatePidcpForensicReport,
  type PidcpFailureFrequencyRow,
  type PidcpForensicReport,
  type PidcpSeverity,
} from './PnLForensicsEngine';

export interface PnLForensicsEngineProps {
  fills?: PaperFillRecord[];
  orders?: Order[];
  positions?: PaperPosition[];
  portfolioSnapshot?: PortfolioRiskSnapshot | null;
  riskLimits?: PaperRiskLimits | null;
  qualityEvents?: DataQualityEvent[];
  assets?: MarketAsset[];
  hourlyPnLSeries?: HourlyPnLPoint[];
  minTargetUsdPerMinute?: number;
  focusedCode?: string | null;
  onNavigateToRisk?: () => void;
}

type SortMode = 'CANONICAL' | 'IMPACT' | 'FREQUENCY';
type SeverityFilter = 'ALL' | PidcpSeverity;

function fmtUsd(value: number, decimals = 2): string {
  const sign = value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function severityColor(sev: PidcpSeverity): string {
  if (sev === 'P0') return 'text-rose-400';
  if (sev === 'P1') return 'text-amber-300';
  return 'text-slate-400';
}

function confidenceColor(conf: PidcpFailureFrequencyRow['confidence']): string {
  if (conf === 'CONFIRMED') return 'text-rose-300';
  if (conf === 'PROBABLE') return 'text-amber-300';
  if (conf === 'UNVERIFIED') return 'text-cyan-300';
  return 'text-slate-500';
}

export const PnLForensicsEngine: React.FC<PnLForensicsEngineProps> = ({
  fills = [],
  orders = [],
  positions = [],
  portfolioSnapshot = null,
  riskLimits = null,
  qualityEvents = [],
  assets = [],
  hourlyPnLSeries = [],
  minTargetUsdPerMinute = 0.01,
  focusedCode = null,
  onNavigateToRisk,
}) => {
  const { isAuthenticated, sessionVersion, openAuthModal } = useAuth();
  const [serverReport, setServerReport] = useState<PidcpForensicReport | null>(null);
  const [dataSourceLabel, setDataSourceLabel] = useState<'SERVER_RUNTIME' | 'CLIENT_LEDGER'>(
    'CLIENT_LEDGER'
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [runningAudit, setRunningAudit] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('ALL');
  const [activeOnly, setActiveOnly] = useState<boolean>(false);
  const [sortMode, setSortMode] = useState<SortMode>('CANONICAL');
  const [expandedCode, setExpandedCode] = useState<string | null>(focusedCode ?? null);
  const [showMarkdown, setShowMarkdown] = useState<boolean>(false);
  const [copiedMd, setCopiedMd] = useState<boolean>(false);

  useEffect(() => {
    if (focusedCode && /^PF(0[1-9]|1[0-6])$/.test(focusedCode)) {
      setExpandedCode(focusedCode);
      setSearchQuery('');
      setSeverityFilter('ALL');
      setActiveOnly(false);
    }
  }, [focusedCode]);

  const localFallbackReport = useMemo<PidcpForensicReport>(
    () =>
      generatePidcpForensicReport({
        fills,
        orders,
        positions,
        portfolioSnapshot,
        riskLimits,
        qualityEvents,
        assets,
        hourlyPnLSeries,
        minTargetUsdPerMinute,
      }),
    [
      fills,
      orders,
      positions,
      portfolioSnapshot,
      riskLimits,
      qualityEvents,
      assets,
      hourlyPnLSeries,
      minTargetUsdPerMinute,
    ]
  );

  const fetchServerForensics = useCallback(
    async (isCancelled?: () => boolean) => {
      if (!isAuthenticated) {
        setServerReport(null);
        setDataSourceLabel('CLIENT_LEDGER');
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await authorizedFetch('/api/analytical/pnl-forensics');
        if (isCancelled?.()) return;
        if (!res.ok) {
          setServerReport(null);
          setDataSourceLabel('CLIENT_LEDGER');
          return;
        }
        const json = await safeParseJson<{
          success?: boolean;
          report?: PidcpForensicReport;
          reason?: string;
        }>(res);
        if (!isCancelled?.() && json.success && json.report) {
          setServerReport(json.report);
          setDataSourceLabel('SERVER_RUNTIME');
        }
      } catch (err) {
        if (!isCancelled?.()) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to reach analytical forensics endpoint.'
          );
          setDataSourceLabel('CLIENT_LEDGER');
        }
      } finally {
        if (!isCancelled?.()) setLoading(false);
      }
    },
    [isAuthenticated]
  );

  useEffect(() => {
    let cancelled = false;
    void fetchServerForensics(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [fetchServerForensics, sessionVersion]);

  const handleRerunAudit = async () => {
    if (!isAuthenticated) {
      openAuthModal('SIGN_IN');
      return;
    }
    setRunningAudit(true);
    setStatusMessage(null);
    setErrorMsg(null);
    try {
      const res = await authorizedFetch('/api/analytical/pnl-forensics/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lookbackDays: 7 }),
      });
      const json = await safeParseJson<{
        success?: boolean;
        report?: PidcpForensicReport;
        reason?: string;
      }>(res);
      if (res.ok && json.success && json.report) {
        setServerReport(json.report);
        setDataSourceLabel('SERVER_RUNTIME');
        setStatusMessage(
          `7-day PIDCP forensic audit ${json.report.reportId} completed and recorded to audit ledger.`
        );
      } else {
        setErrorMsg(json.reason ?? 'Audit re-run failed.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to execute 7-day forensic audit.');
    } finally {
      setRunningAudit(false);
    }
  };

  const report = serverReport ?? localFallbackReport;
  const r = report.reconciliation;

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = report.failureFrequencyTable.filter((row) => {
      if (severityFilter !== 'ALL' && row.severity !== severityFilter) return false;
      if (activeOnly && row.frequencyCount === 0) return false;
      if (!q) return true;
      return (
        row.code.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.planeLabel.toLowerCase().includes(q) ||
        row.sourceModule.toLowerCase().includes(q) ||
        row.sampleEvidence.some((e) => e.toLowerCase().includes(q)) ||
        row.affectedSymbols.some((s) => s.toLowerCase().includes(q))
      );
    });

    if (sortMode === 'IMPACT') {
      return base
        .slice()
        .sort(
          (a, b) =>
            b.drawdownImpactUsd - a.drawdownImpactUsd || b.frequencyCount - a.frequencyCount
        );
    }
    if (sortMode === 'FREQUENCY') {
      return base
        .slice()
        .sort(
          (a, b) =>
            b.frequencyCount - a.frequencyCount || b.drawdownImpactUsd - a.drawdownImpactUsd
        );
    }
    return base;
  }, [report.failureFrequencyTable, searchQuery, severityFilter, activeOnly, sortMode]);

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(report.markdownReport);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      setErrorMsg('Clipboard access unavailable; use Download .md instead.');
    }
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([report.markdownReport], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.reportId}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header & Action Controls */}
      <section className="bg-slate-950/90 border border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
              <FileSearch className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-cyan-300 font-semibold">
                ATLAS · Analytical Intelligence Division
              </span>
              <span>·</span>
              <span>{report.reportId}</span>
              <span>·</span>
              <span className="text-emerald-300 flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Live Locked (Shadow/Paper Diagnostic)
              </span>
            </div>
            <h1 className="text-xl font-bold text-slate-100 tracking-tight">
              Seven-Day P&amp;L Forensics Engine (PIDCP PF01–PF16)
            </h1>
            <p className="text-xs font-mono text-slate-400">
              Audit Window: {r.windowStartIso.slice(0, 16).replace('T', ' ')} UTC →{' '}
              {r.windowEndIso.slice(0, 16).replace('T', ' ')} UTC ({r.lookbackDays}d) · Source:{' '}
              <span className="text-slate-200">
                {dataSourceLabel === 'SERVER_RUNTIME'
                  ? 'Authoritative Server OMS & Telemetry'
                  : 'Workspace Ledger Snapshot'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            {onNavigateToRisk && (
              <button
                type="button"
                onClick={onNavigateToRisk}
                className="px-3 py-2 rounded-md border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-200 transition-colors"
              >
                Open Risk Desk
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              className="px-3 py-2 rounded-md border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              {copiedMd ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedMd ? 'Copied MD' : 'Copy PIDCP MD'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="px-3 py-2 rounded-md border border-slate-700 bg-slate-900 hover:border-slate-500 text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .md</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRerunAudit()}
              disabled={runningAudit}
              className="px-3.5 py-2 rounded-md border border-cyan-600 bg-cyan-950/60 hover:bg-cyan-900/60 text-cyan-200 font-semibold flex items-center gap-1.5 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${runningAudit ? 'animate-spin' : ''}`} />
              <span>
                {runningAudit
                  ? 'Auditing 7D...'
                  : isAuthenticated
                  ? 'Re-Run 7-Day Audit'
                  : 'Sign In to Audit Server'}
              </span>
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="mt-3 p-2.5 rounded border border-emerald-800/70 bg-emerald-950/30 text-xs font-mono text-emerald-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 p-2.5 rounded border border-rose-800/70 bg-rose-950/30 text-xs font-mono text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Top KPI Strip (6 flat tabular-nums cards) */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 text-xs font-mono tabular-nums">
        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5">
          <div className="text-[11px] text-slate-400">7D Net Realized P&amp;L</div>
          <div
            className={`text-base font-bold mt-1 ${
              r.netRealizedPnlUsd >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {fmtUsd(r.netRealizedPnlUsd)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Gross {fmtUsd(r.grossRealizedPnlUsd)} · Float {fmtUsd(r.unrealizedPnlUsd)}
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5">
          <div className="text-[11px] text-slate-400">Execution Friction (7D)</div>
          <div className="text-base font-bold text-amber-300 mt-1">
            {fmtUsd(r.totalFeesUsd + r.totalSlippageUsd)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Avg cR: {r.estimatedAvgCostRatioCr !== null ? r.estimatedAvgCostRatioCr.toFixed(3) : 'N/A'}
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5">
          <div className="text-[11px] text-slate-400">Pace vs $0.01/min Target</div>
          <div
            className={`text-base font-bold mt-1 ${
              r.observedUsdPerMinute >= r.targetUsdPerMinuteBenchmark
                ? 'text-emerald-300'
                : 'text-rose-400'
            }`}
          >
            {fmtUsd(r.observedUsdPerMinute, 4)}/min
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Goal {fmtUsd(r.targetUsdPerMinuteBenchmark, 2)}/min ({fmtUsd(r.targetUsdPerMinuteBenchmark * 1440)}/d)
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5">
          <div className="text-[11px] text-slate-400">Win Rate &amp; Payoff R</div>
          <div className="text-base font-bold text-slate-100 mt-1">
            {r.winRatePct !== null ? `${r.winRatePct}%` : 'UNVERIFIED'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Payoff {r.payoffRatioR !== null ? `${r.payoffRatioR}R` : '--'} · PF{' '}
            {r.profitFactor !== null ? r.profitFactor : '--'}
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5">
          <div className="text-[11px] text-slate-400">7D Sample Lineage</div>
          <div className="text-base font-bold text-cyan-300 mt-1">
            {r.fillsInWindowCount} fills
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {r.closedFillsCount} closed ({r.winningFillsCount}W / {r.losingFillsCount}L)
          </div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800 rounded-lg p-3.5">
          <div className="text-[11px] text-slate-400">Active Failure Modes</div>
          <div className="text-base font-bold text-rose-300 mt-1">
            {report.activeFailureModesCount} / 16
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {report.totalFailureInstances} instance(s) · {report.confirmedFindingsCount} confirmed
          </div>
        </div>
      </section>

      {/* Primary Causes & Top Drawdown Drivers */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-slate-950/80 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
            Established Architectural &amp; Quantitative Root Causes
          </h2>
          <div className="space-y-2.5 text-xs font-mono">
            <div className="p-3 rounded bg-slate-900/70 border border-slate-800/90">
              <div className="text-[11px] text-cyan-400 uppercase font-semibold">
                Primary Architectural Cause
              </div>
              <p className="text-slate-200 mt-1 leading-relaxed">
                {report.primaryArchitecturalCause}
              </p>
            </div>
            <div className="p-3 rounded bg-slate-900/70 border border-slate-800/90">
              <div className="text-[11px] text-amber-300 uppercase font-semibold">
                Primary Quantitative Cause
              </div>
              <p className="text-slate-200 mt-1 leading-relaxed">
                {report.primaryQuantitativeCause}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-slate-950/80 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
            Top Drawdown Contributors (7-Day Impact)
          </h2>
          {report.topDrawdownDrivers.length === 0 ? (
            <div className="p-4 rounded bg-slate-900/50 border border-slate-800 text-xs font-mono text-slate-400">
              No active drawdown drivers logged in the trailing 7-day dataset.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80 text-xs font-mono tabular-nums">
              {report.topDrawdownDrivers.map((drv) => (
                <div key={drv.code} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-slate-200 font-semibold truncate">
                      <span className="text-cyan-300 mr-2">{drv.code}</span>
                      {drv.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {drv.frequencyCount}x · {drv.confidence}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-bold text-rose-400">
                    {fmtUsd(-drv.drawdownImpactUsd)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Filter & Frequency Table */}
      <section className="bg-slate-950/80 border border-slate-800 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              PIDCP Failure Frequency Matrix (PF01–PF16)
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              Click any failure code row to inspect confirmed telemetry evidence, architectural boundary, and shadow-only remediation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter PF01-16, symbol, module..."
                aria-label="Filter failure frequency table"
                className="pl-8 pr-3 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-200 placeholder:text-slate-500 w-56"
              />
            </div>

            <div className="flex items-center border border-slate-800 rounded overflow-hidden">
              {(['ALL', 'P0', 'P1', 'P2'] as SeverityFilter[]).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`px-2.5 py-1.5 ${
                    severityFilter === sev
                      ? 'bg-slate-800 text-cyan-300 font-semibold'
                      : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setActiveOnly((v) => !v)}
              className={`px-2.5 py-1.5 rounded border ${
                activeOnly
                  ? 'border-cyan-500 bg-cyan-950/40 text-cyan-300 font-semibold'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              {activeOnly ? 'Active Findings Only' : 'All 16 Categories'}
            </button>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label="Sort failure table"
              className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-slate-200"
            >
              <option value="CANONICAL">Order: PF01–PF16</option>
              <option value="IMPACT">Sort: Drawdown Impact ($)</option>
              <option value="FREQUENCY">Sort: Frequency Count</option>
            </select>
          </div>
        </div>

        {/* Modular PF01-PF16 Direct Selector Strip (CIDE-04) */}
        <div
          role="navigation"
          aria-label="Modular PF01 to PF16 Quick Selector"
          className="flex flex-wrap items-center gap-1 pt-1 text-[11px] font-mono tabular-nums"
        >
          {report.failureFrequencyTable.map((item) => {
            const isSelected = expandedCode === item.code;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => setExpandedCode((prev) => (prev === item.code ? null : item.code))}
                title={item.name}
                className={`px-2 py-1 rounded border transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'border-cyan-500 bg-cyan-950/60 text-cyan-200 font-semibold'
                    : item.frequencyCount > 0
                    ? 'border-rose-800/70 bg-rose-950/20 text-rose-300 hover:border-rose-500'
                    : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.code}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="space-y-2 py-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-10 rounded bg-slate-900/60 border border-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8 text-center border border-slate-800 rounded bg-slate-900/40 text-xs font-mono text-slate-400">
            No PF01–PF16 failure categories match the active search or severity filter.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-800 rounded-md">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[11px] text-slate-400 uppercase">
                  <th className="py-2.5 px-3 w-20">Code</th>
                  <th className="py-2.5 px-3">Failure Mode &amp; Plane</th>
                  <th className="py-2.5 px-3 w-16">Sev</th>
                  <th className="py-2.5 px-3 w-32">Confidence</th>
                  <th className="py-2.5 px-3 w-20 text-right">Freq</th>
                  <th className="py-2.5 px-3 w-20 text-right">Share</th>
                  <th className="py-2.5 px-3 w-32 text-right">Drawdown Impact</th>
                  <th className="py-2.5 px-3 w-28 text-right">Friction Cost</th>
                  <th className="py-2.5 px-3">Primary Module</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredRows.map((row) => {
                  const isExpanded = expandedCode === row.code;
                  return (
                    <React.Fragment key={row.code}>
                      <tr
                        onClick={() =>
                          setExpandedCode((prev) => (prev === row.code ? null : row.code))
                        }
                        className={`cursor-pointer transition-colors ${
                          row.frequencyCount > 0
                            ? 'hover:bg-slate-900/80 bg-slate-950'
                            : 'hover:bg-slate-900/40 bg-slate-950/40 text-slate-500'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-bold text-cyan-300">
                          <span className="inline-flex items-center gap-1">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            )}
                            {row.code}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div
                            className={`font-sans text-xs font-medium ${
                              row.frequencyCount > 0 ? 'text-slate-100' : 'text-slate-400'
                            }`}
                          >
                            {row.name}
                          </div>
                          <div className="text-[11px] text-slate-500">{row.planeLabel}</div>
                        </td>
                        <td className={`py-2.5 px-3 font-bold ${severityColor(row.severity)}`}>
                          {row.severity}
                        </td>
                        <td className={`py-2.5 px-3 font-semibold ${confidenceColor(row.confidence)}`}>
                          {row.confidence}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold ${
                            row.frequencyCount > 0 ? 'text-slate-100' : 'text-slate-600'
                          }`}
                        >
                          {row.frequencyCount}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-400">
                          {row.pctOfFailures.toFixed(1)}%
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold ${
                            row.drawdownImpactUsd > 0 ? 'text-rose-400' : 'text-slate-600'
                          }`}
                        >
                          {row.drawdownImpactUsd > 0 ? fmtUsd(-row.drawdownImpactUsd) : '$0.00'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right ${
                            row.frictionCostUsd > 0 ? 'text-amber-300' : 'text-slate-600'
                          }`}
                        >
                          {fmtUsd(row.frictionCostUsd)}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-400 max-w-xs truncate">
                          {row.sourceModule}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-900/60">
                          <td colSpan={9} className="p-4 border-t border-slate-800/80">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
                              <div className="space-y-2">
                                <div className="text-[11px] text-cyan-300 font-semibold uppercase">
                                  Observed 7-Day Evidence ({row.affectedSymbols.length > 0 ? row.affectedSymbols.join(', ') : 'Portfolio-Wide'})
                                </div>
                                <ul className="space-y-1 text-slate-300 list-disc pl-4">
                                  {row.sampleEvidence.map((ev, idx) => (
                                    <li key={idx}>{ev}</li>
                                  ))}
                                </ul>
                              </div>
                              <div className="space-y-2">
                                <div>
                                  <span className="text-slate-400">Quantitative Mechanism: </span>
                                  <span className="text-slate-200">{row.quantitativeMechanism}</span>
                                </div>
                                <div>
                                  <span className="text-slate-400">Architectural Boundary: </span>
                                  <span className="text-slate-200">{row.architecturalBoundary}</span>
                                </div>
                                <div>
                                  <span className="text-emerald-400 font-semibold">
                                    Shadow-Only Remediation:{' '}
                                  </span>
                                  <span className="text-emerald-200">{row.remediation}</span>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Collapsible PIDCP Part VIII Markdown Forensic Report */}
      <section className="bg-slate-950/80 border border-slate-800 rounded-lg p-4">
        <button
          type="button"
          onClick={() => setShowMarkdown((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-mono text-slate-200 hover:text-cyan-300"
        >
          <span className="flex items-center gap-2 font-semibold">
            <FileText className="w-4 h-4 text-cyan-400" />
            <span>PIDCP Part VIII Structured Markdown Report ({report.reportId})</span>
          </span>
          <span className="text-slate-400">
            {showMarkdown ? 'Hide Markdown' : 'Preview Full Report'}
          </span>
        </button>
        {showMarkdown && (
          <pre className="mt-3 p-4 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap leading-relaxed">
            {report.markdownReport}
          </pre>
        )}
      </section>
    </div>
  );
};
