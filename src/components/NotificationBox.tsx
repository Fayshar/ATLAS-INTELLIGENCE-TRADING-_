import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Inbox,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DeskTab } from '../types/atlas';
import {
  useOptionalNotifications,
  type AtlasNotification,
  type NotificationCategory,
  type NotificationSeverity,
} from '../contexts/NotificationContext';

interface NotificationBoxProps {
  onNavigateTab: (tab: DeskTab) => void;
  onInspectWithCopilot: (notif: AtlasNotification) => void;
}

const CATEGORIES: Array<{ id: 'ALL' | NotificationCategory; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'INCIDENT', label: 'Incidents' },
  { id: 'TRADE', label: 'Trades' },
  { id: 'RISK', label: 'Risk' },
  { id: 'AI', label: 'AI Intel' },
  { id: 'APP', label: 'App' },
];

const SEVERITY_STYLES: Record<NotificationSeverity, string> = {
  CRITICAL: 'text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/30',
  WARNING: 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/30',
  SUCCESS: 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
  INFO: 'text-blue-700 dark:text-blue-300 bg-blue-500/10 border-blue-500/30',
};

export const NotificationBox: React.FC<NotificationBoxProps> = ({
  onNavigateTab,
  onInspectWithCopilot,
}) => {
  const ctx = useOptionalNotifications();
  const [filterCat, setFilterCat] = useState<'ALL' | NotificationCategory>('ALL');
  const boxRef = useRef<HTMLElement | null>(null);

  const boxFocusSeq = ctx?.boxFocusSeq ?? 0;

  useEffect(() => {
    if (boxFocusSeq > 0 && boxRef.current && typeof boxRef.current.scrollIntoView === 'function') {
      boxRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [boxFocusSeq]);

  if (!ctx) return null;

  const {
    notifications,
    unreadCount,
    boxExpanded,
    setBoxExpanded,
    preferences,
    updatePreferences,
    toggleCategoryPref,
    markRead,
    markAllRead,
    clearNotifications,
  } = ctx;

  const visible = notifications.filter((n) => filterCat === 'ALL' || n.category === filterCat);
  const latestNotif = notifications[0] ?? null;

  return (
    <section
      id="atlas-notification-box"
      ref={boxRef}
      aria-label="Notification Box"
      className="atlas-glass-panel rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700/60"
    >
      {/* Notification Box Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between flex-wrap gap-3 bg-slate-50/70 dark:bg-[#0b0f17]/70">
        <div className="flex items-center gap-2.5 min-w-0">
          <Inbox className="w-4 h-4 text-blue-600 dark:text-blue-300 shrink-0" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Notification Box
          </h2>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
            · {notifications.length} logged · {unreadCount} unread
          </span>
          <span className="hidden md:inline-block text-[11px] font-mono text-emerald-700 dark:text-emerald-300/90 whitespace-nowrap">
            · In-Box Only · No Screen Popups
          </span>
          {!boxExpanded && latestNotif && (
            <span className="hidden lg:inline-block text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[380px]">
              · Latest: [{latestNotif.category}] {latestNotif.title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={() => updatePreferences({ audioChimeEnabled: !preferences.audioChimeEnabled })}
            title="Toggle optional audio chime for incoming alerts"
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
              preferences.audioChimeEnabled
                ? 'atlas-nav-active text-blue-700 dark:text-blue-200'
                : 'atlas-glass-subnode text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {preferences.audioChimeEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>Chime</span>
          </button>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-blue-700 dark:text-blue-300 hover:text-blue-600 dark:hover:text-blue-200 flex items-center gap-1 whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Read all</span>
            </button>
          )}

          {notifications.length > 0 && (
            <button
              type="button"
              onClick={clearNotifications}
              className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-slate-600 dark:text-slate-300 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-300 flex items-center gap-1 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setBoxExpanded((open) => !open)}
            aria-expanded={boxExpanded}
            className="px-2.5 py-1.5 rounded-lg atlas-glass-subnode text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
          >
            {boxExpanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Minimize</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Open Box</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Expandable Notification Table Body */}
      {boxExpanded && (
        <div className="flex flex-col">
          {/* Filters & Category Subscription Toggles */}
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between flex-wrap gap-3 text-xs font-mono bg-slate-50/40 dark:bg-slate-900/30">
            <div className="atlas-segmented-group overflow-x-auto">
              {CATEGORIES.map((cat) => {
                const active = filterCat === cat.id;
                const count =
                  cat.id === 'ALL'
                    ? notifications.length
                    : notifications.filter((n) => n.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setFilterCat(cat.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-200 font-semibold border border-blue-500/35'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
              <span>Capture:</span>
              {(['INCIDENT', 'TRADE', 'RISK', 'AI', 'APP'] as NotificationCategory[]).map((cat) => {
                const enabled = preferences.categories[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategoryPref(cat)}
                    title={`Toggle ${cat} notifications`}
                    className={`hover:underline whitespace-nowrap ${
                      enabled
                        ? 'text-slate-800 dark:text-slate-200 font-medium'
                        : 'text-slate-400 dark:text-slate-600 line-through'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Notification Table */}
          <div className="max-h-80 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100/95 dark:bg-[#0b0f17]/95 border-b border-slate-200 dark:border-slate-700/60">
                <tr className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th scope="col" className="py-2.5 px-4 font-semibold whitespace-nowrap">
                    Status
                  </th>
                  <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                    Time
                  </th>
                  <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                    Severity
                  </th>
                  <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                    Category
                  </th>
                  <th scope="col" className="py-2.5 px-3 font-semibold min-w-[240px] whitespace-nowrap">
                    Event &amp; Details
                  </th>
                  <th scope="col" className="py-2.5 px-4 font-semibold whitespace-nowrap text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center">
                      <div className="flex items-center justify-center gap-2 text-slate-700 dark:text-slate-300 text-sm font-semibold">
                        <Bell className="w-4 h-4 text-blue-600 dark:text-blue-300" />
                        <span>Notification Box is empty</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto mt-1">
                        Trades, risk alerts, feed incidents, AI findings, and system updates are stored quietly inside this box without popping up over your screen.
                      </p>
                    </td>
                  </tr>
                ) : (
                  visible.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => {
                        if (!item.read) markRead(item.id);
                      }}
                      className={`transition-colors cursor-pointer align-top ${
                        item.read
                          ? 'hover:bg-slate-50 dark:hover:bg-slate-800/35'
                          : 'bg-blue-50/70 dark:bg-blue-500/[0.08] hover:bg-blue-50 dark:hover:bg-blue-500/[0.12]'
                      }`}
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px]">
                        {item.read ? (
                          <span className="text-slate-500 dark:text-slate-400">Read</span>
                        ) : (
                          <span className="text-blue-700 dark:text-blue-300 font-semibold">
                            Unread
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {new Date(item.timestampIso).toLocaleTimeString()}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${SEVERITY_STYLES[item.severity]}`}
                        >
                          {item.severity}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {item.category}
                      </td>
                      <td className="py-2.5 px-3 min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                          {item.title}
                          {item.symbol ? (
                            <span className="ml-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {item.symbol}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed break-words">
                          {item.message}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-right font-mono text-[11px]">
                        <div className="inline-flex items-center gap-3">
                          {item.targetTab && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                markRead(item.id);
                                onNavigateTab(item.targetTab!);
                              }}
                              className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Open Desk</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRead(item.id);
                              onInspectWithCopilot(item);
                            }}
                            className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 hover:underline"
                          >
                            <Bot className="w-3 h-3" />
                            <span>AI Triage</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
