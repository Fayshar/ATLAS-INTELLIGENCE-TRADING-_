import React, { useMemo, useState } from 'react';
import type { DeskTab, SystemIncident } from '../../types/atlas';
import type { SelfInterrogationClientProjection } from '../../hooks/useMccTelemetry';
import {
  formatSignedPct,
  formatSignedUsd,
  formatUgx,
  formatUsd,
} from '../../lib/formatters';
import {
  Activity,
  ArrowRight,
  Brain,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Landmark,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';

export interface OwnerCapitalCommandPanelProps {
  isAuthenticated: boolean;
  verifiedCapitalUsd: number;
  verifiedCapitalUgx: number;
  initialCapitalUsd: number;
  netProfitUsd: number;
  netProfitUgx: number;
  dailyPnlUsd: number;
  availableWithdrawalsUsd: number;
  availableWithdrawalsUgx: number;
  ledgerCompletenessPct: number;
  openPositionsCount: number;
  annualObjectiveStatus: string;
  serverKsTripped: boolean;
  passedGates: number;
  totalGates: number;
  survivalState: string;
  selfInterrogation: SelfInterrogationClientProjection | null;
  interrogationBusy: boolean;
  criticalIncidents: SystemIncident[];
  onRunInterrogationCycle: () => Promise<unknown>;
  onResolveEscalation: (
    escalationId: string,
    decision: 'ACKNOWLEDGE' | 'RESOLVE',
    note?: string
  ) => Promise<void>;
  onOpenAuth: () => void;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
}

type CurrencyDisplayMode = 'DUAL' | 'USD' | 'UGX';
type FindingFilter = 'ALL' | 'RESOLVED' | 'ACTIVE' | 'ESCALATED';

const RESERVE_FLOOR_RATIO = 0.3;

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function formatSignedUgx(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  const sign = safe > 0 ? '+' : '';
  return `${sign}${formatUgx(safe)}`;
}

function formatTimestampShort(iso: string | null | undefined): string {
  if (!iso) return 'Not yet run';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export const OwnerCapitalCommandPanel: React.FC<OwnerCapitalCommandPanelProps> = ({
  isAuthenticated,
  verifiedCapitalUsd,
  verifiedCapitalUgx,
  initialCapitalUsd,
  netProfitUsd,
  netProfitUgx,
  dailyPnlUsd,
  availableWithdrawalsUsd,
  availableWithdrawalsUgx,
  ledgerCompletenessPct,
  openPositionsCount,
  annualObjectiveStatus,
  serverKsTripped,
  passedGates,
  totalGates,
  survivalState,
  selfInterrogation,
  interrogationBusy,
  criticalIncidents,
  onRunInterrogationCycle,
  onResolveEscalation,
  onOpenAuth,
  onNavigateTab,
}) => {
  const [currencyMode, setCurrencyMode] = useState<CurrencyDisplayMode>('DUAL');
  const [copiedSnapshot, setCopiedSnapshot] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [simPct, setSimPct] = useState(25);
  const [findingFilter, setFindingFilter] = useState<FindingFilter>('ALL');
  const [expandedProbeId, setExpandedProbeId] = useState<string | null>(null);

  const safeEquityUsd = Math.max(0, Number.isFinite(verifiedCapitalUsd) ? verifiedCapitalUsd : 0);
  const safeEquityUgx = Math.max(0, Number.isFinite(verifiedCapitalUgx) ? verifiedCapitalUgx : 0);
  const safeInitialUsd = Math.max(0, Number.isFinite(initialCapitalUsd) ? initialCapitalUsd : 0);
  const safeWithdrawableUsd = Math.max(
    0,
    Number.isFinite(availableWithdrawalsUsd) ? availableWithdrawalsUsd : 0
  );
  const safeWithdrawableUgx = Math.max(
    0,
    Number.isFinite(availableWithdrawalsUgx) ? availableWithdrawalsUgx : 0
  );
  const safeCompleteness = clampPct(ledgerCompletenessPct);

  const returnPct = safeInitialUsd > 0 ? (netProfitUsd / safeInitialUsd) * 100 : 0;
  const dailyYieldPct = safeEquityUsd > 0 ? (dailyPnlUsd / safeEquityUsd) * 100 : 0;
  const impliedFxRate =
    safeEquityUsd > 0 && safeEquityUgx > 0
      ? safeEquityUgx / safeEquityUsd
      : safeWithdrawableUsd > 0 && safeWithdrawableUgx > 0
        ? safeWithdrawableUgx / safeWithdrawableUsd
        : 0;
  const dailyPnlUgx = impliedFxRate > 0 ? dailyPnlUsd * impliedFxRate : 0;

  // Derived strictly from live props + explicit 30% reserve floor invariant
  const reserveFloorUsd = safeEquityUsd * RESERVE_FLOOR_RATIO;
  const reserveFloorUgx = safeEquityUgx * RESERVE_FLOOR_RATIO;
  const clampedWithdrawableUsd = Math.min(safeEquityUsd, safeWithdrawableUsd);
  const nonWithdrawableUsd = Math.max(0, safeEquityUsd - clampedWithdrawableUsd);
  const committedAboveFloorUsd = Math.max(0, nonWithdrawableUsd - reserveFloorUsd);
  const excessBufferOverFloorUsd = Math.max(0, safeEquityUsd - reserveFloorUsd);

  const withdrawableSharePct =
    safeEquityUsd > 0 ? clampPct((clampedWithdrawableUsd / safeEquityUsd) * 100) : 0;
  const committedSharePct =
    safeEquityUsd > 0 ? clampPct((committedAboveFloorUsd / safeEquityUsd) * 100) : 0;
  const reserveSharePct = safeEquityUsd > 0 ? clampPct(100 - withdrawableSharePct - committedSharePct) : 0;

  const principalRatioPct =
    safeInitialUsd > 0 ? clampPct((safeEquityUsd / safeInitialUsd) * 100) : 100;
  const gatesRatioPct = totalGates > 0 ? clampPct((passedGates / totalGates) * 100) : 0;

  const pendingEscalations = selfInterrogation?.pendingEscalations ?? [];
  const latestCycle = selfInterrogation?.latestCycle ?? null;
  const memory = selfInterrogation?.learningMemory ?? null;
  const exceptionalCount =
    pendingEscalations.length + criticalIncidents.length + (serverKsTripped ? 1 : 0);

  // Interactive read-only withdrawal stress simulation
  const simWithdrawUsd = safeWithdrawableUsd * (simPct / 100);
  const simWithdrawUgx =
    impliedFxRate > 0 ? simWithdrawUsd * impliedFxRate : safeWithdrawableUgx * (simPct / 100);
  const simPostEquityUsd = Math.max(0, safeEquityUsd - simWithdrawUsd);
  const simPostEquityUgx = Math.max(0, safeEquityUgx - simWithdrawUgx);
  const simPostReservePct =
    safeEquityUsd > 0 ? clampPct((simPostEquityUsd / safeEquityUsd) * 100) : 0;
  const simPostDeltaInitialUsd = simPostEquityUsd - safeInitialUsd;
  const simBreachesFloor = safeEquityUsd > 0 && simPostEquityUsd < reserveFloorUsd - 0.01;
  const simHeadroomAboveFloorUsd = simPostEquityUsd - reserveFloorUsd;

  const filteredFindings = useMemo(() => {
    const items = latestCycle?.findings ?? [];
    if (findingFilter === 'ALL') return items;
    if (findingFilter === 'RESOLVED') {
      return items.filter(
        (f) => f.resolutionStatus === 'AUTO_RESOLVED' || f.resolutionStatus === 'VERIFIED_IMPROVED'
      );
    }
    if (findingFilter === 'ACTIVE') {
      return items.filter((f) => f.resolutionStatus === 'MONITORING');
    }
    return items.filter(
      (f) =>
        f.resolutionStatus === 'ESCALATED_TO_OWNER' ||
        f.resolutionStatus === 'DENIED_BY_BOUNDARY'
    );
  }, [latestCycle?.findings, findingFilter]);

  const formatMoney = (usd: number, ugx: number, signed = false) => {
    const primaryUsd = signed ? formatSignedUsd(usd) : formatUsd(usd);
    const primaryUgx = signed ? formatSignedUgx(ugx) : formatUgx(ugx);
    if (currencyMode === 'USD') {
      return { primary: primaryUsd, secondary: null as string | null };
    }
    if (currencyMode === 'UGX') {
      return { primary: primaryUgx, secondary: null as string | null };
    }
    return { primary: primaryUsd, secondary: primaryUgx };
  };

  const equityMoney = formatMoney(safeEquityUsd, safeEquityUgx);
  const profitMoney = formatMoney(netProfitUsd, netProfitUgx, true);
  const withdrawMoney = formatMoney(safeWithdrawableUsd, safeWithdrawableUgx);
  const reserveMoney = formatMoney(reserveFloorUsd, reserveFloorUgx);
  const committedMoney = formatMoney(
    committedAboveFloorUsd,
    impliedFxRate > 0 ? committedAboveFloorUsd * impliedFxRate : 0
  );
  const simPayoutMoney = formatMoney(simWithdrawUsd, simWithdrawUgx);
  const simPostMoney = formatMoney(simPostEquityUsd, simPostEquityUgx);

  const handleCopySnapshot = async () => {
    const lines = [
      'ATLAS — Owner Capital & Outcome Snapshot',
      `Verified Capital: ${formatUsd(safeEquityUsd)} (${formatUgx(safeEquityUgx)}) · ${safeCompleteness.toFixed(1)}% verified`,
      `Net Profit: ${formatSignedUsd(netProfitUsd)} (${formatSignedPct(returnPct)})`,
      `Daily Performance: ${formatSignedUsd(dailyPnlUsd)} (${formatSignedPct(dailyYieldPct)}) · ${openPositionsCount} open pos`,
      `Available Withdrawals: ${formatUsd(safeWithdrawableUsd)} (${formatUgx(safeWithdrawableUgx)}) · 30% reserve floor ${formatUsd(reserveFloorUsd)}`,
      `Capital Protection: ${serverKsTripped ? 'HALTED LOCK' : 'PROTECTED'} · ${passedGates}/${totalGates} gates · ${survivalState}`,
      `Exceptional Alerts: ${exceptionalCount}`,
      'Execution Hard-Lock: ATLAS_LIVE_TRADING_ENABLED=false',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSnapshot(true);
      setTimeout(() => setCopiedSnapshot(false), 1800);
    } catch {
      setCopiedSnapshot(false);
    }
  };

  const handleTriggerInterrogation = () => {
    if (!isAuthenticated) {
      onOpenAuth();
      return;
    }
    void onRunInterrogationCycle();
  };

  const findingsTotal = latestCycle?.findings.length ?? 0;
  const resolvedFindingsCount =
    latestCycle?.findings.filter(
      (f) => f.resolutionStatus === 'AUTO_RESOLVED' || f.resolutionStatus === 'VERIFIED_IMPROVED'
    ).length ?? 0;
  const activeFindingsCount =
    latestCycle?.findings.filter((f) => f.resolutionStatus === 'MONITORING').length ?? 0;
  const escalatedFindingsCount =
    latestCycle?.findings.filter(
      (f) =>
        f.resolutionStatus === 'ESCALATED_TO_OWNER' ||
        f.resolutionStatus === 'DENIED_BY_BOUNDARY'
    ).length ?? 0;

  return (
    <section
      aria-label="Owner Capital and Outcome Command"
      className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 sm:p-5 space-y-4 shadow-[0_14px_34px_-22px_rgba(0,0,0,0.65)]"
    >
      {/* Institutional Header Command Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 border-b border-[var(--border-subtle)] pb-3.5">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg border border-[var(--brand-gold)]/35 bg-[var(--brand-gold)]/10 flex items-center justify-center shrink-0 mt-0.5">
            <Landmark className="w-4 h-4 text-[var(--brand-gold)]" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="font-display text-[15px] sm:text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)] leading-tight">
                Owner Capital &amp; Outcome Command
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
                title="Inspect hard-lock enforcement and survival gates"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] font-semibold transition-colors ${
                  serverKsTripped
                    ? 'border-[var(--status-red)]/50 bg-[var(--status-red)]/10 text-[var(--status-red)] hover:bg-[var(--status-red)]/20'
                    : 'border-[var(--status-green)]/35 bg-[var(--status-green)]/10 text-[var(--status-green)] hover:bg-[var(--status-green)]/20'
                }`}
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
              <span>
                Verified equity, net returns, withdrawable cash, Risk Guardian gates &amp; owner escalations.
              </span>
              {impliedFxRate > 0 && (
                <span className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                  Implied FX: 1 USD = {Math.round(impliedFxRate).toLocaleString()} UGX
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Working Command Action Strip */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Live Currency Display Switcher */}
          <div
            role="group"
            aria-label="Currency display mode"
            className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-0.5 font-mono text-[11px]"
          >
            {(['DUAL', 'USD', 'UGX'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={currencyMode === mode}
                onClick={() => setCurrencyMode(mode)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  currencyMode === mode
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowSimulator((prev) => !prev)}
            aria-expanded={showSimulator}
            className={`px-2.5 py-1.5 rounded-lg border font-mono text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              showSimulator
                ? 'border-[var(--accent-cyan)]/60 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span>Simulate Payout</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopySnapshot()}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] font-mono text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedSnapshot ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
                <span className="text-[var(--status-green)]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Copy Brief</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={interrogationBusy}
            onClick={handleTriggerInterrogation}
            className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/12 hover:bg-[var(--accent-cyan)]/20 text-[var(--accent-cyan)] font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${interrogationBusy ? 'animate-spin' : ''}`} />
            <span>{interrogationBusy ? 'Interrogating...' : 'Run Self-Interrogation'}</span>
          </button>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-blue)] text-[var(--text-primary)] font-mono text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <span>Treasury</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* 6 Primary Owner Outcome Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 tabular-nums">
        {/* 1. Verified Capital */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)] hover:bg-[var(--bg-elevated)] p-3.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-md border border-[var(--brand-gold)]/30 bg-[var(--brand-gold)]/10 flex items-center justify-center shrink-0">
                <Landmark className="w-3.5 h-3.5 text-[var(--brand-gold)]" />
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
                Verified Capital
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0" />
          </div>

          <div className="space-y-0.5 min-w-0">
            <div className="font-mono text-[21px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-tight truncate">
              {equityMoney.primary}
            </div>
            {equityMoney.secondary && (
              <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                {equityMoney.secondary}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
              <rect x="0" y="0" width="100" height="4" className="fill-slate-300/60 dark:fill-slate-800" />
              <rect
                x="0"
                y="0"
                width={safeCompleteness}
                height="4"
                className={
                  safeCompleteness >= 98
                    ? 'fill-emerald-500'
                    : safeCompleteness >= 80
                      ? 'fill-amber-500'
                      : 'fill-rose-500'
                }
              />
            </svg>
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <span>{safeCompleteness.toFixed(1)}% ledger verified</span>
              <span>Base {formatUsd(safeInitialUsd, 0)}</span>
            </div>
          </div>
        </button>

        {/* 2. Net Profit */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)] hover:bg-[var(--bg-elevated)] p-3.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
                  netProfitUsd >= 0
                    ? 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                    : 'border-[var(--status-red)]/30 bg-[var(--status-red)]/10 text-[var(--status-red)]'
                }`}
              >
                {netProfitUsd >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
                Net Profit
              </span>
            </div>
            <span
              className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                returnPct >= 0
                  ? 'border-[var(--status-green)]/35 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                  : 'border-[var(--status-red)]/35 bg-[var(--status-red)]/10 text-[var(--status-red)]'
              }`}
            >
              {formatSignedPct(returnPct)}
            </span>
          </div>

          <div className="space-y-0.5 min-w-0">
            <div
              className={`font-mono text-[21px] font-semibold tracking-[-0.02em] leading-tight truncate ${
                netProfitUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {profitMoney.primary}
            </div>
            {profitMoney.secondary && (
              <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                {profitMoney.secondary}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
              <rect x="0" y="0" width="100" height="4" className="fill-slate-300/60 dark:fill-slate-800" />
              <rect
                x="0"
                y="0"
                width={principalRatioPct}
                height="4"
                className={netProfitUsd >= 0 ? 'fill-emerald-500' : 'fill-rose-500'}
              />
            </svg>
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <span>Equity / Principal</span>
              <span>{safeInitialUsd > 0 ? `${((safeEquityUsd / safeInitialUsd) * 100).toFixed(1)}%` : '—'}</span>
            </div>
          </div>
        </button>

        {/* 3. Portfolio Performance */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('EXECUTION_DESK')}
          className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)] hover:bg-[var(--bg-elevated)] p-3.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-md border border-[var(--accent-blue)]/30 bg-[var(--accent-blue)]/10 flex items-center justify-center shrink-0">
                <Activity className="w-3.5 h-3.5 text-[var(--accent-blue)]" />
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
                Portfolio Performance
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0" />
          </div>

          <div className="space-y-0.5 min-w-0">
            <div
              className={`font-mono text-[21px] font-semibold tracking-[-0.02em] leading-tight ${
                returnPct >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {formatSignedPct(returnPct)}
            </div>
            <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
              Today{' '}
              <span className={dailyPnlUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'}>
                {currencyMode === 'UGX'
                  ? formatSignedUgx(dailyPnlUgx)
                  : formatSignedUsd(dailyPnlUsd)}
              </span>{' '}
              ({formatSignedPct(dailyYieldPct)})
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)] font-mono text-[10px]">
            <span className="text-[var(--text-muted)]">{openPositionsCount} Open Pos</span>
            <span className="text-[var(--accent-cyan)] font-medium truncate max-w-[60%]">
              {annualObjectiveStatus}
            </span>
          </div>
        </button>

        {/* 4. Available Withdrawals */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="group min-w-0 rounded-[10px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)] hover:bg-[var(--bg-elevated)] p-3.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-6 h-6 rounded-md border border-[var(--accent-cyan)]/30 bg-[var(--accent-cyan)]/10 flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5 text-[var(--accent-cyan)]" />
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
                Available Withdrawals
              </span>
            </div>
            <span className="font-mono text-[10px] text-[var(--accent-cyan)] font-semibold shrink-0">
              {withdrawableSharePct.toFixed(1)}%
            </span>
          </div>

          <div className="space-y-0.5 min-w-0">
            <div className="font-mono text-[21px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] leading-tight truncate">
              {withdrawMoney.primary}
            </div>
            {withdrawMoney.secondary && (
              <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                {withdrawMoney.secondary}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
              <rect x="0" y="0" width="100" height="4" className="fill-slate-300/60 dark:fill-slate-800" />
              <rect x="0" y="0" width={withdrawableSharePct} height="4" className="fill-cyan-400" />
            </svg>
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <span>30% reserve floor enforced</span>
              <span>Floor {formatUsd(reserveFloorUsd, 0)}</span>
            </div>
          </div>
        </button>

        {/* 5. Capital Protection */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
          className={`group min-w-0 rounded-[10px] border p-3.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 transition-colors ${
            serverKsTripped
              ? 'atlas-critical-node bg-[var(--status-red)]/6'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
                  serverKsTripped
                    ? 'border-[var(--status-red)]/40 bg-[var(--status-red)]/15 text-[var(--status-red)]'
                    : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                }`}
              >
                {serverKsTripped ? (
                  <ShieldAlert className="w-3.5 h-3.5" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
                Capital Protection
              </span>
            </div>
            <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
              {passedGates}/{totalGates} Gates
            </span>
          </div>

          <div className="space-y-0.5 min-w-0">
            <div
              className={`font-mono text-[21px] font-semibold tracking-[-0.02em] leading-tight ${
                serverKsTripped ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
              }`}
            >
              {serverKsTripped ? 'HALTED LOCK' : 'PROTECTED'}
            </div>
            <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
              Survival State: {survivalState}
            </div>
          </div>

          <div className="space-y-1">
            {totalGates > 0 && totalGates <= 16 ? (
              <svg viewBox={`0 0 ${totalGates * 12} 4`} className="w-full h-1.5">
                {Array.from({ length: totalGates }).map((_, idx) => (
                  <rect
                    key={idx}
                    x={idx * 12}
                    y="0"
                    width="9.5"
                    height="4"
                    rx="1"
                    className={
                      idx < passedGates
                        ? serverKsTripped
                          ? 'fill-amber-500'
                          : 'fill-emerald-500'
                        : 'fill-slate-300/70 dark:fill-slate-800'
                    }
                  />
                ))}
              </svg>
            ) : (
              <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="w-full h-1.5 rounded-full overflow-hidden">
                <rect x="0" y="0" width="100" height="4" className="fill-slate-300/60 dark:fill-slate-800" />
                <rect
                  x="0"
                  y="0"
                  width={gatesRatioPct}
                  height="4"
                  className={serverKsTripped ? 'fill-amber-500' : 'fill-emerald-500'}
                />
              </svg>
            )}
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <span>Risk Guardian Exclusive</span>
              <span>{gatesRatioPct.toFixed(0)}% pass</span>
            </div>
          </div>
        </button>

        {/* 6. Exceptional Alerts */}
        <button
          type="button"
          onClick={() =>
            criticalIncidents.length > 0
              ? onNavigateTab?.('ALERT_CONSOLE')
              : onNavigateTab?.('AI_INTELLIGENCE', 'SUPERVISORY_AACI')
          }
          className={`group min-w-0 rounded-[10px] border p-3.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 transition-colors ${
            exceptionalCount > 0
              ? 'atlas-critical-node bg-[var(--status-red)]/6'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
                  exceptionalCount > 0
                    ? 'border-[var(--status-red)]/40 bg-[var(--status-red)]/15 text-[var(--status-red)]'
                    : 'border-[var(--status-green)]/30 bg-[var(--status-green)]/10 text-[var(--status-green)]'
                }`}
              >
                {exceptionalCount > 0 ? (
                  <ShieldAlert className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] truncate">
                Exceptional Alerts
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0" />
          </div>

          <div className="space-y-0.5 min-w-0">
            <div
              className={`font-mono text-[21px] font-semibold tracking-[-0.02em] leading-tight ${
                exceptionalCount > 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
              }`}
            >
              {exceptionalCount > 0 ? `${exceptionalCount} Escalated` : '0 Owner Actions'}
            </div>
            <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
              {exceptionalCount > 0
                ? 'Owner review required'
                : 'All internal issues auto-handled'}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-muted)]">
            <span>{pendingEscalations.length} Escalations</span>
            <span>{criticalIncidents.length} Critical Incidents</span>
          </div>
        </button>
      </div>

      {/* Capital Structure & Reserve Floor Allocation Visualizer */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.06em] font-semibold text-[var(--text-primary)]">
              Capital Allocation &amp; 30% Reserve Floor
            </span>
          </div>
          <div className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
            Buffer above floor:{' '}
            <span className="text-[var(--accent-cyan)] font-semibold">
              {currencyMode === 'UGX'
                ? formatUgx(excessBufferOverFloorUsd * (impliedFxRate || 1))
                : formatUsd(excessBufferOverFloorUsd)}
            </span>
          </div>
        </div>

        {/* Stacked SVG Allocation Bar */}
        <svg viewBox="0 0 100 6" preserveAspectRatio="none" className="w-full h-2.5 rounded-md overflow-hidden">
          <rect x="0" y="0" width="100" height="6" className="fill-slate-300/50 dark:fill-slate-900" />
          {/* Withdrawable Cash */}
          <rect x="0" y="0" width={withdrawableSharePct} height="6" className="fill-cyan-400" />
          {/* Locked / Deployed Above Floor */}
          <rect
            x={withdrawableSharePct}
            y="0"
            width={committedSharePct}
            height="6"
            className="fill-blue-500"
          />
          {/* 30% Protected Reserve Floor */}
          <rect
            x={withdrawableSharePct + committedSharePct}
            y="0"
            width={reserveSharePct}
            height="6"
            className="fill-amber-500/90"
          />
          {/* Divider line at 70% (marking start of 30% reserve floor) */}
          <line x1="70" y1="0" x2="70" y2="6" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.45" />
        </svg>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] font-mono tabular-nums">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-sm bg-cyan-400 shrink-0" />
              <span>Withdrawable</span>
            </span>
            <span className="text-[var(--text-primary)] font-semibold truncate">
              {withdrawMoney.primary}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 shrink-0" />
              <span>Committed / Held</span>
            </span>
            <span className="text-[var(--text-primary)] font-semibold truncate">
              {committedMoney.primary}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2">
            <span className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 shrink-0" />
              <span>30% Reserve Floor</span>
            </span>
            <span className="text-[var(--text-primary)] font-semibold truncate">
              {reserveMoney.primary}
            </span>
          </div>
        </div>
      </div>

      {/* Collapsible Interactive Read-Only Withdrawal Stress Simulator */}
      {showSimulator && (
        <div className="rounded-[10px] border border-[var(--accent-cyan)]/35 bg-[var(--bg-shell)] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[var(--accent-cyan)] shrink-0" />
              <div>
                <h3 className="font-mono text-[12px] font-semibold text-[var(--text-primary)]">
                  Withdrawal Impact Pre-Flight Simulator
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Read-only math from your live equity and 30% reserve floor. No transaction is submitted.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              {[0, 25, 50, 75, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSimPct(preset)}
                  className={`px-2 py-1 rounded border transition-colors ${
                    simPct === preset
                      ? 'border-[var(--accent-cyan)] bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset === 100 ? 'MAX' : `${preset}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              <span>Simulate withdrawing {simPct}% of available balance</span>
              <span className="text-[var(--accent-cyan)] font-semibold">{simPayoutMoney.primary}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={simPct}
              onChange={(e) => setSimPct(Number(e.target.value))}
              aria-label="Percentage of available withdrawal to simulate"
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono tabular-nums">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 space-y-0.5">
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                Simulated Payout
              </div>
              <div className="text-[15px] font-semibold text-[var(--accent-cyan)] truncate">
                {simPayoutMoney.primary}
              </div>
              {simPayoutMoney.secondary && (
                <div className="text-[10px] text-[var(--text-secondary)] truncate">
                  {simPayoutMoney.secondary}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 space-y-0.5">
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                Post-Withdrawal Equity
              </div>
              <div className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                {simPostMoney.primary}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">
                {simPostReservePct.toFixed(1)}% of current equity
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 space-y-0.5">
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                Reserve Floor Check
              </div>
              <div
                className={`text-[15px] font-semibold ${
                  simBreachesFloor ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
                }`}
              >
                {simBreachesFloor ? 'BELOW 30% FLOOR' : 'COMPLIANT'}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)] truncate">
                {simHeadroomAboveFloorUsd >= 0 ? '+' : ''}
                {formatUsd(simHeadroomAboveFloorUsd, 0)} vs floor
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 space-y-0.5">
              <div className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-muted)]">
                vs Initial Capital
              </div>
              <div
                className={`text-[15px] font-semibold truncate ${
                  simPostDeltaInitialUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'
                }`}
              >
                {formatSignedUsd(simPostDeltaInitialUsd, 0)}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">
                Principal {formatUsd(safeInitialUsd, 0)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <svg viewBox="0 0 100 5" preserveAspectRatio="none" className="flex-1 min-w-[160px] h-2 rounded-full overflow-hidden">
              <rect x="0" y="0" width="100" height="5" className="fill-slate-300/60 dark:fill-slate-800" />
              <rect
                x="0"
                y="0"
                width={simPostReservePct}
                height="5"
                className={simBreachesFloor ? 'fill-rose-500' : 'fill-emerald-500'}
              />
              <line x1="30" y1="0" x2="30" y2="5" stroke="#f59e0b" strokeWidth="1" />
            </svg>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)] text-[var(--text-primary)] font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Open Treasury to Submit</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Owner Intervention Queue (Shown strictly when escalations or critical incidents exist) */}
      {(pendingEscalations.length > 0 || criticalIncidents.length > 0) && (
        <div className="atlas-critical-node rounded-[10px] bg-[var(--status-red)]/6 p-3.5 sm:p-4 space-y-2.5 text-xs font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--status-red)] font-semibold">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                OWNER INTERVENTION QUEUE ({pendingEscalations.length + criticalIncidents.length})
              </span>
            </span>
            <span className="text-[10px] font-normal text-[var(--text-secondary)]">
              Routine anomalies are self-resolved internally
            </span>
          </div>

          {pendingEscalations.map((esc) => (
            <div
              key={esc.escalationId}
              className="pt-2.5 border-t border-[var(--status-red)]/20 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5 min-w-[220px] flex-1">
                <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--status-red)]/15 text-[var(--status-red)] text-[10px]">
                    {esc.severity}
                  </span>
                  <span>{esc.title}</span>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {esc.reason} · Action: {esc.recommendedOwnerAction}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {esc.status === 'PENDING_OWNER' && (
                  <button
                    type="button"
                    disabled={interrogationBusy}
                    onClick={() => void onResolveEscalation(esc.escalationId, 'ACKNOWLEDGE')}
                    className="px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--accent-blue)] text-[11px] font-medium whitespace-nowrap"
                  >
                    Acknowledge
                  </button>
                )}
                <button
                  type="button"
                  disabled={interrogationBusy}
                  onClick={() =>
                    void onResolveEscalation(
                      esc.escalationId,
                      'RESOLVE',
                      'Owner reviewed and resolved escalation from Command Centre'
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[var(--status-green)]/15 border border-[var(--status-green)]/40 text-[var(--status-green)] text-[11px] font-semibold whitespace-nowrap"
                >
                  Mark Resolved
                </button>
              </div>
            </div>
          ))}

          {criticalIncidents.slice(0, 3).map((inc) => (
            <div
              key={inc.id}
              className="pt-2.5 border-t border-[var(--status-red)]/20 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5 min-w-[220px] flex-1">
                <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--status-red)]/15 text-[var(--status-red)] text-[10px]">
                    CRITICAL
                  </span>
                  <span>{inc.title}</span>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {inc.plane} · {inc.message}
                </div>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('ALERT_CONSOLE')}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <span>Investigate</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Autonomous Self-Interrogation Engine Console */}
      <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <span className="w-7 h-7 rounded-md border border-[var(--accent-blue)]/30 bg-[var(--accent-blue)]/10 flex items-center justify-center shrink-0 mt-0.5">
              <Brain className="w-4 h-4 text-[var(--accent-blue)]" />
            </span>
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h3 className="font-mono text-[12px] font-semibold text-[var(--text-primary)]">
                  Autonomous Self-Interrogation Engine
                </h3>
                {latestCycle && (
                  <span className="font-mono text-[10px] text-[var(--accent-cyan)] tabular-nums">
                    {latestCycle.overallConfidencePct}% confidence
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                {latestCycle
                  ? latestCycle.ownerSummaryHeadline
                  : 'Continuously verifying capital integrity, risk gates, broker sync & calibration internally.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums shrink-0">
            <div className="text-right">
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Cycles</div>
              <div className="font-semibold text-[var(--text-primary)]">{memory?.totalCycles ?? 0}</div>
            </div>
            <div className="w-px h-6 bg-[var(--border-subtle)]" />
            <div className="text-right">
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Auto-Resolved</div>
              <div className="font-semibold text-[var(--status-green)]">
                {memory?.totalAutoResolutions ?? 0}
              </div>
            </div>
            <div className="w-px h-6 bg-[var(--border-subtle)]" />
            <div className="text-right">
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Verified</div>
              <div className="font-semibold text-[var(--accent-cyan)]">
                {memory?.totalVerifiedImprovements ?? 0}
              </div>
            </div>
            <div className="w-px h-6 bg-[var(--border-subtle)] hidden sm:block" />
            <div className="text-right hidden sm:block">
              <div className="text-[10px] text-[var(--text-muted)] uppercase">Last Run</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {formatTimestampShort(selfInterrogation?.lastCycleAtUtc ?? latestCycle?.executedAtUtc)}
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Findings Filter & Expandable Inspection Rows */}
        {findingsTotal > 0 ? (
          <div className="space-y-2 pt-2.5 border-t border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                {(
                  [
                    { id: 'ALL', label: `All (${findingsTotal})` },
                    { id: 'RESOLVED', label: `Resolved (${resolvedFindingsCount})` },
                    { id: 'ACTIVE', label: `Monitoring (${activeFindingsCount})` },
                    { id: 'ESCALATED', label: `Escalated (${escalatedFindingsCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFindingFilter(tab.id)}
                    className={`px-2 py-1 rounded border transition-colors ${
                      findingFilter === tab.id
                        ? 'border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] font-semibold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                Click any probe to inspect evidence &amp; lesson
              </span>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="text-[11px] font-mono text-[var(--text-muted)] py-2">
                No probes match the selected filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {filteredFindings.slice(0, 8).map((f) => {
                  const isExpanded = expandedProbeId === f.probeId;
                  const statusTone =
                    f.resolutionStatus === 'ESCALATED_TO_OWNER' ||
                    f.resolutionStatus === 'DENIED_BY_BOUNDARY'
                      ? 'text-[var(--status-red)]'
                      : f.resolutionStatus === 'MONITORING'
                        ? 'text-[var(--status-amber)]'
                        : 'text-[var(--status-green)]';
                  return (
                    <div
                      key={f.probeId}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedProbeId(isExpanded ? null : f.probeId)}
                        className="w-full px-3 py-2 text-left flex items-start justify-between gap-2 hover:bg-[var(--bg-elevated)] transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              [{f.category}]
                            </span>
                            <span className={`font-semibold ${statusTone}`}>
                              {f.resolutionStatus}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                            {f.verificationSummary}
                          </div>
                        </div>
                        <span className="text-[var(--text-muted)] shrink-0 mt-0.5">
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="px-3 pb-3 pt-1.5 border-t border-[var(--border-subtle)] space-y-1.5 font-mono text-[10px] text-[var(--text-secondary)]">
                          <div>
                            <span className="text-[var(--text-muted)]">Question: </span>
                            <span className="text-[var(--text-primary)]">{f.internalQuestion}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span>
                              <span className="text-[var(--text-muted)]">Shift: </span>
                              {f.beforeMetric} → <span className="text-[var(--accent-cyan)]">{f.afterMetric}</span>
                            </span>
                            <span>
                              <span className="text-[var(--text-muted)]">Conf: </span>
                              {f.confidencePct}%
                            </span>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">Action: </span>
                            {f.executedAction}
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">Lesson: </span>
                            <span className="text-[var(--text-primary)]">{f.learningLesson}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-subtle)]">
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              No interrogation cycle executed in this session yet. Run a cycle to probe capital integrity, risk gates, and drift.
            </span>
            <button
              type="button"
              disabled={interrogationBusy}
              onClick={handleTriggerInterrogation}
              className="px-2.5 py-1 rounded-lg border border-[var(--accent-cyan)]/40 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] font-mono text-[10px] font-semibold hover:bg-[var(--accent-cyan)]/20 disabled:opacity-50 whitespace-nowrap"
            >
              {isAuthenticated ? 'Run First Cycle' : 'Sign In & Run Cycle'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
