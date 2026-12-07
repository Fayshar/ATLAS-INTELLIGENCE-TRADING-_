import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Command, Search, X } from 'lucide-react';
import { EADI_PRIMARY_MODULES } from '../domain/architectureSpecsCatalog';
import { searchDashboards, type DashboardSpec } from '../domain/dashboardRegistry';
import { getScreenBreadcrumb } from './WorkspaceSidebar';
import type { DeskTab, MarketAsset } from '../types/atlas';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: DeskTab;
  onSelectTab: (tab: DeskTab) => void;
  onSelectDashboard?: (spec: DashboardSpec) => void;
  onOpenInvestigation?: () => void;
  assets: MarketAsset[];
  onSelectAsset: (asset: MarketAsset) => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  activeTab,
  onSelectTab,
  onSelectDashboard,
  onOpenInvestigation,
  assets,
  onSelectAsset,
}) => {
  const [query, setQuery] = useState<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const moduleEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const entries: Array<{
      tab: DeskTab;
      screenLabel: string;
      groupLabel: string;
      moduleName: string;
      moduleNumber: number;
    }> = [];

    const seen = new Set<DeskTab>();
    for (const mod of EADI_PRIMARY_MODULES) {
      for (const tab of mod.mappedDeskTabs) {
        if (seen.has(tab)) continue;
        seen.add(tab);
        const bc = getScreenBreadcrumb(tab);
        if (
          !q ||
          bc.screenLabel.toLowerCase().includes(q) ||
          bc.groupLabel.toLowerCase().includes(q) ||
          mod.name.toLowerCase().includes(q) ||
          tab.toLowerCase().includes(q)
        ) {
          entries.push({
            tab,
            screenLabel: bc.screenLabel,
            groupLabel: bc.groupLabel,
            moduleName: mod.name,
            moduleNumber: mod.moduleNumber,
          });
        }
      }
    }
    return entries;
  }, [query]);

  const matchingAssets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return assets.slice(0, 6);
    return assets
      .filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [assets, query]);

  const matchingDashboards = useMemo(() => {
    return searchDashboards(query).slice(0, query.trim() ? 16 : 8);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-[#030712]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl atlas-glass-panel-glow rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-cyan-500/20 bg-[#040a18]/90">
          <Search className="w-4 h-4 text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to any workspace screen, EADI module, or symbol (e.g. Risk, FxPro, EURUSD, Forensics)..."
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="p-1 rounded text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto divide-y divide-slate-800/80">
          <div className="p-3 space-y-1">
            <div className="px-2 pb-1 text-[11px] font-mono font-semibold text-slate-500">
              EADI Workspaces ({moduleEntries.length})
            </div>
            {moduleEntries.length === 0 ? (
              <div className="px-2 py-3 text-xs text-slate-500 font-mono">
                No matching workspace modules.
              </div>
            ) : (
              moduleEntries.map((item) => {
                const isCurrent = item.tab === activeTab;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.tab);
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs transition-colors ${
                      isCurrent
                        ? 'bg-cyan-950/60 border border-cyan-700/60 text-cyan-200'
                        : 'hover:bg-slate-800/70 text-slate-200 border border-transparent'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{item.screenLabel}</div>
                      <div className="text-[11px] text-slate-400 font-mono truncate">
                        Module {item.moduleNumber}: {item.moduleName} · {item.groupLabel}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                );
              })
            )}
          </div>

          <div className="p-3 flex flex-wrap gap-2">
            {onOpenInvestigation && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenInvestigation();
                }}
                className="px-3 py-1.5 rounded border border-cyan-700/70 bg-cyan-950/40 text-cyan-200 text-xs font-mono hover:border-cyan-500"
              >
                Open Cross-Cutting Investigation Drawer
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onSelectTab('SHARED_COLLAB');
                onClose();
              }}
              className="px-3 py-1.5 rounded border border-cyan-700/70 bg-cyan-950/40 text-cyan-200 text-xs font-mono hover:border-cyan-500"
            >
              Open Shared Collaboration Screens (EADI-11)
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectTab('AUDIT_GOVERNANCE');
                onClose();
              }}
              className="px-3 py-1.5 rounded border border-emerald-700/70 bg-emerald-950/40 text-emerald-200 text-xs font-mono hover:border-emerald-500"
            >
              Open Full Read-Only Audit & Compliance Workspace
            </button>
          </div>

          {matchingDashboards.length > 0 && (
            <div className="p-3 space-y-1">
              <div className="px-2 pb-1 text-[11px] font-mono font-semibold text-slate-500">
                Internal Capability Registry ({matchingDashboards.length} shown)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {matchingDashboards.map((spec) => (
                  <button
                    key={spec.dashId}
                    type="button"
                    onClick={() => {
                      if (onSelectDashboard) {
                        onSelectDashboard(spec);
                      } else {
                        onSelectTab(spec.mappedDeskTab);
                      }
                      onClose();
                    }}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-800 bg-slate-950/60 hover:border-cyan-600/60 text-left text-xs transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-100 truncate">
                        <span className="font-mono text-cyan-300 mr-1.5">{spec.dashId}</span>
                        {spec.title}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {spec.domainLabel} · {spec.endpoint}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingAssets.length > 0 && (
            <div className="p-3 space-y-1">
              <div className="px-2 pb-1 text-[11px] font-mono font-semibold text-slate-500">
                Focus Instrument in Market Observatory
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {matchingAssets.map((asset) => (
                  <button
                    key={asset.symbol}
                    type="button"
                    onClick={() => {
                      onSelectAsset(asset);
                      onSelectTab('MARKET_OBSERVATORY');
                      onClose();
                    }}
                    className="flex items-center justify-between px-3 py-2 rounded-lg border border-slate-800 bg-slate-950/60 hover:border-cyan-600/60 text-xs font-mono text-left"
                  >
                    <span className="font-bold text-slate-100">{asset.symbol}</span>
                    <span className="text-slate-400 tabular-nums">
                      ${asset.price.toFixed(asset.decimals)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-800 bg-slate-950 text-[11px] font-mono text-slate-500 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Command className="w-3 h-3" />
            <span>Press Ctrl+K / Cmd+K anywhere to switch modules</span>
          </span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
};
