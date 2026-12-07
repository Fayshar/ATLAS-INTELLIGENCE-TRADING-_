import React, { useEffect } from 'react';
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
    id: 'stage_01_sources',
    stageCode: 'SRC',
    label: 'Data Sources',
    items: [
      { id: 'MARKET_HEATMAP', label: 'Market Heatmap', icon: Grid },
      { id: 'MARKET_OBSERVATORY', label: 'Observatory', icon: LineChart },
    ],
  },
  {
    id: 'stage_02_ingestion',
    stageCode: 'ING',
    label: 'Ingestion Bus',
    items: [
      { id: 'INSTRUMENT_MASTER', label: 'Instrument Master', icon: Database },
    ],
  },
  {
    id: 'stage_03_features',
    stageCode: 'FTR',
    label: 'Feature Store',
    items: [
      { id: 'ARATE_ENGINE', label: 'ARATE Engine', icon: Activity },
      { id: 'QUANTITATIVE_RESEARCH', label: 'Quantitative Research', icon: BarChart3 },
    ],
  },
  {
    id: 'stage_04_training',
    stageCode: 'TRN',
    label: 'Model Training',
    items: [
      { id: 'STRATEGY_LAB', label: 'Strategy Lab', icon: FlaskConical },
    ],
  },
  {
    id: 'stage_05_inference',
    stageCode: 'INF',
    label: 'Model Inference',
    items: [
      { id: 'AI_INTELLIGENCE', label: 'AI Intelligence', icon: Bot },
      { id: 'BROKER_DASHBOARD', label: 'Brokers & Edge', icon: Server },
    ],
  },
  {
    id: 'stage_06_decision',
    stageCode: 'DEC',
    label: 'Prediction & Decision',
    items: [
      { id: 'COMMAND_CENTRE', label: 'Command Centre', icon: LayoutDashboard },
      { id: 'EXECUTION_DESK', label: 'Execution Desk', icon: Cpu },
      { id: 'RISK_CAPITAL', label: 'Risk Desk', icon: ShieldAlert },
      { id: 'CLOUD_AUTONOMY', label: 'Cloud Autonomy', icon: Cloud },
    ],
  },
  {
    id: 'cross_retraining',
    stageCode: 'RL',
    label: 'Retraining & Attribution',
    items: [
      { id: 'PNL_FORENSICS', label: 'PnL Forensics (PF01-16)', icon: FileSearch },
      { id: 'URA_LEDGER', label: 'URA Ledger', icon: FileSpreadsheet },
    ],
  },
  {
    id: 'cross_observability',
    stageCode: 'OBS',
    label: 'Observability & Governance',
    items: [
      { id: 'TOPOLOGY', label: 'Architecture Topology', icon: Network },
      { id: 'ALERT_CONSOLE', label: 'Alert Console', icon: Bell },
      { id: 'SMS_MONITOR', label: 'SMS Monitor', icon: MessageSquare },
      { id: 'SAGA_SEQUENCE', label: 'Saga Sequence', icon: Workflow },
      { id: 'CODEBASE_DDD', label: '10-Division Blueprint', icon: BookOpen },
      { id: 'SYSTEM_ADMIN', label: 'Control Plane', icon: Server },
      { id: 'VERIFICATION_CENTER', label: 'Verify & ID', icon: ShieldCheck },
      { id: 'SHARED_COLLAB', label: 'Shared Collaboration', icon: Users },
      { id: 'AUDIT_GOVERNANCE', label: 'Full Audit & Compliance', icon: ShieldCheck },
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
    stageCode: 'DEC',
    groupLabel: 'Prediction & Decision',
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

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMobile();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const handleSelect = (tab: DeskTab) => {
    onTabChange(tab);
    onCloseMobile();
  };

  const renderGroupList = (isCollapsed: boolean) => (
    <div className="space-y-4">
      {!isCollapsed && (
        <div className="px-3 pb-2.5 border-b border-cyan-500/15 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
          <span>6-Stage Pipeline</span>
          <span className="text-cyan-300 tabular-nums">11 Modules · 23 Views</span>
        </div>
      )}
      {WORKSPACE_GROUPS.map((group) => (
        <div key={group.id} className="space-y-1">
          {!isCollapsed && (
            <div className="px-3 pb-1 flex items-center justify-between text-[11px] font-semibold text-slate-400 tracking-wide">
              <span className="truncate">{group.label}</span>
              <span className="text-[10px] font-mono text-cyan-400/70 shrink-0 ml-2">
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
                  } py-2 min-h-[36px] rounded-lg text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    isActive
                      ? 'atlas-nav-active text-cyan-200 font-semibold'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <span className={`flex items-center gap-2.5 min-w-0 ${isCollapsed ? '' : 'flex-1'}`}>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-cyan-300' : 'text-slate-500'
                      }`}
                    />
                    {!isCollapsed && (
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    )}
                  </span>

                  {!isCollapsed && showIncidentCount && (
                    <span
                      className="text-[11px] font-mono font-semibold tabular-nums text-rose-400 shrink-0 ml-2"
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
      {/* Desktop Obsidian-Glass Pipeline Rail */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden lg:flex flex-col shrink-0 border-r border-cyan-500/15 bg-[#050d1e]/85 backdrop-blur-md transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-68'
        }`}
      >
        <div className="flex-1 overflow-y-auto px-2.5 py-4">
          {renderGroupList(collapsed)}
        </div>

        <div className="border-t border-cyan-500/15 p-2.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand workspace sidebar' : 'Collapse workspace sidebar'}
            aria-expanded={!collapsed}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 min-h-[36px] rounded-lg text-xs font-medium text-slate-400 hover:text-cyan-200 hover:bg-white/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 whitespace-nowrap"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4 shrink-0" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>Collapse Sidebar</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Workspace navigation drawer">
          <div
            className="fixed inset-0 bg-[#020612]/80 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-76 max-w-[85vw] bg-[#060f23]/95 backdrop-blur-xl border-r border-cyan-500/20 flex flex-col h-full">
            <div className="flex items-center justify-between px-4 py-3 border-b border-cyan-500/15">
              <span className="text-sm font-bold text-slate-100 whitespace-nowrap">
                Pipeline Workspaces
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation drawer"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-4">
              {renderGroupList(false)}
            </div>

            <div className="border-t border-cyan-500/15 p-4 space-y-3 text-xs font-mono">
              <div className="flex items-center justify-between text-slate-400">
                <span>Daily P&amp;L</span>
                <span
                  className={`font-semibold tabular-nums ${
                    dailyPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {dailyPnL >= 0 ? '+' : ''}$
                  {dailyPnL.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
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
                    className="text-cyan-300 font-semibold hover:underline truncate"
                  >
                    {roleLabel} · {mfaEnabled || authProvider === 'firebase' ? 'Verified' : 'MFA'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobile();
                      void signOut();
                    }}
                    className="flex items-center gap-1 text-slate-300 hover:text-white whitespace-nowrap shrink-0"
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
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg atlas-glass-subnode text-cyan-300 font-semibold whitespace-nowrap disabled:opacity-50"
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
