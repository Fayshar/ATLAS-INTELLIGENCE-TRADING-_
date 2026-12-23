import React from 'react';
import type { DeskTab } from '../../types/atlas';
import { formatSignedUsd, formatUsd } from '../../lib/formatters';
import { ArrowUpRight, ShieldAlert, ShieldCheck } from 'lucide-react';
import { SegmentedMeterBar } from './SegmentedMeterBar';

export interface CommandTelemetryStripProps {
  ticksPerSec: number;
  totalTicksNormalized: number;
  consolidatedEquityUsd: number;
  netPnlUsd: number;
  dominantRegime: string;
  utilityVerdict: string;
  posteriorLabel: string;
  projectionLatencyP95Ms: number | null;
  autopilotEnabled: boolean;
  openPositionsCount: number;
  workingOrdersCount: number;
  nominalDomainsCount: number;
  auditChainValid: boolean;
  connectedVenues: number;
  totalVenues: number;
  oosSampleSize: number;
  calibrationPassed: boolean;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  serverKsTripped: boolean;
  passedGates: number;
  totalGates: number;
  varUtilizationPct: number;
  grossLeverage: number;
  onNavigateTab?: (tab: DeskTab, subViewKey?: string) => void;
  /** When true (default under Owner Capital Command), merges duplicate equity/gate cards into a compact footer row. */
  deduplicated?: boolean;
  /** Tightens card padding and spacing when Executive Compact density is active. */
  compact?: boolean;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export const CommandTelemetryStrip: React.FC<CommandTelemetryStripProps> = ({
  ticksPerSec,
  totalTicksNormalized,
  consolidatedEquityUsd,
  netPnlUsd,
  dominantRegime,
  utilityVerdict,
  posteriorLabel,
  projectionLatencyP95Ms,
  autopilotEnabled,
  openPositionsCount,
  workingOrdersCount,
  nominalDomainsCount,
  auditChainValid,
  connectedVenues,
  totalVenues,
  oosSampleSize,
  calibrationPassed,
  streamStatus,
  serverKsTripped,
  passedGates,
  totalGates,
  varUtilizationPct,
  grossLeverage,
  onNavigateTab,
  deduplicated = true,
  compact = false,
}) => {
  const latencyLabel =
    projectionLatencyP95Ms !== null && Number.isFinite(projectionLatencyP95Ms)
      ? `${projectionLatencyP95Ms.toFixed(1)} ms`
      : '—';
  const feedDegraded = streamStatus !== 'CONNECTED' || connectedVenues < totalVenues;
  const feedsPct = totalVenues > 0 ? clampPct((connectedVenues / totalVenues) * 100) : 0;
  const pnlPctOfEquity =
    consolidatedEquityUsd > 0 ? (netPnlUsd / consolidatedEquityUsd) * 100 : 0;

  const cardPad = compact ? 'p-3 sm:p-3.5 gap-2.5' : 'p-4 sm:p-5 gap-3.5';

  return (
    <section
      id="mcc-zone-verdicts"
      aria-label="Executive System Verdicts"
      className="space-y-3 tabular-nums"
    >
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          deduplicated ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
        } ${compact ? 'gap-2.5' : 'gap-3.5'}`}
      >
        {/* Non-deduplicated full Equity card (hidden when Owner Capital sits directly above) */}
        {!deduplicated && (
          <button
            type="button"
            onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
            className={`group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] ${cardPad} text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
                Net Consolidated Equity
              </span>
              <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--accent-cyan)] transition-colors shrink-0 mt-0.5" />
            </div>
            <div className="font-mono text-[clamp(1.08rem,1.4vw,1.3rem)] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-snug break-words">
              {formatUsd(consolidatedEquityUsd)}
            </div>
            <div className="space-y-2">
              <SegmentedMeterBar
                value={clampPct(Math.abs(pnlPctOfEquity) * 4 + 12)}
                segments={10}
                label="Equity momentum ratio"
                fill={netPnlUsd >= 0 ? 'var(--status-green-fill)' : 'var(--status-red-fill)'}
              />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px]">
                <span className={netPnlUsd >= 0 ? 'text-[var(--status-green)] font-semibold' : 'text-[var(--status-red)] font-semibold'}>
                  {formatSignedUsd(netPnlUsd)}
                </span>
                <span className="text-[var(--text-muted)]">
                  {ticksPerSec > 0 ? `${ticksPerSec.toLocaleString()} t/s` : `${totalTicksNormalized.toLocaleString()} ticks`}
                </span>
              </div>
            </div>
          </button>
        )}

        {/* Regime & Projection P95 */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('MARKET_OBSERVATORY')}
          className={`group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] ${cardPad} text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Regime &amp; Projection P95
            </span>
            <span className="font-mono text-[10.5px] text-[var(--status-green)] font-semibold leading-snug shrink-0">
              {latencyLabel}
            </span>
          </div>
          <div className="font-mono text-[clamp(1rem,1.3vw,1.22rem)] font-semibold tracking-[-0.025em] text-[var(--accent-cyan)] leading-snug break-words">
            {dominantRegime}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-2 border-t border-[var(--border-subtle)] font-mono text-[10.5px]">
            <span className="text-[var(--text-primary)] font-semibold break-words">{utilityVerdict}</span>
            <span className="text-[var(--text-secondary)] shrink-0">{posteriorLabel}</span>
          </div>
        </button>

        {/* Autopilot & OMS */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('EXECUTION_DESK')}
          className={`group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] ${cardPad} text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Autopilot &amp; OMS
            </span>
            <span className="font-mono text-[10.5px] text-[var(--accent-blue)] font-semibold leading-snug shrink-0">
              PAPER
            </span>
          </div>
          <div className="font-mono text-[clamp(1rem,1.3vw,1.22rem)] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-snug break-words">
            {autopilotEnabled ? 'AUTOPILOT ON' : 'SUPERVISORY'}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-2 border-t border-[var(--border-subtle)] font-mono text-[10.5px] text-[var(--text-secondary)]">
            <span>{openPositionsCount} Open Pos</span>
            <span>{workingOrdersCount} Working Orders</span>
          </div>
        </button>

        {/* Event Bus & Integrity */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('AUDIT_GOVERNANCE', 'EVENT_CHAIN')}
          className={`group min-w-0 rounded-xl border ${cardPad} text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            !auditChainValid
              ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)] hover:border-[var(--status-red)]/40'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              Event Bus &amp; Integrity
            </span>
            <span
              className={`font-mono text-[10.5px] font-semibold leading-snug shrink-0 ${
                auditChainValid ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              SHA-256 {auditChainValid ? 'INTACT' : 'ALERT'}
            </span>
          </div>
          <div className="font-mono text-[clamp(1rem,1.3vw,1.22rem)] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-snug break-words">
            {nominalDomainsCount}/9 Nominal
          </div>
          <div className="space-y-2">
            <SegmentedMeterBar
              completed={nominalDomainsCount}
              total={9}
              label={`Plane integrity coverage: ${nominalDomainsCount} of 9 nominal`}
              fill={
                nominalDomainsCount >= 8
                  ? 'var(--status-green-fill)'
                  : nominalDomainsCount >= 5
                    ? 'var(--status-amber-fill)'
                    : 'var(--status-red-fill)'
              }
            />
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
              <span>Plane integrity coverage</span>
              <span>{connectedVenues}/{totalVenues} Feeds ({feedsPct.toFixed(0)}%)</span>
            </div>
          </div>
        </button>

        {/* OOS Gate & Feed Link */}
        <button
          type="button"
          onClick={() => onNavigateTab?.('QUANTITATIVE_RESEARCH')}
          className={`group min-w-0 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] ${cardPad} text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
              OOS Gate &amp; Feed Link
            </span>
            <span
              className={`font-mono text-[10.5px] font-semibold leading-snug shrink-0 ${
                streamStatus === 'CONNECTED'
                  ? 'text-[var(--status-green)]'
                  : streamStatus === 'RECONNECTING'
                    ? 'text-[var(--status-amber)]'
                    : 'text-[var(--status-red)]'
              }`}
            >
              {streamStatus}
            </span>
          </div>
          <div className="font-mono text-[clamp(1rem,1.3vw,1.22rem)] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-snug break-words">
            N = {oosSampleSize}
          </div>
          <div className="space-y-2">
            <SegmentedMeterBar
              completed={Math.min(30, Math.max(0, oosSampleSize))}
              total={30}
              label={`Out-of-sample evidence: ${oosSampleSize} of 30 target`}
              fill={oosSampleSize >= 30 && calibrationPassed ? 'var(--status-green-fill)' : 'var(--status-amber-fill)'}
            />
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10.5px]">
              <span
                className={
                  feedDegraded || !calibrationPassed
                    ? 'text-[var(--status-amber)] font-semibold'
                    : 'text-[var(--status-green)] font-semibold'
                }
              >
                {feedDegraded ? streamStatus : calibrationPassed ? 'CALIBRATED' : 'OOS < 30 GUARD'}
              </span>
              <span className="text-[var(--text-muted)]">Target N ≥ 30</span>
            </div>
          </div>
        </button>

        {/* Non-deduplicated Risk Guardian Authority card */}
        {!deduplicated && (
          <button
            type="button"
            onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
            className={`group min-w-0 rounded-xl border ${cardPad} text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              serverKsTripped
                ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)] hover:border-[var(--status-red)]/40'
                : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] leading-snug">
                {serverKsTripped ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-red)] shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
                )}
                <span>Risk Guardian Authority</span>
              </span>
              <span className="font-mono text-[10.5px] text-[var(--text-muted)] leading-snug shrink-0">
                {grossLeverage.toFixed(2)}x Lev
              </span>
            </div>
            <div
              className={`font-mono text-[clamp(1.08rem,1.4vw,1.3rem)] font-semibold tracking-[-0.025em] leading-snug break-words ${
                serverKsTripped ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
              }`}
            >
              {serverKsTripped ? 'HALTED' : 'ARMED'}
            </div>
            <div className="space-y-2">
              <SegmentedMeterBar
                completed={passedGates}
                total={totalGates > 0 ? totalGates : 1}
                label={`Risk Guardian gates passed: ${passedGates} of ${totalGates}`}
                fill={
                  serverKsTripped || varUtilizationPct > 85
                    ? 'var(--status-red-fill)'
                    : varUtilizationPct > 60
                      ? 'var(--status-amber-fill)'
                      : 'var(--status-green-fill)'
                }
              />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10.5px]">
                <span className="text-[var(--text-primary)] font-semibold">
                  {passedGates}/{totalGates} Gates Passed
                </span>
                <span className="text-[var(--text-muted)]">VaR {varUtilizationPct.toFixed(0)}%</span>
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Deduplicated single-line summary bar tying Equity & Risk Guardian cleanly without repeating full cards */}
      {deduplicated && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 py-2.5 text-[11.5px] font-mono">
          <button
            type="button"
            onClick={() => onNavigateTab?.('RISK_CAPITAL', 'CAPITAL_TREASURY')}
            className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-left hover:text-[var(--accent-cyan)] transition-colors"
          >
            <span className="font-sans text-[var(--text-secondary)]">Net Consolidated Equity</span>
            <span className="font-semibold text-[var(--text-primary)]">{formatUsd(consolidatedEquityUsd)}</span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className={netPnlUsd >= 0 ? 'text-[var(--status-green)] font-semibold' : 'text-[var(--status-red)] font-semibold'}>
              {formatSignedUsd(netPnlUsd)}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-muted)]">
              {ticksPerSec > 0 ? `${ticksPerSec.toLocaleString()} t/s` : `${totalTicksNormalized.toLocaleString()} ticks`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab?.('RISK_CAPITAL', 'SURVIVAL_CEI_GATES')}
            className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-left hover:text-[var(--accent-cyan)] transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 font-sans text-[var(--text-secondary)]">
              {serverKsTripped ? (
                <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-red)] shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
              )}
              <span>Risk Guardian Authority</span>
            </span>
            <span className={serverKsTripped ? 'text-[var(--status-red)] font-semibold' : 'text-[var(--status-green)] font-semibold'}>
              {serverKsTripped ? 'HALTED' : 'ARMED'}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-primary)]">{passedGates}/{totalGates} Gates</span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-muted)]">VaR {varUtilizationPct.toFixed(0)}%</span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-muted)]">{grossLeverage.toFixed(2)}x Lev</span>
          </button>
        </div>
      )}
    </section>
  );
};
