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
    <header className="sticky top-0 z-40 h-12 sm:h-[52px] flex items-center bg-[var(--bg-shell)] border-b border-[var(--border-subtle)]">
      <div className="w-full flex items-center justify-between gap-3 px-3.5 sm:px-5">
        {/* Zone 1: Brand Wordmark & Contextual Workspace Breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
          {onToggleMobileNav && (
            <button
              type="button"
              onClick={onToggleMobileNav}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileNavOpen}
              className="lg:hidden p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center shrink-0"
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
            className="atlas-display-title text-[15px] sm:text-[16px] text-[var(--text-primary)] hover:text-[var(--accent-cyan)] transition-colors whitespace-nowrap shrink-0"
          >
            ATLAS Command Centre
          </a>

          <nav
            aria-label="Current workspace breadcrumb"
            className="hidden md:flex items-center gap-2 text-xs text-[var(--text-muted)] min-w-0 overflow-hidden"
          >
            {activeEadiModule && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-mono text-[var(--accent-cyan)] whitespace-nowrap">
                  M{String(activeEadiModule.moduleNumber).padStart(2, '0')}
                </span>
              </>
            )}
            <span aria-hidden="true">/</span>
            <span className="truncate whitespace-nowrap text-[var(--text-secondary)]">{breadcrumb.groupLabel}</span>
            <span aria-hidden="true">/</span>
            <span className="text-[var(--text-primary)] font-semibold truncate whitespace-nowrap">
              {breadcrumb.screenLabel}
            </span>
          </nav>

          <div className="hidden 2xl:flex items-center gap-2.5 pl-3 ml-1 border-l border-[var(--border-subtle)] text-[11px] font-mono whitespace-nowrap shrink-0">
            <span
              className={`font-semibold flex items-center gap-1.5 ${
                liveTradingEnabled ? 'text-[var(--status-amber)]' : 'text-[var(--status-green)]'
              }`}
              title="ATLAS_LIVE_TRADING_ENABLED=false"
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span>{liveTradingEnabled ? 'LIVE UNLOCKED' : 'L0 Shadow/Paper · Live Locked'}</span>
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-secondary)] tabular-nums">{clockText}</span>
          </div>
        </div>

        {/* Zone 2: Primary Operator Utilities, Live P&L, Account & Kill Switch */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />

          <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)]">
            {onOpenCopilot && (
              <button
                type="button"
                onClick={onOpenCopilot}
                title="Open ATLAS Intelligence Copilot"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent-cyan)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bot className="w-3.5 h-3.5 text-[var(--accent-cyan)] shrink-0" />
                <span>Copilot</span>
              </button>
            )}

            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Quick Jump across Pipeline Workspaces & Assets (Ctrl+K)"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[var(--accent-cyan)] shrink-0" />
                <span>Jump</span>
                <span className="hidden lg:inline text-[10px] font-mono text-[var(--text-muted)]">Ctrl+K</span>
              </button>
            )}

            {onOpenInvestigation && (
              <button
                type="button"
                onClick={onOpenInvestigation}
                title="Open Cross-Cutting Investigation Drawer"
                className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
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
              className="hidden md:flex items-center justify-center px-2.5 py-1.5 min-h-[34px] text-xs font-mono rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              className="flex items-center justify-center px-2.5 py-1.5 min-h-[34px] text-xs font-mono rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {themeCtx.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-[var(--brand-gold)] shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-[var(--accent-blue)] shrink-0" />
              )}
            </button>
          )}

          <div className="hidden md:flex items-center gap-2 px-2.5 py-1 text-xs font-mono text-[var(--text-muted)] whitespace-nowrap border-l border-[var(--border-subtle)] ml-0.5">
            <span>Paper P&amp;L</span>
            <span
              className={`font-semibold tabular-nums ${
                dailyPnL >= 0 ? 'text-[var(--status-green)]' : 'text-[var(--status-red)]'
              }`}
            >
              {formatSignedUsd(dailyPnL, 2)}
            </span>
          </div>

          {user ? (
            <div className="hidden sm:flex items-center gap-1 text-xs font-mono text-[var(--text-secondary)] whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => openAuthModal('SECURITY')}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)] text-[var(--text-primary)] font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[34px] cursor-pointer"
                title={user.email || 'Operator Security & MFA'}
              >
                <ShieldCheck
                  className={`w-3.5 h-3.5 shrink-0 ${
                    mfaEnabled || authProvider === 'firebase' ? 'text-[var(--status-green)]' : 'text-[var(--accent-cyan)]'
                  }`}
                />
                <span>{roleLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex items-center justify-center p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors shrink-0 min-h-[34px] cursor-pointer"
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
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)] text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>{signingIn ? 'Signing In...' : 'Sign In'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenKillSwitch}
            aria-label={
              killSwitchActive
                ? 'Kill Switch: HALTED — Open safety controls'
                : 'Kill Switch: Armed — Open safety controls'
            }
            title={
              killSwitchActive
                ? 'Kill Switch: HALTED — Click to manage recovery in Risk Desk'
                : 'Kill Switch: Armed — Click to open Risk & Safety controls'
            }
            className={`relative flex items-center justify-center p-2 min-h-[34px] min-w-[34px] rounded-lg transition-colors shrink-0 cursor-pointer ${
              killSwitchActive
                ? 'border border-[var(--status-red-border)] bg-[var(--status-red-bg)] text-[var(--status-red)] hover:brightness-105'
                : 'border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--status-green)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            {killSwitchActive ? (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
