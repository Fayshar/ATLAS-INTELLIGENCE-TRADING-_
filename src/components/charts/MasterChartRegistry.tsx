import React from 'react';

export interface MasterChartRegistryProps {
  title: string;
  source: string;
  timeframe: string;
  version?: string;
  freshness: string;
  asOfIso: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Institutional Master Chart Registry Wrapper:
 * Enforces visible source, timeframe, version, freshness, and asOf metadata on every analytical chart.
 */
export const MasterChartRegistry: React.FC<MasterChartRegistryProps> = ({
  title,
  source,
  timeframe,
  version = 'v1.0',
  freshness,
  asOfIso,
  rightSlot,
  children,
}) => {
  return (
    <div className="p-4 sm:p-5 atlas-glass-panel rounded-xl space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-100 truncate">{title}</h3>
          <div className="flex items-center flex-wrap gap-2 text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
            <span>Source: {source}</span>
            <span aria-hidden="true">·</span>
            <span>TF: {timeframe}</span>
            <span aria-hidden="true">·</span>
            <span>Model: {version}</span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-300">Freshness: {freshness}</span>
            <span aria-hidden="true">·</span>
            <span>As Of: {asOfIso}</span>
          </div>
        </div>
        {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
};
