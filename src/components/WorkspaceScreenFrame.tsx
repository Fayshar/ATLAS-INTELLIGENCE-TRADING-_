import React from 'react';
import { Command, Grid, Layers, ShieldCheck } from 'lucide-react';
import { EADI_PRIMARY_MODULES } from '../domain/architectureSpecsCatalog';
import { FOCUS_PROFILES, type FocusProfileId } from '../domain/architectureGovernanceContracts';
import { getScreenBreadcrumb } from './WorkspaceSidebar';
import { TelemetryProvenanceBar } from './TelemetryProvenanceBar';
import { deriveUnifiedTelemetryMeta, type UnifiedTelemetryMeta } from '../domain/interfaceIntelligence';
import type { DeskTab, MarketAsset } from '../types/atlas';

interface WorkspaceScreenFrameProps {
  activeTab: DeskTab;
  onTabChange: (tab: DeskTab) => void;
  selectedAsset: MarketAsset;
  onOpenCommandPalette: () => void;
  onOpenDashboardDirectory?: () => void;
  onOpenInvestigation?: () => void;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
  telemetryMeta?: UnifiedTelemetryMeta;
}

export const WorkspaceScreenFrame: React.FC<WorkspaceScreenFrameProps> = ({
  activeTab,
  onTabChange,
  selectedAsset,
  onOpenCommandPalette,
  onOpenDashboardDirectory,
  streamStatus,
  telemetryMeta,
}) => {
  const activeModule =
    EADI_PRIMARY_MODULES.find((mod) => mod.mappedDeskTabs.includes(activeTab)) ??
    EADI_PRIMARY_MODULES[0];
  const siblingTabs = activeModule.mappedDeskTabs;

  const activeFocusProfile: FocusProfileId =
    FOCUS_PROFILES.find((fp) => fp.tabs.includes(activeTab))?.id ?? 'EXECUTIVE';
  const currentBreadcrumb = getScreenBreadcrumb(activeTab);

  const effectiveTelemetryMeta =
    telemetryMeta ??
    deriveUnifiedTelemetryMeta({
      sourceLabel: `${selectedAsset.symbol} (${selectedAsset.externalVenue ?? 'STREAM'})`,
      feedSource: selectedAsset.feedSource ?? 'LIVE_PUBLIC_API',
      lastUpdatedIso: null,
      streamStatus,
    });

  return (
    <section
      aria-label="Shared Focus Profile & Module Workspace Navigator"
      className="mb-6 pb-4 border-b border-slate-200 dark:border-slate-700/60 space-y-3"
    >
      {/* Row 1: Focus Profile Layer Switcher + Registry & Audit Shortcuts */}
      <div className="flex items-center justify-between gap-4 flex-wrap pb-3 border-b border-slate-200/80 dark:border-slate-700/60">
        <div className="flex items-center gap-2 overflow-x-auto text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">Focus</span>
          <div className="flex items-center gap-1 p-0.5 rounded-lg atlas-segmented-group">
            {FOCUS_PROFILES.map((fp) => {
              const isActive = fp.id === activeFocusProfile;
              return (
                <button
                  key={fp.id}
                  type="button"
                  onClick={() => onTabChange(fp.defaultTab)}
                  title={fp.description}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'atlas-nav-active text-blue-800 dark:text-blue-200 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  {fp.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-medium shrink-0">
          {onOpenDashboardDirectory && (
            <button
              type="button"
              onClick={onOpenDashboardDirectory}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-slate-600 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-200 hover:bg-blue-500/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Grid className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
              <span>Capability Registry</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onTabChange('AUDIT_GOVERNANCE')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Full Audit</span>
          </button>
        </div>
      </div>

      {/* Row 2: Active EADI Module & Sibling Sub-Screens + Focus Asset & Stream */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <div className="flex items-center gap-2 text-xs shrink-0">
            <Layers className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
            <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
              {currentBreadcrumb.groupLabel}
            </span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">·</span>
            <span className="font-mono text-blue-700 dark:text-blue-300 font-semibold">
              EADI-{String(activeModule.moduleNumber).padStart(2, '0')}
            </span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">·</span>
            <span className="text-slate-900 dark:text-slate-100 font-semibold">{activeModule.name}</span>
          </div>

          {siblingTabs.length > 1 && (
            <div
              role="tablist"
              aria-label={`${activeModule.name} sub-screens`}
              className="flex items-center gap-1 p-0.5 atlas-segmented-group rounded-lg text-xs overflow-x-auto"
            >
              {siblingTabs.map((tabId) => {
                const label = getScreenBreadcrumb(tabId).screenLabel;
                const isSelected = tabId === activeTab;
                return (
                  <button
                    key={tabId}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onTabChange(tabId)}
                    className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-blue-500/15 text-blue-800 dark:text-blue-200 font-semibold border border-blue-500/40'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0">
          <div className="hidden lg:flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-slate-900 dark:text-slate-100 font-semibold">{selectedAsset.symbol}</span>
            <span className="text-slate-700 dark:text-slate-300">
              ${selectedAsset.price.toFixed(selectedAsset.decimals)}
            </span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">·</span>
            <span
              className={
                streamStatus === 'CONNECTED'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : streamStatus === 'RECONNECTING'
                  ? 'text-blue-700 dark:text-blue-300'
                  : 'text-rose-700 dark:text-rose-400'
              }
            >
              {streamStatus}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 dark:border-blue-500/25 text-slate-700 dark:text-slate-200 hover:text-blue-800 dark:hover:text-blue-200 hover:border-blue-500/45 font-sans font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Command className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
            <span>Switch Module</span>
          </button>
        </div>
      </div>

      {/* Row 3: Unified Telemetry Contract across non-MCC workspaces */}
      {activeTab !== 'COMMAND_CENTRE' && (
        <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-700/60">
          <TelemetryProvenanceBar
            meta={effectiveTelemetryMeta}
            compact
            scopeLabel={currentBreadcrumb.screenLabel}
          />
        </div>
      )}
    </section>
  );
};
