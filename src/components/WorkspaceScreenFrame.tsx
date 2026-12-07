import React from 'react';
import { Command, Compass, Grid, Layers, ShieldCheck } from 'lucide-react';
import { EADI_PRIMARY_MODULES } from '../domain/architectureSpecsCatalog';
import { FOCUS_PROFILES, type FocusProfileId } from '../domain/architectureGovernanceContracts';
import { getScreenBreadcrumb } from './WorkspaceSidebar';
import type { DeskTab, MarketAsset } from '../types/atlas';

interface WorkspaceScreenFrameProps {
  activeTab: DeskTab;
  onTabChange: (tab: DeskTab) => void;
  selectedAsset: MarketAsset;
  onOpenCommandPalette: () => void;
  onOpenDashboardDirectory?: () => void;
  onOpenInvestigation?: () => void;
  streamStatus: 'CONNECTED' | 'RECONNECTING' | 'OFFLINE';
}

export const WorkspaceScreenFrame: React.FC<WorkspaceScreenFrameProps> = ({
  activeTab,
  onTabChange,
  selectedAsset,
  onOpenCommandPalette,
  onOpenDashboardDirectory,
  onOpenInvestigation,
  streamStatus,
}) => {
  const activeModule =
    EADI_PRIMARY_MODULES.find((mod) => mod.mappedDeskTabs.includes(activeTab)) ??
    EADI_PRIMARY_MODULES[0];
  const siblingTabs = activeModule.mappedDeskTabs;

  const activeFocusProfile: FocusProfileId =
    FOCUS_PROFILES.find((fp) => fp.tabs.includes(activeTab))?.id ?? 'EXECUTIVE';
  const currentBreadcrumb = getScreenBreadcrumb(activeTab);

  return (
    <section
      aria-label="Shared Focus Profile & Module Workspace Navigator"
      className="mb-4 rounded-xl atlas-glass-panel px-4 py-3 space-y-2.5"
    >
      {/* Row 1: Focus Profile Layer Switcher (Unified v2.0 Layers A/B/C) */}
      <div className="flex items-center justify-between gap-3 flex-wrap pb-2.5 border-b border-cyan-500/15">
        <div className="flex items-center gap-1.5 overflow-x-auto text-[11px] font-mono">
          <span className="text-slate-400 mr-1 whitespace-nowrap">Focus:</span>
          {FOCUS_PROFILES.map((fp) => {
            const isActive = fp.id === activeFocusProfile;
            return (
              <button
                key={fp.id}
                type="button"
                onClick={() => onTabChange(fp.defaultTab)}
                title={fp.description}
                className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'atlas-nav-active text-cyan-200 font-semibold'
                    : 'atlas-glass-subnode text-slate-400 hover:text-slate-100'
                }`}
              >
                {fp.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
          {onOpenDashboardDirectory && (
            <button
              type="button"
              onClick={onOpenDashboardDirectory}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md atlas-glass-subnode text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Grid className="w-3 h-3 text-cyan-300 shrink-0" />
              <span>Capability Registry</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onTabChange('AUDIT_GOVERNANCE')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md atlas-glass-subnode border-emerald-500/30 text-emerald-300 hover:text-emerald-200 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>Full Audit</span>
          </button>
          {onOpenInvestigation && (
            <button
              type="button"
              onClick={onOpenInvestigation}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md atlas-glass-subnode text-slate-200 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3 h-3 text-cyan-300 shrink-0" />
              <span>Trace Drawer</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Pipeline Stage + Active EADI Module & Sub-screens + Focus Asset */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-mono shrink-0">
            <Layers className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span className="text-teal-300 font-semibold">
              {currentBreadcrumb.groupLabel}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-cyan-300 font-semibold">
              EADI-{String(activeModule.moduleNumber).padStart(2, '0')}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-100 font-semibold">{activeModule.name}</span>
          </div>

          {siblingTabs.length > 1 && (
            <div
              role="tablist"
              aria-label={`${activeModule.name} sub-screens`}
              className="flex items-center gap-1 p-0.5 bg-[#050d1e]/90 border border-cyan-500/20 rounded-lg text-xs font-mono overflow-x-auto"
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
                        ? 'bg-cyan-500/15 text-cyan-200 font-semibold border border-cyan-400/35'
                        : 'text-slate-400 hover:text-slate-100 border border-transparent'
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
          <div className="hidden xl:flex items-center gap-2 text-slate-400">
            <span>Asset:</span>
            <span className="text-slate-100 font-semibold">{selectedAsset.symbol}</span>
            <span className="text-slate-400">
              ${selectedAsset.price.toFixed(selectedAsset.decimals)}
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                streamStatus === 'CONNECTED'
                  ? 'text-emerald-400'
                  : streamStatus === 'RECONNECTING'
                  ? 'text-amber-300'
                  : 'text-rose-400'
              }
            >
              {streamStatus}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md atlas-glass-subnode text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Command className="w-3 h-3 text-cyan-300 shrink-0" />
            <span>Switch Module</span>
            <span className="text-[10px] text-slate-500">Ctrl+K</span>
          </button>
        </div>
      </div>
    </section>
  );
};

