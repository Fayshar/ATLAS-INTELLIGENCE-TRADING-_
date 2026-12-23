import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DeskTab } from '../types/atlas';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  Cpu,
  Database,
  FileSearch,
  FileSpreadsheet,
  Filter,
  FlaskConical,
  Grid,
  Inbox,
  LayoutDashboard,
  LineChart,
  Lock,
  MessageSquare,
  Network,
  OctagonX,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Users,
  Workflow,
  X,
  LogIn,
  LogOut,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOptionalNotifications } from '../contexts/NotificationContext';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { formatSignedUsd } from '../lib/formatters';

export interface WorkspaceNavItem {
  id: DeskTab;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
}

export interface WorkspaceNavGroup {
  id: string;
  stageCode: string;
  label: string;
  items: WorkspaceNavItem[];
}

export const WORKSPACE_GROUPS: WorkspaceNavGroup[] = [
  {
    id: 'cmd_desk',
    stageCode: 'CMD',
    label: 'Command Desk',
    items: [
      { id: 'COMMAND_CENTRE', label: 'Command Centre', icon: LayoutDashboard },
    ],
  },
  {
    id: 'market_data',
    stageCode: 'MKT',
    label: 'Market Data & Feeds',
    items: [
      { id: 'MARKET_HEATMAP', label: 'Market Heatmap', icon: Grid },
      { id: 'MARKET_OBSERVATORY', label: 'Observatory', icon: LineChart },
      { id: 'INSTRUMENT_MASTER', label: 'Instrument Master', icon: Database },
    ],
  },
  {
    id: 'intel_research',
    stageCode: 'INT',
    label: 'Signals, Quant & AI',
    items: [
      { id: 'ARATE_ENGINE', label: 'ARATE Engine', icon: Activity },
      { id: 'QUANTITATIVE_RESEARCH', label: 'Quantitative Research', icon: BarChart3 },
      { id: 'STRATEGY_LAB', label: 'Strategy Lab', icon: FlaskConical },
      { id: 'AI_INTELLIGENCE', label: 'AI Intelligence', icon: Bot },
    ],
  },
  {
    id: 'risk_exec',
    stageCode: 'EXC',
    label: 'Risk & Execution',
    items: [
      { id: 'RISK_CAPITAL', label: 'Risk Desk', icon: ShieldAlert },
      { id: 'EXECUTION_DESK', label: 'Execution Desk', icon: Cpu },
      { id: 'BROKER_DASHBOARD', label: 'Brokers & Edge', icon: Server },
      { id: 'CLOUD_AUTONOMY', label: 'Cloud Autonomy', icon: Cloud },
    ],
  },
  {
    id: 'forensics_tax',
    stageCode: 'FOR',
    label: 'Forensics, Drift & Tax',
    items: [
      { id: 'PNL_FORENSICS', label: 'PnL Forensics (PF01-16)', icon: FileSearch },
      { id: 'SMS_MONITOR', label: 'SMS Monitor', icon: MessageSquare },
      { id: 'URA_LEDGER', label: 'URA Ledger', icon: FileSpreadsheet },
    ],
  },
  {
    id: 'ops_gov',
    stageCode: 'OPS',
    label: 'Operations & Governance',
    items: [
      { id: 'ALERT_CONSOLE', label: 'Alert Console', icon: Bell },
      { id: 'TOPOLOGY', label: 'Architecture Topology', icon: Network },
      { id: 'SAGA_SEQUENCE', label: 'Saga Sequence', icon: Workflow },
      { id: 'AUDIT_GOVERNANCE', label: 'Full Audit & Compliance', icon: ShieldCheck },
      { id: 'SHARED_COLLAB', label: 'Shared Collaboration', icon: Users },
      { id: 'CODEBASE_DDD', label: '10-Division Blueprint', icon: BookOpen },
      { id: 'VERIFICATION_CENTER', label: 'Verify & ID', icon: ShieldCheck },
      { id: 'SYSTEM_ADMIN', label: 'Control Plane', icon: Server },
    ],
  },
];

export function getScreenBreadcrumb(tab: DeskTab): {
  stageCode: string;
  groupLabel: string;
  screenLabel: string;
} {
  for (const group of WORKSPACE_GROUPS) {
    const match = group.items.find((item) => item.id === tab);
    if (match) {
      return {
        stageCode: group.stageCode,
        groupLabel: group.label,
        screenLabel: match.label,
      };
    }
  }
  return {
    stageCode: 'CMD',
    groupLabel: 'Command Desk',
    screenLabel: 'Command Centre',
  };
}

