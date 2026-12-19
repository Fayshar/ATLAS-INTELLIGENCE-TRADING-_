import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Command, Search, X } from 'lucide-react';
import { EADI_PRIMARY_MODULES } from '../domain/architectureSpecsCatalog';
import { searchDashboards, type DashboardSpec } from '../domain/dashboardRegistry';
import { WORKSPACE_GROUPS } from './WorkspaceSidebar';
import { useDialogA11y } from '../hooks/useDialogA11y';
import type { DeskTab, MarketAsset } from '../types/atlas';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: DeskTab;
  onSelectTab: (tab: DeskTab) => void;
  onSelectDashboard?: (spec: DashboardSpec) => void;
  onOpenInvestigation?: () => void;
  onOpenShortcuts?: () => void;
  assets: MarketAsset[];
  onSelectAsset: (asset: MarketAsset) => void;
}

interface PaletteActionItem {
  id: string;
  run: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  activeTab,
  onSelectTab,
  onSelectDashboard,
  onOpenInvestigation,
  onOpenShortcuts,
  assets,
  onSelectAsset,
}) => {
  const [query, setQuery] = useState<string>('');
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useDialogA11y(open, onClose, inputRef);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const moduleEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const entries: Array<{
      tab: DeskTab;
      screenLabel: string;
      groupLabel: string;
      stageCode: string;
      moduleName: string;
      moduleNumber: number;
    }> = [];

    for (const group of WORKSPACE_GROUPS) {
      for (const item of group.items) {
        const mod =
          EADI_PRIMARY_MODULES.find((m) => m.mappedDeskTabs.includes(item.id)) ??
          EADI_PRIMARY_MODULES[0];
        const isBacktestingLab = item.id === 'STRATEGY_LAB';
        if (
          !q ||
          item.label.toLowerCase().includes(q) ||
          group.label.toLowerCase().includes(q) ||
          group.stageCode.toLowerCase().includes(q) ||
          mod.name.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          (isBacktestingLab &&
            ('backtesting walk-forward monte carlo trade blotter sensitivity'.includes(q) ||
              q.includes('backtest')))
        ) {
          entries.push({
            tab: item.id,
            screenLabel: item.label,
            groupLabel: group.label,
            stageCode: group.stageCode,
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

  const flatActions = useMemo<PaletteActionItem[]>(() => {
    const actions: PaletteActionItem[] = [];

    for (const item of moduleEntries) {
      actions.push({
        id: `mod-${item.tab}`,
        run: () => {
          onSelectTab(item.tab);
          onClose();
        },
      });
    }

    if (onOpenInvestigation) {
      actions.push({
        id: 'quick-investigation',
        run: () => {
          onClose();
          onOpenInvestigation();
        },
      });
    }
    actions.push({
      id: 'quick-backtesting',
      run: () => {
        onSelectTab('STRATEGY_LAB');
        onClose();
      },
    });
    actions.push({
      id: 'quick-shared-collab',
      run: () => {
        onSelectTab('SHARED_COLLAB');
        onClose();
      },
    });
    actions.push({
      id: 'quick-audit-governance',
      run: () => {
        onSelectTab('AUDIT_GOVERNANCE');
        onClose();
      },
    });
    if (onOpenShortcuts) {
      actions.push({
        id: 'quick-shortcuts',
        run: () => {
          onClose();
          onOpenShortcuts();
        },
      });
    }

    for (const spec of matchingDashboards) {
      actions.push({
        id: `dash-${spec.dashId}`,
        run: () => {
          if (onSelectDashboard) {
            onSelectDashboard(spec);
          } else {
            onSelectTab(spec.mappedDeskTab);
          }
          onClose();
        },
      });
    }

    for (const asset of matchingAssets) {
      actions.push({
        id: `asset-${asset.symbol}`,
        run: () => {
          onSelectAsset(asset);
          onSelectTab('MARKET_OBSERVATORY');
          onClose();
        },
      });
    }

    return actions;
  }, [
    moduleEntries,
    matchingDashboards,
    matchingAssets,
    onSelectTab,
    onClose,
    onOpenInvestigation,
    onOpenShortcuts,
    onSelectDashboard,
    onSelectAsset,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || flatActions.length === 0) return;
    if (activeIndex >= flatActions.length) {
      setActiveIndex(0);
    }
  }, [open, flatActions.length, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (flatActions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatActions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatActions.length) % flatActions.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(flatActions.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      flatActions[activeIndex]?.run();
    }
  };

  if (!open) return null;

  let cursorIndex = 0;
  const quickActionStartIndex = moduleEntries.length;
  const quickActionsCount =
    (onOpenInvestigation ? 1 : 0) + 3 + (onOpenShortcuts ? 1 : 0);
  const dashboardStartIndex = quickActionStartIndex + quickActionsCount;
  const assetStartIndex = dashboardStartIndex + matchingDashboards.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-slate-950/65 dark:bg-slate-950/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl atlas-glass-panel-glow rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-50/95 dark:bg-slate-950/90">
          <Search className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="atlas-command-palette-listbox"
            aria-activedescendant={flatActions[activeIndex]?.id}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Jump to any workspace screen, capability, or symbol (e.g. Risk, FxPro, EURUSD, Forensics)..."
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          id="atlas-command-palette-listbox"
          role="listbox"
          aria-label="Command Palette Results"
          className="max-h-[65vh] overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800/80"
        >
          <div className="p-3 space-y-1">
            <div className="px-2 pb-1 text-[11px] font-mono font-semibold text-slate-500">
              Workspaces in Workflow Order ({moduleEntries.length})
            </div>
            {moduleEntries.length === 0 ? (
              <div className="px-2 py-3 text-xs text-slate-500 font-mono">
                No matching workspace screens.
              </div>
            ) : (
              moduleEntries.map((item) => {
                const idx = cursorIndex++;
                const isCurrent = item.tab === activeTab;
                const isFocused = activeIndex === idx;
                return (
                  <button
                    key={item.tab}
                    id={`mod-${item.tab}`}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isFocused}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => flatActions[idx]?.run()}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs transition-colors ${
                      isFocused
                        ? 'bg-blue-500/18 border border-blue-500/50 text-blue-700 dark:text-blue-100'
                        : isCurrent
                        ? 'bg-blue-500/10 border border-blue-500/30 text-blue-700 dark:text-blue-200'
                        : 'hover:bg-slate-500/10 text-slate-800 dark:text-slate-200 border border-transparent'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate flex items-center gap-2">
                        <span>{item.screenLabel}</span>
                        {isCurrent && (
                          <span className="text-[10px] font-mono text-blue-700 dark:text-blue-300">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {item.stageCode} · {item.groupLabel} · EADI-{String(item.moduleNumber).padStart(2, '0')} ({item.moduleName})
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                );
              })
            )}
          </div>

          <div className="p-3 flex flex-wrap gap-2">
            {onOpenInvestigation && (() => {
              const idx = quickActionStartIndex;
              const isFocused = activeIndex === idx;
              return (
                <button
                  id="quick-investigation"
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isFocused}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => flatActions[idx]?.run()}
                  className={`px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-medium ${
                    isFocused
                      ? 'border-blue-500/70 bg-blue-500/15 text-blue-700 dark:text-blue-100'
                      : 'border-blue-500/35 text-blue-700 dark:text-blue-200'
                  }`}
                >
                  Open Cross-Cutting Investigation Drawer
                </button>
              );
            })()}
            {(() => {
              const idx = quickActionStartIndex + (onOpenInvestigation ? 1 : 0);
              const isFocused = activeIndex === idx;
              return (
                <button
                  id="quick-backtesting"
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isFocused}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => flatActions[idx]?.run()}
                  className={`px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-medium ${
                    isFocused
                      ? 'border-blue-500/70 bg-blue-500/15 text-blue-700 dark:text-blue-100'
                      : 'border-blue-500/35 text-blue-700 dark:text-blue-200'
                  }`}
                >
                  Open Walk-Forward Backtesting Workbench
                </button>
              );
            })()}
            {(() => {
              const idx = quickActionStartIndex + (onOpenInvestigation ? 2 : 1);
              const isFocused = activeIndex === idx;
              return (
                <button
                  id="quick-shared-collab"
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isFocused}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => flatActions[idx]?.run()}
                  className={`px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-medium ${
                    isFocused
                      ? 'border-blue-500/70 bg-blue-500/15 text-blue-700 dark:text-blue-100'
                      : 'border-blue-500/35 text-blue-700 dark:text-blue-200'
                  }`}
                >
                  Open Shared Collaboration Screens (EADI-11)
                </button>
              );
            })()}
            {(() => {
              const idx = quickActionStartIndex + (onOpenInvestigation ? 3 : 2);
              const isFocused = activeIndex === idx;
              return (
                <button
                  id="quick-audit-governance"
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isFocused}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => flatActions[idx]?.run()}
                  className={`px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-medium ${
                    isFocused
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-700 dark:text-emerald-100'
                      : 'border-emerald-500/35 text-emerald-700 dark:text-emerald-200'
                  }`}
                >
                  Open Full Read-Only Audit &amp; Compliance Workspace
                </button>
              );
            })()}
            {onOpenShortcuts && (() => {
              const idx = quickActionStartIndex + (onOpenInvestigation ? 4 : 3);
              const isFocused = activeIndex === idx;
              return (
                <button
                  id="quick-shortcuts"
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isFocused}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => flatActions[idx]?.run()}
                  className={`px-3 py-1.5 rounded-lg atlas-glass-subnode text-xs font-medium ${
                    isFocused
                      ? 'border-blue-500/70 bg-blue-500/15 text-slate-900 dark:text-slate-100'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  View Keyboard Shortcuts (?)
                </button>
              );
            })()}
          </div>

          {matchingDashboards.length > 0 && (
            <div className="p-3 space-y-1.5">
              <div className="px-2 pb-1 text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                Internal Capability Registry ({matchingDashboards.length} shown)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {matchingDashboards.map((spec, offset) => {
                  const idx = dashboardStartIndex + offset;
                  const isFocused = activeIndex === idx;
                  return (
                    <button
                      key={spec.dashId}
                      id={`dash-${spec.dashId}`}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isFocused}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => flatActions[idx]?.run()}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg atlas-glass-subnode text-left text-xs ${
                        isFocused ? 'border-blue-500/60 bg-blue-500/12' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          <span className="font-mono text-blue-700 dark:text-blue-300 mr-1.5">
                            {spec.dashId}
                          </span>
                          {spec.title}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {spec.domainLabel} · {spec.endpoint}
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {matchingAssets.length > 0 && (
            <div className="p-3 space-y-1.5">
              <div className="px-2 pb-1 text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                Focus Instrument in Market Observatory
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {matchingAssets.map((asset, offset) => {
                  const idx = assetStartIndex + offset;
                  const isFocused = activeIndex === idx;
                  return (
                    <button
                      key={asset.symbol}
                      id={`asset-${asset.symbol}`}
                      ref={(el) => {
                        itemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isFocused}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => flatActions[idx]?.run()}
                      className={`flex items-center justify-between px-3 py-2 rounded-lg atlas-glass-subnode text-xs font-mono text-left ${
                        isFocused ? 'border-blue-500/60 bg-blue-500/12' : ''
                      }`}
                    >
                      <span className="font-bold text-slate-900 dark:text-slate-100">{asset.symbol}</span>
                      <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                        ${asset.price.toFixed(asset.decimals)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-300/70 dark:border-slate-700/60 bg-slate-50/95 dark:bg-slate-950/90 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between flex-wrap gap-2">
          <span className="flex items-center gap-1.5">
            <Command className="w-3 h-3 text-blue-700 dark:text-blue-300" />
            <span>↑↓ Navigate · Enter Launch · Ctrl/Cmd+K Toggle</span>
          </span>
          <span>ESC to close</span>
        </div>
      </div>
    </div>
  );
};
