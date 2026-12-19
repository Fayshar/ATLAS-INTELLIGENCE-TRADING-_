import React, { useMemo, useState } from 'react';
import {
  Activity,
  Download,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Play,
} from 'lucide-react';
import type { MarketAsset } from '../../types/atlas';
import type { MarketTimeframe } from '../../domain/marketInfrastructure';
import type { MarketStateSnapshot } from '../../domain/arateEngine';
import { ArateNineStageBar, type ArateStageMeta } from './ArateNineStageBar';

export type ArateViewGroup = 'CORE' | 'SIGNALS' | 'EXECUTION' | 'VALIDATION';

export interface ArateTabMeta {
  id: string;
  label: string;
  group: ArateViewGroup;
}

export interface ArateCommandHeaderProps {
  tabs: ArateTabMeta[];
  activeView: string;
  onSelectView: (tabId: string) => void;
  assets: MarketAsset[];
  selectedAsset: MarketAsset;
  onSelectAsset: (asset: MarketAsset) => void;
  timeframe: MarketTimeframe;
  onTimeframeChange: (tf: MarketTimeframe) => void;
  snapshot: MarketStateSnapshot | null;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  killSwitchActive: boolean;
  loading: boolean;
  evaluating: boolean;
  autoRefreshSec: 0 | 5 | 15;
  onAutoRefreshChange: (sec: 0 | 5 | 15) => void;
  onRefreshState: () => void;
  onEvaluateCandidates: () => void;
  onExportSnapshot: () => void;
  stages: ArateStageMeta[];
  tracesCount: number;
  selectedStageNum: number;
  onSelectStage: (stageNum: number) => void;
}

const GROUP_LABELS: Array<{ id: 'ALL' | ArateViewGroup; label: string }> = [
  { id: 'ALL', label: 'All (17)' },
  { id: 'CORE', label: 'Core Telemetry' },
  { id: 'SIGNALS', label: 'Signals & Structure' },
  { id: 'EXECUTION', label: 'Orchestrator & Risk' },
  { id: 'VALIDATION', label: 'Lab & Forensics' },
];

