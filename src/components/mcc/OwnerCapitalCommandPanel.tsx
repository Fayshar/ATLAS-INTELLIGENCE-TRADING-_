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
  ArrowRight,
  ArrowUpRight,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { SegmentedMeterBar } from './SegmentedMeterBar';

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
  compact?: boolean;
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

function formatStatusLabel(raw: string): string {
  return raw.replace(/_/g, ' ');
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
  compact = false,
}) => {
  const [currencyMode, setCurrencyMode] = useState<CurrencyDisplayMode>('DUAL');
  const [copiedSnapshot, setCopiedSnapshot] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [simPct, setSimPct] = useState(25);
  const [findingFilter, setFindingFilter] = useState<FindingFilter>('ALL');
  const [expandedProbeId, setExpandedProbeId] = useState<string | null>(null);
  const [interrogationOpen, setInterrogationOpen] = useState(false);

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
  const reserveSharePct =
    safeEquityUsd > 0 ? clampPct(100 - withdrawableSharePct - committedSharePct) : 0;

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
    setInterrogationOpen(true);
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
      className={`atlas-executive-surface rounded-xl ${
        compact ? 'p-3.5 sm:p-4 space-y-3.5' : 'p-4 sm:p-6 space-y-5'
      }`}
    >
      {/* Executive Header Masthead */}
      <div className={`flex flex-col gap-3 border-b border-[var(--border-subtle)] ${compact ? 'pb-3' : 'pb-4'}`}>
        <div className="flex flex-col 2xl:flex-row 2xl:items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono text-[var(--text-muted)]">
              <span className="text-[var(--brand-gold)] font-semibold tracking-[0.04em]">
                Executive Treasury
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
                title="Inspect hard-lock enforcement and survival gates"
                className={`inline-flex items-center gap-1 transition-colors hover:underline break-all text-left ${
                  serverKsTripped ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
                }`}
              >
                <Lock className="w-3 h-3 shrink-0" />
                <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
              </button>
              {impliedFxRate > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums whitespace-nowrap">
                    1 USD = {Math.round(impliedFxRate).toLocaleString()} UGX
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-[20px] sm:text-[23px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-tight">
              Owner Capital &amp; Outcome Command
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
              Verified equity, net returns, withdrawable cash, Risk Guardian gates, and owner escalations at a glance.
            </p>
          </div>

          {/* Unified Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Currency display mode"
              className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] p-0.5 font-mono text-[11px] h-9"
            >
              {(['DUAL', 'USD', 'UGX'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={currencyMode === mode}
                  onClick={() => setCurrencyMode(mode)}
                  className={`px-2.5 h-full rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    currencyMode === mode
                      ? 'bg-[var(--bg-panel)] text-[var(--text-primary)] font-semibold shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
              className={`h-9 px-3 rounded-lg border font-mono text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                showSimulator
                  ? 'border-[var(--accent-cyan)]/50 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span>Simulate Payout</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopySnapshot()}
              className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] font-mono text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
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
              className="h-9 px-3.5 rounded-lg border border-[var(--accent-cyan)]/40 bg-[var(--accent-cyan)]/10 hover:bg-[var(--accent-cyan)]/18 text-[var(--accent-cyan)] font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${interrogationBusy ? 'animate-spin' : ''}`} />
              <span>{interrogationBusy ? 'Interrogating...' : 'Run Self-Interrogation'}</span>
            </button>

            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)]/50 text-[var(--text-primary)] font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Treasury</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 6 Primary Owner Outcome Tiles — Open Typography & Complete Word Fit */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 tabular-nums ${
          compact ? 'xl:grid-cols-3 2xl:grid-cols-6 gap-2.5' : 'xl:grid-cols-3 gap-3.5'
        }`}
      >
        {/* 1. Verified Capital */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)]/80 hover:bg-[var(--bg-elevated)] p-4 sm:p-5 text-left flex flex-col justify-between gap-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Verified Capital
            </span>
            <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--brand-gold)] transition-colors shrink-0 mt-0.5" />
          </div>

          <div className="space-y-1 min-w-0">
            <div className="font-mono text-[clamp(1.12rem,1.55vw,1.4rem)] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-snug break-words">
              {equityMoney.primary}
            </div>
            {equityMoney.secondary && (
              <div className="font-mono text-[11.5px] text-[var(--text-secondary)] leading-snug break-words">
                {equityMoney.secondary}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <SegmentedMeterBar
              value={safeCompleteness}
              segments={10}
              label="Ledger verification completeness"
              fill={
                safeCompleteness >= 98
                  ? 'var(--brand-gold)'
                  : safeCompleteness >= 80
                    ? 'var(--status-amber-fill)'
                    : 'var(--status-red-fill)'
              }
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
              <span>{safeCompleteness.toFixed(1)}% ledger verified</span>
              <span>Base {formatUsd(safeInitialUsd, 0)}</span>
            </div>
          </div>
        </button>

        {/* 2. Net Profit */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)]/80 hover:bg-[var(--bg-elevated)] p-4 sm:p-5 text-left flex flex-col justify-between gap-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Net Profit
            </span>
            <span
              className={`font-mono text-[11px] font-semibold leading-snug shrink-0 ${
                returnPct >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {formatSignedPct(returnPct)}
            </span>
          </div>

          <div className="space-y-1 min-w-0">
            <div
              className={`font-mono text-[clamp(1.12rem,1.55vw,1.4rem)] font-semibold tracking-[-0.025em] leading-snug break-words ${
                netProfitUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {profitMoney.primary}
            </div>
            {profitMoney.secondary && (
              <div className="font-mono text-[11.5px] text-[var(--text-secondary)] leading-snug break-words">
                {profitMoney.secondary}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <SegmentedMeterBar
              value={principalRatioPct}
              segments={10}
              label="Equity to principal ratio"
              fill={netProfitUsd >= 0 ? 'var(--status-green-fill)' : 'var(--status-red-fill)'}
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
              <span>Equity / Principal</span>
              <span>{safeInitialUsd > 0 ? `${((safeEquityUsd / safeInitialUsd) * 100).toFixed(1)}%` : '—'}</span>
            </div>
          </div>
        </button>

        {/* 3. Portfolio Performance */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('EXECUTION_DESK')}
          className="group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)]/80 hover:bg-[var(--bg-elevated)] p-4 sm:p-5 text-left flex flex-col justify-between gap-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Portfolio Performance
            </span>
            <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0 mt-0.5" />
          </div>

          <div className="space-y-1 min-w-0">
            <div
              className={`font-mono text-[clamp(1.12rem,1.55vw,1.4rem)] font-semibold tracking-[-0.025em] leading-snug break-words ${
                returnPct >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {formatSignedPct(returnPct)}
            </div>
            <div className="font-mono text-[11.5px] text-[var(--text-secondary)] leading-snug break-words">
              Today{' '}
              <span className={dailyPnlUsd >= 0 ? 'text-[var(--status-green)] font-medium' : 'text-[var(--status-red)] font-medium'}>
                {currencyMode === 'UGX'
                  ? formatSignedUgx(dailyPnlUgx)
                  : formatSignedUsd(dailyPnlUsd)}
              </span>{' '}
              ({formatSignedPct(dailyYieldPct)})
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2 border-t border-[var(--border-subtle)] font-mono text-[10.5px]">
            <span className="text-[var(--text-muted)] whitespace-nowrap">{openPositionsCount} Open Positions</span>
            <span className="text-[var(--accent-cyan)] font-medium leading-snug break-words">
              {formatStatusLabel(annualObjectiveStatus)}
            </span>
          </div>
        </button>

        {/* 4. Available Withdrawals */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
          className="group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)]/80 hover:bg-[var(--bg-elevated)] p-4 sm:p-5 text-left flex flex-col justify-between gap-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Available Withdrawals
            </span>
            <span className="font-mono text-[11px] text-[var(--accent-cyan)] font-semibold leading-snug shrink-0">
              {withdrawableSharePct.toFixed(1)}%
            </span>
          </div>

          <div className="space-y-1 min-w-0">
            <div className="font-mono text-[clamp(1.12rem,1.55vw,1.4rem)] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-snug break-words">
              {withdrawMoney.primary}
            </div>
            {withdrawMoney.secondary && (
              <div className="font-mono text-[11.5px] text-[var(--text-secondary)] leading-snug break-words">
                {withdrawMoney.secondary}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <SegmentedMeterBar
              value={withdrawableSharePct}
              segments={10}
              label="Withdrawable share of equity"
              fill="var(--status-cyan-fill)"
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
              <span>30% reserve floor enforced</span>
              <span>Floor {formatUsd(reserveFloorUsd, 0)}</span>
            </div>
          </div>
        </button>

        {/* 5. Capital Protection */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
          className={`group min-w-0 rounded-xl border p-4 sm:p-5 text-left flex flex-col justify-between gap-4 transition-colors ${
            serverKsTripped
              ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)] hover:border-[var(--status-red)]/40'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)]/80 hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              {serverKsTripped ? (
                <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-red)] shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
              )}
              <span>Capital Protection</span>
            </span>
            <span className="font-mono text-[11px] text-[var(--text-muted)] leading-snug shrink-0">
              {passedGates}/{totalGates} Gates
            </span>
          </div>

          <div className="space-y-1 min-w-0">
            <div
              className={`font-mono text-[clamp(1.12rem,1.55vw,1.4rem)] font-semibold tracking-[-0.025em] leading-snug break-words ${
                serverKsTripped ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
              }`}
            >
              {serverKsTripped ? 'HALTED LOCK' : 'PROTECTED'}
            </div>
            <div className="font-mono text-[11.5px] text-[var(--text-secondary)] leading-snug break-words">
              Survival State: {formatStatusLabel(survivalState)}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <SegmentedMeterBar
              completed={passedGates}
              total={totalGates > 0 ? totalGates : 1}
              heightClass="h-1.5"
              label={`Risk gates passed: ${passedGates} of ${totalGates}`}
              fill={serverKsTripped ? 'var(--status-red-fill)' : 'var(--status-green-fill)'}
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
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
          className={`group min-w-0 rounded-xl border p-4 sm:p-5 text-left flex flex-col justify-between gap-4 transition-colors ${
            exceptionalCount > 0
              ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)] hover:border-[var(--status-red)]/40'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-shell)]/80 hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Exceptional Alerts
            </span>
            <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0 mt-0.5" />
          </div>

          <div className="space-y-1 min-w-0">
            <div
              className={`font-mono text-[clamp(1.12rem,1.55vw,1.4rem)] font-semibold tracking-[-0.025em] leading-snug break-words ${
                exceptionalCount > 0 ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
              }`}
            >
              {exceptionalCount > 0 ? `${exceptionalCount} Escalated` : '0 Owner Actions'}
            </div>
            <div className="font-mono text-[11.5px] text-[var(--text-secondary)] leading-snug break-words">
              {exceptionalCount > 0
                ? 'Owner review required'
                : 'All internal issues auto-handled'}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2 border-t border-[var(--border-subtle)] font-mono text-[10.5px] text-[var(--text-muted)]">
            <span>{pendingEscalations.length} Escalations</span>
            <span>{criticalIncidents.length} Critical Incidents</span>
          </div>
        </button>
      </div>

      {/* Capital Structure & Reserve Floor Allocation Visualizer */}
      <div className="pt-5 border-t border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
            Capital Allocation &amp; 30% Reserve Floor
          </h3>
          <div className="font-mono text-[11.5px] text-[var(--text-secondary)] tabular-nums">
            Buffer above floor:{' '}
            <span className="text-[var(--accent-cyan)] font-semibold">
              {currencyMode === 'UGX'
                ? formatUgx(excessBufferOverFloorUsd * (impliedFxRate || 1))
                : formatUsd(excessBufferOverFloorUsd)}
            </span>
          </div>
        </div>

        <svg
          viewBox="0 0 100 5"
          preserveAspectRatio="none"
          className="w-full h-2.5 block"
          role="img"
          aria-label="Capital allocation split into withdrawable, committed, and 30% reserve floor segments"
        >
          {(() => {
            const totalTicks = 10;
            const unitW = 100 / totalTicks;
            const gap = 1.6;
            const tickW = unitW - gap;
            return Array.from({ length: totalTicks }).map((_, idx) => {
              const midPct = ((idx + 0.5) / totalTicks) * 100;
              const fill =
                safeEquityUsd <= 0
                  ? 'var(--status-track)'
                  : midPct <= withdrawableSharePct
                    ? 'var(--status-cyan-fill)'
                    : midPct <= withdrawableSharePct + committedSharePct
                      ? '#5b7fb8'
                      : 'var(--status-amber-fill)';
              return (
                <rect
                  key={idx}
                  x={idx * unitW + gap / 2}
                  y="0.7"
                  width={tickW}
                  height="3.6"
                  rx="0.6"
                  fill={fill}
                  fillOpacity={safeEquityUsd <= 0 ? 1 : 0.88}
                />
              );
            });
          })()}
          <line x1="70" y1="0" x2="70" y2="5" stroke="var(--text-primary)" strokeOpacity="0.45" strokeWidth="0.45" strokeDasharray="1 0.8" />
        </svg>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-0 sm:divide-x divide-[var(--border-subtle)] tabular-nums">
          <div className="sm:pr-5 space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
              <span className="w-2 h-2 rounded-full bg-cyan-500 dark:bg-cyan-400 shrink-0" />
              <span>Withdrawable</span>
              <span className="font-mono text-[10.5px] text-[var(--text-muted)] ml-auto">
                {withdrawableSharePct.toFixed(1)}%
              </span>
            </div>
            <div className="font-mono text-[14px] font-semibold text-[var(--text-primary)] leading-snug break-words">
              {withdrawMoney.primary}
            </div>
            {withdrawMoney.secondary && (
              <div className="font-mono text-[11px] text-[var(--text-muted)] leading-snug break-words">
                {withdrawMoney.secondary}
              </div>
            )}
          </div>

          <div className="sm:px-5 space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
              <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
              <span>Committed / Held</span>
              <span className="font-mono text-[10.5px] text-[var(--text-muted)] ml-auto">
                {committedSharePct.toFixed(1)}%
              </span>
            </div>
            <div className="font-mono text-[14px] font-semibold text-[var(--text-primary)] leading-snug break-words">
              {committedMoney.primary}
            </div>
            {committedMoney.secondary && (
              <div className="font-mono text-[11px] text-[var(--text-muted)] leading-snug break-words">
                {committedMoney.secondary}
              </div>
            )}
          </div>

          <div className="sm:pl-5 space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <span>30% Reserve Floor</span>
              <span className="font-mono text-[10.5px] text-[var(--text-muted)] ml-auto">
                {reserveSharePct.toFixed(1)}%
              </span>
            </div>
            <div className="font-mono text-[14px] font-semibold text-[var(--text-primary)] leading-snug break-words">
              {reserveMoney.primary}
            </div>
            {reserveMoney.secondary && (
              <div className="font-mono text-[11px] text-[var(--text-muted)] leading-snug break-words">
                {reserveMoney.secondary}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Interactive Read-Only Withdrawal Stress Simulator */}
      {showSimulator && (
        <div className="rounded-xl border border-[var(--accent-cyan)]/30 bg-[var(--bg-shell)]/90 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <h3 className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                Withdrawal Impact Pre-Flight Simulator
              </h3>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Read-only calculation from live equity and the 30% reserve floor. No transaction is submitted.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              {[0, 25, 50, 75, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSimPct(preset)}
                  className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                    simPct === preset
                      ? 'border-[var(--accent-cyan)]/55 bg-[var(--accent-cyan)]/12 text-[var(--accent-cyan)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset === 100 ? 'MAX' : `${preset}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11.5px] text-[var(--text-secondary)] tabular-nums">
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-1 min-w-0">
              <div className="text-[11px] font-sans text-[var(--text-muted)]">
                Simulated Payout
              </div>
              <div className="text-[15px] font-semibold text-[var(--accent-cyan)] leading-snug break-words">
                {simPayoutMoney.primary}
              </div>
              {simPayoutMoney.secondary && (
                <div className="text-[10.5px] text-[var(--text-secondary)] leading-snug break-words">
                  {simPayoutMoney.secondary}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-1 min-w-0">
              <div className="text-[11px] font-sans text-[var(--text-muted)]">
                Post-Withdrawal Equity
              </div>
              <div className="text-[15px] font-semibold text-[var(--text-primary)] leading-snug break-words">
                {simPostMoney.primary}
              </div>
              <div className="text-[10.5px] text-[var(--text-secondary)] leading-snug">
                {simPostReservePct.toFixed(1)}% of current equity
              </div>
            </div>

            <div
              className={`rounded-lg border p-3.5 space-y-1 min-w-0 ${
                simBreachesFloor
                  ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]'
              }`}
            >
              <div className="text-[11px] font-sans text-[var(--text-muted)]">
                Reserve Floor Check
              </div>
              <div
                className={`text-[15px] font-semibold leading-snug break-words ${
                  simBreachesFloor ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
                }`}
              >
                {simBreachesFloor ? 'Below 30% Floor' : 'Compliant'}
              </div>
              <div className="text-[10.5px] text-[var(--text-secondary)] leading-snug break-words">
                {simHeadroomAboveFloorUsd >= 0 ? '+' : ''}
                {formatUsd(simHeadroomAboveFloorUsd, 0)} vs floor
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3.5 space-y-1 min-w-0">
              <div className="text-[11px] font-sans text-[var(--text-muted)]">
                vs Initial Capital
              </div>
              <div
                className={`text-[15px] font-semibold leading-snug break-words ${
                  simPostDeltaInitialUsd >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-amber)]'
                }`}
              >
                {formatSignedUsd(simPostDeltaInitialUsd, 0)}
              </div>
              <div className="text-[10.5px] text-[var(--text-secondary)] leading-snug">
                Principal {formatUsd(safeInitialUsd, 0)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex-1 min-w-[160px]">
              <SegmentedMeterBar
                value={simPostReservePct}
                segments={10}
                heightClass="h-2"
                label="Post-withdrawal equity relative to 30% reserve floor"
                fill={simBreachesFloor ? 'var(--status-red-fill)' : 'var(--status-green-fill)'}
                markerPct={30}
                markerColor="var(--status-amber-fill)"
              />
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('RISK_CAPITAL', 'CAPITAL_TREASURY')}
                className="px-3.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)]/60 text-[var(--text-primary)] font-mono text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>Open Treasury to Submit</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Owner Intervention Queue — Faint Muted-Rose Surface */}
      {(pendingEscalations.length > 0 || criticalIncidents.length > 0) && (
        <div className="rounded-xl border border-[var(--status-red-border)] bg-[var(--status-red-bg)] p-4 sm:p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[var(--status-red)] font-display text-[13px] font-semibold">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                Owner Intervention Queue ({pendingEscalations.length + criticalIncidents.length})
              </span>
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Routine anomalies are self-resolved internally
            </span>
          </div>

          {pendingEscalations.map((esc) => (
            <div
              key={esc.escalationId}
              className="pt-3 border-t border-[var(--status-red-border)] flex flex-wrap items-start justify-between gap-3"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="font-semibold text-[var(--text-primary)] flex flex-wrap items-center gap-2 leading-snug">
                  <span className="font-mono text-[10.5px] font-semibold text-[var(--status-red)]">
                    {esc.severity}
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                  <span className="break-words">{esc.title}</span>
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed break-words">
                  {esc.reason} · Action: {esc.recommendedOwnerAction}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {esc.status === 'PENDING_OWNER' && (
                  <button
                    type="button"
                    disabled={interrogationBusy}
                    onClick={() => void onResolveEscalation(esc.escalationId, 'ACKNOWLEDGE')}
                    className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--accent-blue)] text-[11px] font-medium whitespace-nowrap"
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
                  className="px-3 py-1.5 rounded-lg bg-[var(--status-green)]/12 border border-[var(--status-green)]/35 text-[var(--status-green)] text-[11px] font-semibold whitespace-nowrap"
                >
                  Mark Resolved
                </button>
              </div>
            </div>
          ))}

          {criticalIncidents.slice(0, 3).map((inc) => (
            <div
              key={inc.id}
              className="pt-3 border-t border-[var(--status-red-border)] flex flex-wrap items-start justify-between gap-3"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="font-semibold text-[var(--text-primary)] flex flex-wrap items-center gap-2 leading-snug">
                  <span className="font-mono text-[10.5px] font-semibold text-[var(--status-red)]">
                    CRITICAL
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                  <span className="break-words">{inc.title}</span>
                </div>
                <div className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed break-words">
                  {inc.plane} · {inc.message}
                </div>
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('ALERT_CONSOLE')}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)] text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Investigate</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Autonomous Self-Interrogation Engine — Collapsible Summary Bar */}
      <div className={`${compact ? 'pt-3' : 'pt-4'} border-t border-[var(--border-subtle)] space-y-3`}>
        <button
          type="button"
          onClick={() => setInterrogationOpen((prev) => !prev)}
          aria-expanded={interrogationOpen}
          className="w-full flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-left group cursor-pointer"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <h3 className="font-display text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-cyan)] transition-colors">
              Autonomous Self-Interrogation Engine
            </h3>
            {latestCycle && (
              <span className="font-mono text-[11px] text-[var(--accent-cyan)] tabular-nums">
                · {latestCycle.overallConfidencePct}% confidence
              </span>
            )}
            <span className="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums">
              · {memory?.totalCycles ?? 0} cycles · {memory?.totalAutoResolutions ?? 0} auto-resolved · {memory?.totalVerifiedImprovements ?? 0} verified
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono text-[10.5px] text-[var(--text-muted)] shrink-0">
            <span className="whitespace-nowrap">
              {formatTimestampShort(selfInterrogation?.lastCycleAtUtc ?? latestCycle?.executedAtUtc)}
            </span>
            <span className="inline-flex items-center gap-1 text-[var(--accent-cyan)] font-medium whitespace-nowrap">
              <span>{interrogationOpen ? 'Hide' : 'Details'}</span>
              {interrogationOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </span>
          </div>
        </button>

        {interrogationOpen && (
          <div className="space-y-3.5 pt-1">
            <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed max-w-3xl">
              {latestCycle
                ? latestCycle.ownerSummaryHeadline
                : 'Continuously verifying capital integrity, risk gates, broker sync, and calibration internally.'}
            </p>

            {/* Interactive Findings Filter & Expandable Inspection Rows */}
            {findingsTotal > 0 ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] font-mono text-[10.5px]">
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
                    className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap ${
                      findingFilter === tab.id
                        ? 'bg-[var(--bg-panel)] text-[var(--accent-cyan)] font-semibold shadow-sm'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                Select any probe to inspect evidence and lesson
              </span>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="text-[12px] text-[var(--text-muted)] py-2">
                No probes match the selected filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedProbeId(isExpanded ? null : f.probeId)}
                        className="w-full px-3.5 py-3 text-left flex items-start justify-between gap-3 hover:bg-[var(--bg-elevated)] transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {formatStatusLabel(f.category)}
                            </span>
                            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                            <span className={`font-semibold ${statusTone}`}>
                              {formatStatusLabel(f.resolutionStatus)}
                            </span>
                          </div>
                          <div className="text-[12px] text-[var(--text-secondary)] leading-snug break-words">
                            {f.verificationSummary}
                          </div>
                        </div>
                        <span className="text-[var(--text-muted)] shrink-0 mt-0.5">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2 text-[11.5px] text-[var(--text-secondary)] leading-relaxed break-words">
                          <div>
                            <span className="text-[var(--text-muted)]">Question: </span>
                            <span className="text-[var(--text-primary)]">{f.internalQuestion}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px]">
                            <span>
                              <span className="text-[var(--text-muted)]">Shift: </span>
                              {f.beforeMetric} → <span className="text-[var(--accent-cyan)]">{f.afterMetric}</span>
                            </span>
                            <span>
                              <span className="text-[var(--text-muted)]">Confidence: </span>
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--border-strong)]/60 bg-[var(--bg-shell)]/45 px-4 py-3">
            <span className="text-[12px] text-[var(--text-secondary)] leading-relaxed">
              No interrogation cycle executed in this session yet. Run a cycle to probe capital integrity, risk gates, and drift.
            </span>
            <button
              type="button"
              disabled={interrogationBusy}
              onClick={handleTriggerInterrogation}
              className="px-3 py-1.5 rounded-lg border border-[var(--accent-cyan)]/40 bg-[var(--accent-cyan)]/10 text-[var(--accent-cyan)] font-mono text-[11px] font-semibold hover:bg-[var(--accent-cyan)]/18 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isAuthenticated ? 'Run First Cycle' : 'Sign In & Run Cycle'}
            </button>
          </div>
        )}
          </div>
        )}
      </div>
    </section>
  );
};
