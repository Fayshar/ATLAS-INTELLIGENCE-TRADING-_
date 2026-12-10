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
      className="atlas-glass-panel rounded-xl overflow-hidden border border-cyan-500/20"
    >
      {/* Notification Box Header */}
      <div className="px-4 py-3 border-b border-cyan-500/15 flex items-center justify-between flex-wrap gap-3 bg-[#050d1e]/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <Inbox className="w-4 h-4 text-cyan-300 shrink-0" />
          <h2 className="text-sm font-bold text-slate-100 whitespace-nowrap">Notification Box</h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums whitespace-nowrap">
            · {notifications.length} logged · {unreadCount} unread
          </span>
          <span className="hidden md:inline-block text-[11px] font-mono text-emerald-300/90 border border-emerald-500/30 bg-emerald-950/30 px-2 py-0.5 rounded whitespace-nowrap">
            In-Box Only · No Screen Popups
          </span>
          {!boxExpanded && latestNotif && (
            <span className="hidden lg:inline-block text-xs font-mono text-slate-400 truncate max-w-[380px]">
              Latest: [{latestNotif.category}] {latestNotif.title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <button
            type="button"
            onClick={() => updatePreferences({ audioChimeEnabled: !preferences.audioChimeEnabled })}
            title="Toggle optional audio chime for incoming alerts"
            className={`flex items-center gap-1 px-2.5 py-1 rounded border transition-colors whitespace-nowrap ${
              preferences.audioChimeEnabled
                ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200'
                : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:text-slate-200'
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
              className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900/70 text-cyan-300 hover:border-cyan-500/50 hover:text-cyan-200 flex items-center gap-1 whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Read all</span>
            </button>
          )}

          {notifications.length > 0 && (
            <button
              type="button"
              onClick={clearNotifications}
              className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900/70 text-slate-300 hover:border-rose-500/50 hover:text-rose-300 flex items-center gap-1 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setBoxExpanded((open) => !open)}
            aria-expanded={boxExpanded}
            className="px-2.5 py-1 rounded border border-slate-700 bg-slate-900/80 text-slate-200 hover:border-cyan-500/50 flex items-center gap-1 whitespace-nowrap"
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

      {/* Expandable Notification Box Body */}
      {boxExpanded && (
        <div className="flex flex-col">
          {/* Filters & Category Subscription Toggles */}
          <div className="px-4 py-2.5 border-b border-slate-800/80 flex items-center justify-between flex-wrap gap-3 text-xs font-mono bg-slate-950/40">
            <div className="flex items-center gap-1 overflow-x-auto">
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
                    className={`px-2.5 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-200 font-semibold border border-cyan-400/40'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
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
                      enabled ? 'text-slate-200' : 'text-slate-600 line-through'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Box Feed */}
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
            {visible.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <div className="flex items-center justify-center gap-2 text-slate-300 text-sm font-semibold">
                  <Bell className="w-4 h-4 text-cyan-300" />
                  <span>Notification Box is empty</span>
                </div>
                <p className="text-xs text-slate-500 max-w-xl mx-auto">
                  Trades, risk alerts, feed incidents, AI findings, and system updates are stored quietly inside this box without popping up over your screen.
                </p>
              </div>
            ) : (
              visible.map((item) => {
                const sevClass =
                  item.severity === 'CRITICAL'
                    ? 'text-rose-400'
                    : item.severity === 'WARNING'
                    ? 'text-amber-300'
                    : item.severity === 'SUCCESS'
                    ? 'text-emerald-400'
                    : 'text-cyan-300';

                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (!item.read) markRead(item.id);
                    }}
                    className={`px-4 py-3 transition-colors space-y-1 cursor-pointer ${
                      item.read
                        ? 'opacity-80 hover:bg-slate-900/40'
                        : 'bg-cyan-950/15 hover:bg-cyan-950/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <div className="flex items-center gap-1.5 text-slate-400 min-w-0 flex-wrap">
                        <span className={`font-semibold ${sevClass}`}>{item.severity}</span>
                        <span>·</span>
                        <span>{item.category}</span>
                        {item.symbol && (
                          <>
                            <span>·</span>
                            <span className="text-slate-200">{item.symbol}</span>
                          </>
                        )}
                        {!item.read && (
                          <>
                            <span>·</span>
                            <span className="text-cyan-300 font-semibold">UNREAD</span>
                          </>
                        )}
                      </div>
                      <span className="text-slate-500 shrink-0">
                        {new Date(item.timestampIso).toLocaleTimeString()}
                      </span>
                    </div>

                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-semibold text-slate-100">{item.title}</div>
                        <p className="text-xs text-slate-300 leading-relaxed">{item.message}</p>
                      </div>

                      <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
                        {item.targetTab && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRead(item.id);
                              onNavigateTab(item.targetTab!);
                            }}
                            className="flex items-center gap-1 text-cyan-300 hover:text-cyan-200 hover:underline whitespace-nowrap"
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
                          className="flex items-center gap-1 text-teal-300 hover:text-teal-200 hover:underline whitespace-nowrap"
                        >
                          <Bot className="w-3 h-3" />
                          <span>AI Triage</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </section>
  );
};
