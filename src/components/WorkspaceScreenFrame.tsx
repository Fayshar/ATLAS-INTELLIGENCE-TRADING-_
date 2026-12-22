import React from 'react';
import {
  Activity,
  Command,
  Grid,
  Layers,
  Network,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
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

const FOCUS_ICONS: Record<FocusProfileId, LucideIcon> = {
  EXECUTIVE: Sparkles,
  TRADING_ARATE: Activity,
  RISK_CAPITAL: ShieldAlert,
  ENG_GOVERNANCE: Wrench,
  TOPOLOGY: Network,
  AUDIT_FORENSIC: ShieldCheck,
};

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
      className="mb-5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3 sm:p-3.5 space-y-2.5 shadow-[0_10px_28px_-22px_rgba(0,0,0,0.6)]"
    >
      {/* Row 1: Focus Profile Layer Switcher + Registry & Audit Actions */}
      <div className="flex items-center justify-between gap-3 flex-wrap pb-2.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 overflow-x-auto max-w-full">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-muted)] whitespace-nowrap hidden sm:inline">
            Layer
          </span>
          <div
            role="navigation"
            aria-label="Focus layers"
            className="flex items-center gap-1 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)]"
          >
            {FOCUS_PROFILES.map((fp) => {
              const isActive = fp.id === activeFocusProfile;
              const Icon = FOCUS_ICONS[fp.id];
              return (
                <button
                  key={fp.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onTabChange(fp.defaultTab)}
                  title={fp.description}
                  className={`px-2.5 py-1 rounded-md font-mono text-[11px] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'atlas-nav-active text-[var(--accent-cyan)] font-semibold border-[var(--border-strong)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Icon className={`w-3 h-3 shrink-0 ${isActive ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-muted)]'}`} />
                  <span>{fp.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
          {onOpenDashboardDirectory && (
            <button
              type="button"
              onClick={onOpenDashboardDirectory}
              className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Grid className="w-3 h-3 text-[var(--accent-cyan)] shrink-0" />
              <span>Registry</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onTabChange('AUDIT_GOVERNANCE')}
            className="px-2.5 py-1 rounded-md border border-[var(--status-green)]/35 bg-[var(--status-green)]/10 hover:bg-[var(--status-green)]/18 text-[var(--status-green)] inline-flex items-center gap-1.5 font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>Full Audit</span>
          </button>
        </div>
      </div>

      {/* Row 2: Active Module Breadcrumb + Sibling Tabs + Interactive Asset Chip & Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Click to jump to any module"
            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-left rounded-md px-1.5 py-0.5 -ml-1.5 hover:bg-[var(--bg-elevated)] transition-colors shrink-0"
          >
            <Layers className="w-3.5 h-3.5 text-[var(--brand-gold)] shrink-0" />
            <span className="text-[var(--text-secondary)] font-medium hidden sm:inline">
              {currentBreadcrumb.groupLabel}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)] hidden sm:inline">/</span>
            <span className="text-[var(--brand-gold)] font-semibold">
              EADI-{String(activeModule.moduleNumber).padStart(2, '0')}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="font-sans text-[var(--text-primary)] font-semibold">
              {activeModule.name}
            </span>
          </button>

          {siblingTabs.length > 1 && (
            <div
              role="tablist"
              aria-label={`${activeModule.name} sub-screens`}
              className="flex items-center gap-1 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-shell)] font-mono text-[11px] overflow-x-auto max-w-full"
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
                    className={`px-2 py-0.5 rounded-md transition-colors whitespace-nowrap shrink-0 border ${
                      isSelected
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent-cyan)] font-semibold border-[var(--border-strong)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
          <button
            type="button"
            onClick={() => onTabChange('MARKET_OBSERVATORY')}
            title="Open Market Observatory for selected instrument"
            className="hidden lg:inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] hover:border-[var(--accent-cyan)] transition-colors"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                streamStatus === 'CONNECTED'
                  ? 'bg-[var(--status-green)]'
                  : streamStatus === 'RECONNECTING'
                    ? 'bg-[var(--status-amber)]'
                    : 'bg-[var(--status-red)]'
              }`}
            />
            <span className="text-[var(--text-primary)] font-semibold">{selectedAsset.symbol}</span>
            <span className="text-[var(--text-secondary)]">
              ${selectedAsset.price.toFixed(selectedAsset.decimals)}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-cyan)] text-[var(--text-primary)] font-sans text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Command className="w-3 h-3 text-[var(--accent-cyan)] shrink-0" />
            <span>Switch Module</span>
          </button>
        </div>
      </div>

      {/* Row 3: Unified Telemetry Contract across non-MCC workspaces */}
      {activeTab !== 'COMMAND_CENTRE' && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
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