interface WorkspaceSidebarProps {
  activeTab: DeskTab;
  onTabChange: (tab: DeskTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  openIncidentsCount: number;
  dailyPnL: number;
  killSwitchActive?: boolean;
  liveTradingEnabled?: boolean;
  onOpenKillSwitch?: () => void;
  onToggleKillSwitch?: (action: 'TRIGGER' | 'RESET', reason?: string) => void | Promise<void>;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  openIncidentsCount,
  dailyPnL,
  killSwitchActive = false,
  liveTradingEnabled = false,
  onOpenKillSwitch,
  onToggleKillSwitch,
}) => {
  const { user, roleLabel, mfaEnabled, authProvider, signingIn, openAuthModal, signOut } = useAuth();
  const notifCtx = useOptionalNotifications();
  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [safetyExpanded, setSafetyExpanded] = useState(killSwitchActive);
  const [confirmingHalt, setConfirmingHalt] = useState(false);

  useEffect(() => {
    if (killSwitchActive) {
      setSafetyExpanded(true);
    }
  }, [killSwitchActive]);

  useDialogA11y(mobileOpen, onCloseMobile, mobileCloseBtnRef);

  const unreadNotifCount = notifCtx?.unreadCount ?? 0;
  const notifDrawerOpen = notifCtx?.drawerOpen ?? false;

  const filteredGroups = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return WORKSPACE_GROUPS;
    return WORKSPACE_GROUPS.map((group) => {
      if (group.label.toLowerCase().includes(q) || group.stageCode.toLowerCase().includes(q)) {
        return group;
      }
      return {
        ...group,
        items: group.items.filter((item) => item.label.toLowerCase().includes(q)),
      };
    }).filter((group) => group.items.length > 0);
  }, [filterQuery]);

  const handleOpenNotifications = () => {
    notifCtx?.setDrawerOpen(true);
    onCloseMobile();
  };

  const handleSelect = (tab: DeskTab) => {
    onTabChange(tab);
    onCloseMobile();
  };

  const handleOpenSafety = () => {
    if (onOpenKillSwitch) {
      onOpenKillSwitch();
    } else {
      onTabChange('RISK_CAPITAL');
    }
    onCloseMobile();
  };

  const isSafetyOpen = safetyExpanded;

  const renderSafetyControl = (isCollapsed: boolean) => {
    if (isCollapsed) {
      return (
        <button
          type="button"
          onClick={handleOpenSafety}
          aria-label={
            killSwitchActive
              ? 'Kill Switch: HALTED — Open Risk Desk safety controls'
              : `Kill Switch: Armed · ${liveTradingEnabled ? 'Live Unlocked' : 'Live Locked'}`
          }
          title={
            killSwitchActive
              ? 'Kill Switch: HALTED — Open Risk Desk'
              : `Kill Switch: Armed · ${liveTradingEnabled ? 'Live Unlocked' : 'Live Locked'} · ${openIncidentsCount} open alerts`
          }
          className={`w-full flex items-center justify-center px-2 py-2 min-h-[36px] rounded-lg transition-colors cursor-pointer ${
            killSwitchActive
              ? 'border border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[var(--status-red)]'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--status-green)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          {killSwitchActive ? (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 shrink-0" />
          )}
        </button>
      );
    }

    return (
      <div
        className={`rounded-lg border overflow-hidden transition-colors ${
          killSwitchActive
            ? 'border-[var(--status-red-border)] bg-[var(--status-red-bg)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-panel)]/80'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setSafetyExpanded((open) => !open);
            setConfirmingHalt(false);
          }}
          aria-expanded={isSafetyOpen}
          aria-label={`Safety Control · Kill Switch ${killSwitchActive ? 'Halted' : 'Armed'}`}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-elevated)]/50 cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            {killSwitchActive ? (
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-red)] shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
            )}
            <span className="text-[11.5px] font-semibold text-[var(--text-primary)] truncate">
              Safety Control
            </span>
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            <span
              className={`text-[10px] font-mono font-semibold uppercase tracking-wide ${
                killSwitchActive ? 'text-[var(--status-red)]' : 'text-[var(--status-green)]'
              }`}
            >
              {killSwitchActive ? 'Halted' : 'Armed'}
            </span>
            {isSafetyOpen ? (
              <ChevronUp className="w-3 h-3 text-[var(--text-muted)]" />
            ) : (
              <ChevronDown className="w-3 h-3 text-[var(--text-muted)]" />
            )}
          </span>
        </button>

        <div className="px-2.5 pb-1.5 flex items-center justify-between gap-2 text-[10px] font-mono text-[var(--text-muted)]">
          <span className="flex items-center gap-1 truncate">
            {liveTradingEnabled ? (
              <Unlock className="w-2.5 h-2.5 text-[var(--status-amber)] shrink-0" />
            ) : (
              <Lock className="w-2.5 h-2.5 text-[var(--status-green)] shrink-0" />
            )}
            <span className={liveTradingEnabled ? 'text-[var(--status-amber)]' : ''}>
              {liveTradingEnabled ? 'Live Unlocked' : 'Live Locked'}
            </span>
          </span>
          <span className={`tabular-nums shrink-0 ${openIncidentsCount > 0 ? 'text-[var(--status-red)]' : ''}`}>
            {openIncidentsCount} {openIncidentsCount === 1 ? 'alert' : 'alerts'}
          </span>
        </div>

        {isSafetyOpen && (
          <div className="px-2.5 pb-2.5 pt-2 border-t border-[var(--border-subtle)]/80 space-y-2">
            {onToggleKillSwitch ? (
              killSwitchActive ? (
                <button
                  type="button"
                  onClick={() => {
                    void onToggleKillSwitch('RESET', 'Operator reset from sidebar Safety Control');
                    setConfirmingHalt(false);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--status-green)]/35 bg-[var(--status-green)]/10 text-[var(--status-green)] hover:bg-[var(--status-green)]/18 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  <span>Reset Kill Switch</span>
                </button>
              ) : confirmingHalt ? (
                <div className="space-y-1.5">
                  <p className="text-[10px] text-[var(--text-secondary)] leading-snug">
                    Halt all automated &amp; assisted order routing now?
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmingHalt(false)}
                      className="px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onToggleKillSwitch('TRIGGER', 'Manual emergency halt from sidebar Safety Control');
                        setConfirmingHalt(false);
                      }}
                      className="px-2 py-1 rounded-md border border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[10.5px] font-semibold text-[var(--status-red)] hover:brightness-105 cursor-pointer"
                    >
                      Confirm Halt
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingHalt(true)}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[var(--status-red)] hover:brightness-105 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <OctagonX className="w-3 h-3 shrink-0" />
                  <span>Emergency Halt</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleOpenSafety}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[var(--text-primary)] hover:border-[var(--border-strong)] text-[11px] font-medium transition-colors cursor-pointer"
              >
                <ShieldAlert className="w-3 h-3 shrink-0 text-[var(--status-red)]" />
                <span>Open Kill Switch Desk</span>
              </button>
            )}

            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={handleOpenSafety}
                title="Open Risk Desk & Survival Gates"
                className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <ShieldAlert className="w-3 h-3 text-[var(--accent-cyan)]" />
                <span>Risk</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelect('ALERT_CONSOLE')}
                title="Open Alert & Incident Console"
                className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <Bell className={`w-3 h-3 ${openIncidentsCount > 0 ? 'text-[var(--status-red)]' : 'text-[var(--text-muted)]'}`} />
                <span>Alerts</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelect('AUDIT_GOVERNANCE')}
                title="Open Full Audit & Compliance Trail"
                className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3 h-3 text-[var(--status-green)]" />
                <span>Audit</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderGroupList = (isCollapsed: boolean) => (
    <div className="space-y-4">
      {!isCollapsed && (
        <div className="px-2.5 pb-2 border-b border-[var(--border-subtle)] flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.06em] text-[var(--text-muted)]">
          <span>Workspace Directory</span>
          <span className="text-[#22D3EE] tabular-nums">6 · 23</span>
        </div>
      )}
      {filteredGroups.map((group) => (
        <div key={group.id} className="space-y-0.5">
          {!isCollapsed && (
            <div className="px-2.5 pb-1 flex items-center justify-between text-[10.5px] font-semibold text-[var(--text-muted)] tracking-wide">
              <span className="truncate">{group.label}</span>
              <span className="text-[9.5px] font-mono text-[var(--text-muted)]/80 shrink-0 ml-2">
                {group.stageCode}
              </span>
            </div>
          )}
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showIncidentCount = item.id === 'ALERT_CONSOLE' && openIncidentsCount > 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  title={isCollapsed ? `${group.stageCode} · ${item.label}` : undefined}
                  className={`w-full flex items-center ${
                    isCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } py-2 min-h-[36px] rounded-lg text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] cursor-pointer ${
                    isActive
                      ? 'atlas-nav-active text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/60 border border-transparent'
                  }`}
                >
                  <span className={`flex items-center gap-2.5 min-w-0 ${isCollapsed ? '' : 'flex-1'}`}>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[var(--accent-cyan)]' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    )}
                  </span>

                  {!isCollapsed && showIncidentCount && (
                    <span
                      className="text-[11px] font-mono font-semibold tabular-nums text-[var(--status-red)] shrink-0 ml-2"
                      aria-label={`${openIncidentsCount} open alerts`}
                    >
                      {openIncidentsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <>
      {/* Desktop Institutional Navigation Rail — V1.1 calibrated 232px / 64px */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden lg:flex flex-col shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-shell)] backdrop-blur-md transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-[232px]'
        }`}
      >
        <div className="flex-1 overflow-y-auto px-2.5 py-4">
          {renderGroupList(collapsed)}
        </div>

        <div className="border-t border-[var(--border-subtle)] p-2.5 space-y-1.5">
          {renderSafetyControl(collapsed)}

          {/* Reference bottom Filters affordance */}
          {!collapsed && (
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-panel)]/75 overflow-hidden">
              <button
                type="button"
                onClick={() => setFiltersExpanded((p) => !p)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Filter className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Filters</span>
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {filterQuery ? 'Active' : filtersExpanded ? '−' : '+'}
                </span>
              </button>
              {(filtersExpanded || filterQuery) && (
                <div className="px-2 pb-2 pt-0.5">
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Filter screens..."
                    aria-label="Filter navigation destinations"
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-shell)] text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#22D3EE]/50"
                  />
                </div>
              )}
            </div>
          )}

          {notifCtx && (
            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label={`Open notifications (${unreadNotifCount} unread)`}
              aria-pressed={notifDrawerOpen}
              title={collapsed ? `Notifications (${unreadNotifCount} unread)` : 'Open Notifications Table'}
                className={`relative w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'justify-between px-3'
                } py-2 min-h-[36px] rounded-lg text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] whitespace-nowrap cursor-pointer ${
                  notifDrawerOpen
                    ? 'atlas-nav-active text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] bg-[var(--bg-panel)]'
                }`}
              >
                <span className={`flex items-center gap-2.5 min-w-0 ${collapsed ? '' : 'flex-1'}`}>
                  <Inbox
                    className={`w-4 h-4 shrink-0 ${
                      unreadNotifCount > 0 || notifDrawerOpen
                        ? 'text-[var(--accent-cyan)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  />
                  {!collapsed && <span className="truncate">Notifications</span>}
                </span>

                {unreadNotifCount > 0 && (
                  collapsed ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent-cyan)] ring-2 ring-[var(--bg-shell)]"
                    />
                  ) : (
                    <span
                      className="px-1.5 py-0.5 rounded bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] text-[10px] font-mono font-bold tabular-nums shrink-0"
                      aria-label={`${unreadNotifCount} unread notifications`}
                    >
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </span>
                  )
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand workspace sidebar' : 'Collapse workspace sidebar'}
              aria-expanded={!collapsed}
              title="Toggle Sidebar ([)"
              className="w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[36px] rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cyan)] whitespace-nowrap cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4 shrink-0 mx-auto" />
              ) : (
                <>
                  <span className="flex items-center gap-2">
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    <span>Collapse Sidebar</span>
                  </span>
                  <kbd className="text-[10px] font-mono text-[var(--text-muted)] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
                    [
                  </kbd>
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Mobile / Tablet Slide-Over Drawer */}
        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Workspace navigation drawer">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-76 max-w-[85vw] bg-[var(--bg-shell)] border-r border-[var(--border-subtle)] flex flex-col h-full">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                <span className="text-sm font-bold text-[var(--text-primary)] whitespace-nowrap">
                  ATLAS Workspaces
                </span>
                <button
                  ref={mobileCloseBtnRef}
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation drawer"
                  className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-3 py-4">
                {renderGroupList(false)}
              </div>

              <div className="border-t border-[var(--border-subtle)] p-4 space-y-3 text-xs font-mono">
                <div className="font-sans">{renderSafetyControl(false)}</div>

                {notifCtx && (
                  <button
                    type="button"
                    onClick={handleOpenNotifications}
                    aria-label={`Open notifications (${unreadNotifCount} unread)`}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[38px] rounded-lg text-xs font-sans font-medium text-[var(--text-primary)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Inbox
                        className={`w-4 h-4 shrink-0 ${
                          unreadNotifCount > 0
                            ? 'text-[var(--accent-cyan)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      />
                      <span>Notifications</span>
                    </span>
                    {unreadNotifCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--accent-cyan)]/15 text-[var(--accent-cyan)] text-[10px] font-mono font-bold tabular-nums">
                        {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                      </span>
                    )}
                  </button>
                )}

                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Daily P&amp;L</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      dailyPnL >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
                    }`}
                  >
                    {formatSignedUsd(dailyPnL, 2)}
                  </span>
                </div>

                {user ? (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMobile();
                        openAuthModal('SECURITY');
                      }}
                      className="text-[var(--accent-cyan)] font-semibold hover:underline truncate cursor-pointer"
                    >
                      {roleLabel} · {mfaEnabled || authProvider === 'firebase' ? 'Verified' : 'MFA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCloseMobile();
                        void signOut();
                      }}
                      className="flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobile();
                      openAuthModal('SIGN_IN');
                    }}
                    disabled={signingIn}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--accent-cyan)] font-semibold whitespace-nowrap disabled:opacity-50 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{signingIn ? 'Signing In...' : 'Sign In'}</span>
                  </button>
                )}
              </div>
            </aside>
        </div>
      )}
    </>
  );
};
