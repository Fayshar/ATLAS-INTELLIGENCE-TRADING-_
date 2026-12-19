import React, { useEffect, useState } from 'react';
import { DeskTab } from '../types/atlas';
import { EADI_PRIMARY_MODULES } from '../domain/architectureSpecsCatalog';
import { getScreenBreadcrumb } from './WorkspaceSidebar';
import {
  Bot,
  Compass,
  Keyboard,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOptionalTheme } from '../contexts/ThemeContext';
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
  onOpenShortcuts?: () => void;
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
  onOpenShortcuts,
}) => {
  const { user, roleLabel, mfaEnabled, authProvider, signingIn, openAuthModal, signOut } = useAuth();
  const themeCtx = useOptionalTheme();
  const breadcrumb = getScreenBreadcrumb(activeTab);
  const activeEadiModule = EADI_PRIMARY_MODULES.find((m) => m.mappedDeskTabs.includes(activeTab));
  const [clockText, setClockText] = useState<string>(() => formatDualClock(new Date()));

  useEffect(() => {
    const id = setInterval(() => setClockText(formatDualClock(new Date())), 15_000);
    return () => clearInterval(id);
  }, []);

  return (
    <header className="sticky top-0 z-40 atlas-header-surface backdrop-blur-xl shadow-[0_8px_28px_-16px_rgba(0,0,0,0.42)]">
      <div className="flex items-center justify-between gap-4 px-5 sm:px-7 py-3">
        {/* Zone 1: Brand Wordmark & Contextual Workspace Breadcrumb */}
        <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden">
          {onToggleMobileNav && (
            <button
              type="button"
              onClick={onToggleMobileNav}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden p-2 rounded-lg atlas-glass-subnode text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-300 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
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
            className="atlas-display-title text-[16px] sm:text-[17px] text-slate-900 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-white dark:via-blue-100 dark:to-blue-400 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            ATLAS Command Centre
          </a>

          <nav
            aria-label="Current workspace breadcrumb"
            className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0 overflow-hidden"
          >
            {activeEadiModule && (
              <>
                <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">/</span>
                <span className="font-mono text-blue-700 dark:text-blue-300 whitespace-nowrap">
                  M{String(activeEadiModule.moduleNumber).padStart(2, '0')}
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">/</span>
            <span className="truncate whitespace-nowrap text-slate-600 dark:text-slate-300">{breadcrumb.groupLabel}</span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">/</span>
            <span className="text-blue-800 dark:text-blue-200 font-semibold truncate whitespace-nowrap">
              {breadcrumb.screenLabel}
            </span>
          </nav>

          <div className="hidden 2xl:flex items-center gap-2.5 pl-3 ml-1 border-l border-slate-200 dark:border-slate-700/60 text-[11px] font-mono whitespace-nowrap shrink-0">
            <span
              className={`font-semibold flex items-center gap-1.5 ${
                liveTradingEnabled ? 'text-blue-700 dark:text-blue-300' : 'text-emerald-700 dark:text-emerald-400'
              }`}
              title="ATLAS_LIVE_TRADING_ENABLED=false"
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span>{liveTradingEnabled ? 'LIVE UNLOCKED' : 'L0 Shadow/Paper · Live Locked'}</span>
            </span>
            <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">·</span>
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">{clockText}</span>
          </div>
        </div>

        {/* Zone 2: Primary Operator Utilities, Live P&L, Account & Kill Switch */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />

          <div className="hidden sm:flex items-center gap-1 p-1 rounded-lg atlas-segmented-group">
            {onOpenCopilot && (
              <button
                type="button"
                onClick={onOpenCopilot}
                title="Open ATLAS Intelligence Copilot"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-blue-800 dark:text-blue-200 hover:bg-blue-500/15 transition-colors whitespace-nowrap shrink-0"
              >
                <Bot className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
                <span>Copilot</span>
              </button>
            )}

            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Quick Jump across Pipeline Workspaces & Assets (Ctrl+K)"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-200 hover:bg-blue-500/10 transition-colors whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5 text-blue-700 dark:text-blue-300 shrink-0" />
                <span>Jump</span>
                <span className="hidden lg:inline text-[10px] font-mono text-slate-500">Ctrl+K</span>
              </button>
            )}

            {onOpenInvestigation && (
              <button
                type="button"
                onClick={onOpenInvestigation}
                title="Open Cross-Cutting Investigation Drawer"
                className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-200 hover:bg-blue-500/10 transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Inspect</span>
              </button>
            )}
          </div>

          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              aria-label="Open keyboard shortcuts"
              title="Keyboard Shortcuts (?)"
              className="hidden md:flex items-center justify-center px-2.5 py-1.5 min-h-[36px] text-xs font-mono rounded-lg atlas-glass-subnode text-slate-600 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Keyboard className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}

          {themeCtx && (
            <button
              type="button"
              onClick={themeCtx.toggleTheme}
              aria-label={`Switch to ${themeCtx.theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Theme: ${themeCtx.theme.toUpperCase()} (Click to toggle)`}
              className="flex items-center justify-center px-2.5 py-1.5 min-h-[36px] text-xs font-mono rounded-lg atlas-glass-subnode text-slate-600 dark:text-slate-300 hover:text-blue-800 dark:hover:text-blue-200 transition-colors whitespace-nowrap shrink-0"
            >
              {themeCtx.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-blue-300 shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              )}
            </button>
          )}

          <div className="hidden md:flex items-center gap-2 px-2.5 py-1 text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap border-l border-slate-300/70 dark:border-slate-700/60 ml-0.5">
            <span>Paper P&amp;L</span>
            <span
              className={`font-semibold tabular-nums ${
                dailyPnL >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {formatSignedUsd(dailyPnL, 2)}
            </span>
          </div>

          {user ? (
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => openAuthModal('SECURITY')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-blue-800 dark:text-blue-200 font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
                title={user.email || 'Operator Security & MFA'}
              >
                <ShieldCheck
                  className={`w-3.5 h-3.5 shrink-0 ${
                    mfaEnabled || authProvider === 'firebase' ? 'text-emerald-600 dark:text-emerald-400' : 'text-blue-600 dark:text-blue-400'
                  }`}
                />
                <span>{roleLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex items-center justify-center p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-500/10 transition-colors shrink-0 min-h-[36px]"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('SIGN_IN')}
              disabled={signingIn}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg atlas-glass-subnode text-slate-800 dark:text-slate-200 hover:text-blue-800 dark:hover:text-blue-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>{signingIn ? 'Signing In...' : 'Sign In'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenKillSwitch}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              killSwitchActive
                ? 'bg-rose-700 hover:bg-rose-600 text-white shadow-[0_0_22px_-4px_rgba(225,29,72,0.55)]'
                : 'atlas-glass-subnode border-rose-500/35 hover:border-rose-500 text-rose-700 dark:text-rose-200'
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
