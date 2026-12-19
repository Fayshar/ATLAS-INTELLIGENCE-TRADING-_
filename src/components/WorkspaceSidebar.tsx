import React, { useRef } from 'react';
import { DeskTab } from '../types/atlas';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Cpu,
  Database,
  FileSearch,
  FileSpreadsheet,
  FlaskConical,
  Grid,
  Inbox,
  LayoutDashboard,
  LineChart,
  MessageSquare,
  Network,
  Server,
  ShieldAlert,
  ShieldCheck,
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
}) => {
  const { user, roleLabel, mfaEnabled, authProvider, signingIn, openAuthModal, signOut } = useAuth();
  const notifCtx = useOptionalNotifications();
  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  useDialogA11y(mobileOpen, onCloseMobile, mobileCloseBtnRef);

  const unreadNotifCount = notifCtx?.unreadCount ?? 0;
  const notifDrawerOpen = notifCtx?.drawerOpen ?? false;

  const handleOpenNotifications = () => {
    notifCtx?.setDrawerOpen(true);
    onCloseMobile();
  };

  const handleSelect = (tab: DeskTab) => {
    onTabChange(tab);
    onCloseMobile();
  };

  const renderGroupList = (isCollapsed: boolean) => (
    <div className="space-y-5">
      {!isCollapsed && (
        <div className="px-3 pb-3 border-b border-slate-300/70 dark:border-slate-700/60 flex items-center justify-between atlas-kicker text-[10px] text-slate-500 dark:text-slate-400">
          <span>Workspace Directory</span>
          <span className="text-blue-700 dark:text-blue-300 tabular-nums">6 · 23</span>
        </div>
      )}
      {WORKSPACE_GROUPS.map((group) => (
        <div key={group.id} className="space-y-1">
          {!isCollapsed && (
            <div className="px-3 pb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 tracking-wide">
              <span className="truncate">{group.label}</span>
              <span className="text-[10px] font-mono text-blue-700/80 dark:text-blue-400/75 shrink-0 ml-2">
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
                  } py-2 min-h-[36px] rounded-lg text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    isActive
                      ? 'atlas-nav-active text-blue-800 dark:text-blue-200 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-blue-500/5 border border-transparent'
                  }`}
                >
                  <span className={`flex items-center gap-2.5 min-w-0 ${isCollapsed ? '' : 'flex-1'}`}>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-blue-700 dark:text-blue-300' : 'text-slate-500 dark:text-slate-500'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    )}
                  </span>

                  {!isCollapsed && showIncidentCount && (
                    <span
                      className="text-[11px] font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400 shrink-0 ml-2"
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
      {/* Desktop Institutional Navigation Rail */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-slate-700/60 bg-white/85 dark:bg-[#0b0f17]/90 backdrop-blur-md transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-68'
        }`}
      >
        <div className="flex-1 overflow-y-auto px-3 py-5">
          {renderGroupList(collapsed)}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-700/60 p-3 space-y-1.5">
          {notifCtx && (
            <button
              type="button"
              onClick={handleOpenNotifications}
              aria-label={`Open notifications (${unreadNotifCount} unread)`}
              aria-pressed={notifDrawerOpen}
              title={collapsed ? `Notifications (${unreadNotifCount} unread)` : 'Open Notifications Table'}
              className={`relative w-full flex items-center ${
                collapsed ? 'justify-center px-2' : 'justify-between px-3'
              } py-2 min-h-[36px] rounded-lg text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 whitespace-nowrap ${
                notifDrawerOpen
                  ? 'atlas-nav-active text-blue-800 dark:text-blue-200 font-semibold'
                  : 'text-slate-700 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-200 hover:bg-blue-500/8 border border-slate-200/80 dark:border-slate-700/60 bg-slate-50/70 dark:bg-slate-900/50'
              }`}
            >
              <span className={`flex items-center gap-2.5 min-w-0 ${collapsed ? '' : 'flex-1'}`}>
                <Inbox
                  className={`w-4 h-4 shrink-0 ${
                    unreadNotifCount > 0 || notifDrawerOpen
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                {!collapsed && <span className="truncate">Notifications</span>}
              </span>

              {unreadNotifCount > 0 && (
                collapsed ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-500 ring-2 ring-white dark:ring-[#0b0f17]"
                  />
                ) : (
                  <span
                    className="px-1.5 py-0.5 rounded bg-blue-600/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-bold tabular-nums shrink-0"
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
            className="w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[36px] rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-800 dark:hover:text-blue-200 hover:bg-blue-500/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 whitespace-nowrap"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4 shrink-0 mx-auto" />
            ) : (
              <>
                <span className="flex items-center gap-2">
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span>Collapse Sidebar</span>
                </span>
                <kbd className="text-[10px] font-mono text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded border border-slate-300 dark:border-blue-500/25">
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
          <aside className="relative z-10 w-76 max-w-[85vw] bg-[#f8fafc] dark:bg-[#0b0f17] backdrop-blur-xl border-r border-slate-200 dark:border-slate-700/60 flex flex-col h-full">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700/60">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                ATLAS Workspaces
              </span>
              <button
                ref={mobileCloseBtnRef}
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation drawer"
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-500/10 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4">
              {renderGroupList(false)}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700/60 p-4 space-y-3 text-xs font-mono">
              {notifCtx && (
                <button
                  type="button"
                  onClick={handleOpenNotifications}
                  aria-label={`Open notifications (${unreadNotifCount} unread)`}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[38px] rounded-lg text-xs font-sans font-medium text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 hover:bg-blue-500/8 transition-colors whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Inbox
                      className={`w-4 h-4 shrink-0 ${
                        unreadNotifCount > 0
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <span>Notifications</span>
                  </span>
                  {unreadNotifCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-blue-600/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-bold tabular-nums">
                      {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                    </span>
                  )}
                </button>
              )}

              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>Daily P&amp;L</span>
                <span
                  className={`font-semibold tabular-nums ${
                    dailyPnL >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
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
                    className="text-blue-800 dark:text-blue-300 font-semibold hover:underline truncate"
                  >
                    {roleLabel} · {mfaEnabled || authProvider === 'firebase' ? 'Verified' : 'MFA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobile();
                      void signOut();
                    }}
                    className="flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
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
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg atlas-glass-subnode text-blue-800 dark:text-blue-200 font-semibold whitespace-nowrap disabled:opacity-50"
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
