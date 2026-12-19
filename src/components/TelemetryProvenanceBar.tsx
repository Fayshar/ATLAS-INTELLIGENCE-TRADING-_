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
      ? 'text-emerald-400'
      : meta.operationalState === 'GUARDED'
      ? 'text-blue-300'
      : 'text-rose-400';

  const connTone =
    meta.connectionStatus === 'CONNECTED'
      ? 'text-emerald-400'
      : meta.connectionStatus === 'RECONNECTING'
      ? 'text-blue-300'
      : 'text-rose-400';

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
        compact ? 'py-1.5' : 'px-3.5 py-2 rounded-lg border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04]'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-300 min-w-0">
        {scopeLabel && (
          <>
            <span className="font-sans font-semibold text-slate-100">{scopeLabel}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
          </>
        )}
        <span className="text-slate-400">
          Source <strong className="text-slate-100">{meta.sourceLabel}</strong>
        </span>
        <ProvenanceBadge tag={meta.provenance} />
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span className="text-slate-400">
          Updated{' '}
          <strong className="text-slate-200">
            {meta.lastUpdatedUtc ?? 'Pending'}
            {meta.lastUpdatedEat ? ` / ${meta.lastUpdatedEat}` : ''}
          </strong>
        </span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span className="text-slate-400">
          Freshness{' '}
          <strong
            className={
              meta.freshnessState === 'LIVE'
                ? 'text-emerald-400'
                : meta.freshnessState === 'STALE' || meta.freshnessState === 'UNAVAILABLE'
                ? 'text-blue-300'
                : 'text-blue-300'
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
        <span aria-hidden="true" className="text-slate-600">·</span>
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
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-blue-300 truncate max-w-[340px]" title={meta.degradationReason}>
              {meta.degradationReason}
            </span>
          </>
        )}
      </div>
    </div>
  );
};
