import React, { useEffect, useState } from 'react';
import { DeskTab } from '../types/atlas';
import { EADI_PRIMARY_MODULES } from '../domain/architectureSpecsCatalog';
import { getScreenBreadcrumb } from './WorkspaceSidebar';
import {
  Bell,
  Bot,
  Compass,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOptionalNotifications } from '../contexts/NotificationContext';
import { PWAInstallButton } from './PWAInstallButton';
import { formatDualClock, formatSignedUsd } from '../lib/formatters';

interface HeaderProps {
  activeTab: DeskTab;
  onTabChange: (tab: DeskTab) => void;
  killSwitchActive: boolean;
  liveTradingEnabled?: boolean;
  onOpenKillSwitch: () => void;
  dailyPnL: number;
  mobileNavOpen?: boolean;
  onToggleMobileNav?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenInvestigation?: () => void;
  onOpenCopilot?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onTabChange,
  killSwitchActive,
  liveTradingEnabled = false,
  onOpenKillSwitch,
  dailyPnL,
  mobileNavOpen = false,
  onToggleMobileNav,
  onOpenCommandPalette,
  onOpenInvestigation,
  onOpenCopilot,
}) => {
  const { user, roleLabel, mfaEnabled, authProvider, signingIn, openAuthModal, signOut } = useAuth();
  const notifCtx = useOptionalNotifications();
  const breadcrumb = getScreenBreadcrumb(activeTab);
  const activeEadiModule = EADI_PRIMARY_MODULES.find((m) => m.mappedDeskTabs.includes(activeTab));
  const [clockText, setClockText] = useState<string>(() => formatDualClock(new Date()));

  useEffect(() => {
    const id = setInterval(() => setClockText(formatDualClock(new Date())), 15_000);
    return () => clearInterval(id);
  }, []);

  const unreadCount = notifCtx?.unreadCount ?? 0;

  return (
    <header className="sticky top-0 z-40 bg-[#050c1d]/88 border-b border-cyan-500/20 backdrop-blur-xl shadow-[0_6px_24px_-8px_rgba(2,6,23,0.85)]">
      <div className="flex items-center justify-between gap-3 sm:gap-5 px-4 sm:px-6 py-2.5">
        {/* Zone 1: Mobile Toggle + Brand + Breadcrumb + Independent Safety Controls */}
        <div className="flex items-center gap-3 min-w-0">
          {onToggleMobileNav && (
            <button
              type="button"
              onClick={onToggleMobileNav}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden p-2 rounded-lg atlas-glass-subnode text-slate-300 hover:text-cyan-300 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          )}

          <a
            href="#command-centre"
            onClick={(e) => {
              e.preventDefault();
              onTabChange('COMMAND_CENTRE');
            }}
            className="text-base font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-slate-100 via-cyan-100 to-teal-300 hover:from-cyan-200 hover:to-teal-200 transition-colors whitespace-nowrap shrink-0"
          >
            ATLAS Command Centre
          </a>

          <nav
            aria-label="Current workspace breadcrumb"
            className="hidden md:flex items-center gap-2 text-xs text-slate-400 min-w-0"
          >
            {activeEadiModule && (
              <>
                <span aria-hidden="true" className="text-slate-600">/</span>
                <span className="font-mono text-cyan-300 whitespace-nowrap">
                  M{String(activeEadiModule.moduleNumber).padStart(2, '0')}
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-600">/</span>
            <span className="truncate whitespace-nowrap text-slate-300">{breadcrumb.groupLabel}</span>
            <span aria-hidden="true" className="text-slate-600">/</span>
            <span className="text-cyan-200 font-medium truncate whitespace-nowrap">
              {breadcrumb.screenLabel}
            </span>
          </nav>

          {/* Independent Safety Control Indicators: Mode / Live Lock / Dual Clock */}
          <div className="hidden xl:flex items-center gap-2 pl-2.5 border-l border-cyan-500/20 text-[11px] font-mono whitespace-nowrap shrink-0">
            <span className="text-emerald-400 font-semibold flex items-center gap-1" title="ATLAS_LIVE_TRADING_ENABLED=false">
              <Lock className="w-3 h-3 shrink-0" />
              <span>{liveTradingEnabled ? 'LIVE UNLOCKED' : 'L0 Shadow/Paper · Live Locked'}</span>
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400 tabular-nums">{clockText}</span>
          </div>
        </div>

        {/* Zone 2: Copilot + Notifications + PWA + Investigation + Jump + PnL + Account + Kill Switch */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />

          {onOpenCopilot && (
            <button
              type="button"
              onClick={onOpenCopilot}
              title="Open ATLAS Intelligence Copilot"
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-mono rounded-lg atlas-glass-subnode border-cyan-500/35 text-cyan-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Copilot</span>
            </button>
          )}

          {notifCtx && (
            <button
              type="button"
              onClick={() => notifCtx.focusNotificationBox()}
              aria-label={`Open notification box (${unreadCount} unread)`}
              title={`Notification Box (${unreadCount} unread)`}
              className="relative flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-mono rounded-lg atlas-glass-subnode text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Bell className={`w-3.5 h-3.5 shrink-0 ${unreadCount > 0 ? 'text-amber-300' : 'text-cyan-300'}`} />
              {unreadCount > 0 && (
                <span className="text-[10px] font-bold text-amber-300 tabular-nums">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}

          {onOpenInvestigation && (
            <button
              type="button"
              onClick={onOpenInvestigation}
              title="Open Cross-Cutting Investigation Drawer"
              className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-mono rounded-lg atlas-glass-subnode text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Inspect</span>
            </button>
          )}

          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Quick Jump across Pipeline Workspaces & Assets (Ctrl+K)"
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-mono rounded-lg atlas-glass-subnode text-slate-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Jump</span>
              <span className="hidden lg:inline text-[10px] text-slate-500">Ctrl+K</span>
            </button>
          )}

          <div className="hidden md:flex items-center gap-1.5 text-xs font-mono text-slate-400 whitespace-nowrap pl-1">
            <span>Paper P&amp;L</span>
            <span
              className={`font-semibold tabular-nums ${
                dailyPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatSignedUsd(dailyPnL, 2)}
            </span>
          </div>

          {user ? (
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono text-slate-300 whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => openAuthModal('SECURITY')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-cyan-300 font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[34px]"
                title={user.email || 'Operator Security & MFA'}
              >
                <ShieldCheck
                  className={`w-3.5 h-3.5 shrink-0 ${
                    mfaEnabled || authProvider === 'firebase' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                />
                <span>{roleLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex items-center gap-1 px-1.5 py-1.5 text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('SIGN_IN')}
              disabled={signingIn}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-lg atlas-glass-subnode text-slate-200 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>{signingIn ? 'Signing In...' : 'Sign In'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenKillSwitch}
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              killSwitchActive
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-[0_0_20px_-4px_rgba(244,63,94,0.65)]'
                : 'atlas-glass-subnode border-rose-500/25 hover:border-rose-400 hover:text-rose-300 text-slate-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>{killSwitchActive ? 'Kill Switch: HALTED' : 'Kill Switch: NORMAL'}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