export const ArateCommandHeader: React.FC<ArateCommandHeaderProps> = ({
  tabs,
  activeView,
  onSelectView,
  assets,
  selectedAsset,
  onSelectAsset,
  timeframe,
  onTimeframeChange,
  snapshot,
  streamStatus,
  killSwitchActive,
  loading,
  evaluating,
  autoRefreshSec,
  onAutoRefreshChange,
  onRefreshState,
  onEvaluateCandidates,
  onExportSnapshot,
  stages,
  tracesCount,
  selectedStageNum,
  onSelectStage,
}) => {
  const [groupFilter, setGroupFilter] = useState<'ALL' | ArateViewGroup>('ALL');
  const [viewQuery, setViewQuery] = useState('');

  const filteredTabs = useMemo(() => {
    const q = viewQuery.trim().toLowerCase();
    return tabs.filter((t) => {
      if (groupFilter !== 'ALL' && t.group !== groupFilter) return false;
      if (q && !t.label.toLowerCase().includes(q) && !t.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [tabs, groupFilter, viewQuery]);

  const feedLabel =
    selectedAsset.feedSource === 'LIVE_PUBLIC_API'
      ? 'LIVE MARKET FEED'
      : selectedAsset.feedSource === 'SESSION_CLOSED'
      ? 'SESSION CLOSED'
      : 'SYNTHETIC / PAPER FEED';

  const statusTone =
    killSwitchActive || snapshot?.noNewEntry
      ? 'text-rose-700 dark:text-rose-300'
      : streamStatus === 'CONNECTED'
      ? 'text-emerald-700 dark:text-emerald-400'
      : 'text-blue-700 dark:text-blue-300';

  return (
    <header className="p-5 atlas-glass-panel-glow rounded-xl space-y-4">
      {/* Row 1: Primary Title, Operational Provenance, and Execution Controls */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              ARATE COMMAND CENTRE
            </h2>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">·</span>
            <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-300 whitespace-nowrap">
              Deterministic 9-Stage Real-Time Engine
            </span>
          </div>

          {/* Phase 14 Unified Telemetry Provenance Contract */}
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span className={`inline-flex items-center gap-1 font-semibold ${statusTone}`}>
              {killSwitchActive || snapshot?.noNewEntry ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {killSwitchActive
                  ? 'HALTED (KILL SWITCH)'
                  : snapshot?.noNewEntry
                  ? `QUARANTINED (${snapshot.quarantineReason ?? 'FRESHNESS_GATE'})`
                  : `STREAM ${streamStatus}`}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>Source: {feedLabel}</span>
            <span aria-hidden="true">·</span>
            <span>Zero LLM Hot-Path</span>
            <span aria-hidden="true">·</span>
            <span>ATLAS_LIVE_TRADING_ENABLED=false</span>
            {snapshot && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  As Of: {snapshot.timestampIso} ({snapshot.eventLatencyMs}ms)
                </span>
              </>
            )}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <label className="sr-only" htmlFor="arate-asset-select">
            Select instrument
          </label>
          <select
            id="arate-asset-select"
            value={selectedAsset.symbol}
            onChange={(e) => {
              const found = assets.find((a) => a.symbol === e.target.value);
              if (found) onSelectAsset(found);
            }}
            className="atlas-input px-2.5 py-1.5 text-xs font-mono rounded-lg"
          >
            {assets.map((a) => (
              <option key={a.symbol} value={a.symbol}>
                {a.symbol} (${a.price.toLocaleString()})
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Chart Timeframe"
            className="atlas-segmented-group flex items-center gap-0.5 p-0.5 rounded-lg text-xs font-mono"
          >
            {(['1M', '5M', '15M', '1H', '1D'] as MarketTimeframe[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  timeframe === tf
                    ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Auto-Refresh Interval"
            className="atlas-segmented-group flex items-center gap-0.5 p-0.5 rounded-lg text-[11px] font-mono"
          >
            <span className="px-1.5 text-slate-500 flex items-center gap-1" title="Snapshot polling interval">
              <Activity className="w-3 h-3" />
              <span>Poll</span>
            </span>
            {([0, 5, 15] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onAutoRefreshChange(sec)}
                className={`px-2 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  autoRefreshSec === sec
                    ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {sec === 0 ? 'Manual' : `${sec}s`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefreshState}
            disabled={loading}
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-medium rounded-lg text-slate-800 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh State</span>
          </button>

          <button
            type="button"
            onClick={onExportSnapshot}
            disabled={!snapshot}
            className="atlas-glass-subnode px-3 py-1.5 text-xs font-mono font-medium rounded-lg text-slate-800 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            title="Download current ARATE MarketStateSnapshot & traces as JSON"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={onEvaluateCandidates}
            disabled={evaluating}
            className="atlas-btn-primary px-3.5 py-1.5 text-xs font-mono font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 ${evaluating ? 'animate-spin' : ''}`} />
            <span>{evaluating ? 'Evaluating...' : 'Evaluate & Publish'}</span>
          </button>
        </div>
      </div>

      {/* Row 2: Grouped & Searchable 17-View Navigation */}
      <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1 flex-wrap text-[11px] font-mono">
            <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 mr-1">
              <SlidersHorizontal className="w-3 h-3" />
              <span>Workspace Group:</span>
            </span>
            {GROUP_LABELS.map((grp) => (
              <button
                key={grp.id}
                type="button"
                onClick={() => setGroupFilter(grp.id)}
                className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  groupFilter === grp.id
                    ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {grp.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={viewQuery}
              onChange={(e) => setViewQuery(e.target.value)}
              placeholder="Filter 17 ARATE views..."
              aria-label="Filter 17 ARATE views"
              className="atlas-input w-full pl-8 pr-2.5 py-1 text-xs font-mono rounded-lg"
            />
          </div>
        </div>

        <nav
          aria-label="ARATE 17-View Switcher"
          className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono"
        >
          {filteredTabs.length === 0 ? (
            <div className="text-xs text-slate-500 py-1">
              No ARATE views match &ldquo;{viewQuery}&rdquo;.{' '}
              <button
                type="button"
                onClick={() => {
                  setViewQuery('');
                  setGroupFilter('ALL');
                }}
                className="text-blue-700 dark:text-blue-300 underline"
              >
                Reset filter
              </button>
            </div>
          ) : (
            filteredTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectView(t.id)}
                className={`px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  activeView === t.id
                    ? 'atlas-nav-active text-blue-700 dark:text-blue-300 font-semibold'
                    : 'atlas-glass-subnode text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))
          )}
        </nav>
      </div>

      {/* Row 3: 9-Stage Deterministic Pipeline Bar */}
      <ArateNineStageBar
        stages={stages}
        snapshot={snapshot}
        tracesCount={tracesCount}
        selectedStageNum={selectedStageNum}
        isPipelineView={activeView === 'PIPELINE_9'}
        onSelectStage={onSelectStage}
      />
    </header>
  );
};
