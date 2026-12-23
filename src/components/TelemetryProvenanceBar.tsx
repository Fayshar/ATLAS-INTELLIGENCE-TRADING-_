import React from 'react';
import { AlertTriangle, CheckCircle2, Radio, ShieldAlert } from 'lucide-react';
import { ProvenanceBadge } from './ProvenanceBadge';
import type { UnifiedTelemetryMeta } from '../domain/interfaceIntelligence';

interface TelemetryProvenanceBarProps {
  meta: UnifiedTelemetryMeta;
  scopeLabel?: string;
  compact?: boolean;
  className?: string;
}

export const TelemetryProvenanceBar: React.FC<TelemetryProvenanceBarProps> = ({
  meta,
  scopeLabel,
  compact = false,
  className = '',
}) => {
  const stateTone =
    meta.operationalState === 'NOMINAL'
      ? 'text-[var(--status-green)]'
      : meta.operationalState === 'GUARDED'
      ? 'text-[var(--accent-blue)]'
      : 'text-[var(--status-red)]';

  const connTone =
    meta.connectionStatus === 'CONNECTED'
      ? 'text-[var(--status-green)]'
      : meta.connectionStatus === 'RECONNECTING'
      ? 'text-[var(--accent-blue)]'
      : 'text-[var(--status-red)]';

  const freshnessText =
    meta.freshnessState === 'HISTORICAL'
      ? 'HISTORICAL ARCHIVE'
      : meta.freshnessState === 'SIMULATED'
      ? 'SIMULATED STREAM'
      : meta.freshnessState === 'UNAVAILABLE'
      ? 'UNAVAILABLE'
      : meta.freshnessAgeSec !== null
      ? `${meta.freshnessState} (${meta.freshnessAgeSec}s)`
      : meta.freshnessState;

  return (
    <div
      role="status"
      aria-label="Unified Telemetry Contract Status"
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 font-mono text-[11px] tabular-nums ${
        compact ? 'py-1.5' : 'px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--text-secondary)] min-w-0">
        {scopeLabel && (
          <>
            <span className="font-sans font-semibold text-[var(--text-primary)]">{scopeLabel}</span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          </>
        )}
        <span className="text-[var(--text-muted)]">
          Source <strong className="text-[var(--text-primary)] font-semibold">{meta.sourceLabel}</strong>
        </span>
        <ProvenanceBadge tag={meta.provenance} />
        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
        <span className="text-[var(--text-muted)]">
          Updated{' '}
          <strong className="text-[var(--text-secondary)] font-medium">
            {meta.lastUpdatedUtc ?? 'Pending'}
            {meta.lastUpdatedEat ? ` / ${meta.lastUpdatedEat}` : ''}
          </strong>
        </span>
        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
        <span className="text-[var(--text-muted)]">
          Freshness{' '}
          <strong
            className={
              meta.freshnessState === 'LIVE'
                ? 'text-[var(--status-green)] font-semibold'
                : 'text-[var(--accent-blue)] font-medium'
            }
          >
            {freshnessText}
          </strong>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 shrink-0">
        <span className={`inline-flex items-center gap-1 font-semibold ${connTone}`}>
          <Radio className="w-3 h-3 shrink-0" />
          <span>{meta.connectionStatus}</span>
        </span>
        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
        <span className={`inline-flex items-center gap-1 font-semibold ${stateTone}`}>
          {meta.operationalState === 'NOMINAL' ? (
            <CheckCircle2 className="w-3 h-3 shrink-0" />
          ) : meta.operationalState === 'HALTED' ? (
            <ShieldAlert className="w-3 h-3 shrink-0" />
          ) : (
            <AlertTriangle className="w-3 h-3 shrink-0" />
          )}
          <span>{meta.operationalState}</span>
        </span>
        {meta.degradationReason && (
          <>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--accent-blue)] break-words max-w-full" title={meta.degradationReason}>
              {meta.degradationReason}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
