import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  ExternalLink,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DeskTab } from '../types/atlas';
import {
  useOptionalNotifications,
  type AtlasNotification,
  type NotificationCategory,
} from '../contexts/NotificationContext';

interface NotificationCenterDrawerProps {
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

export const NotificationCenterDrawer: React.FC<NotificationCenterDrawerProps> = ({
  onNavigateTab,
  onInspectWithCopilot,
}) => {
  const ctx = useOptionalNotifications();
  const [filterCat, setFilterCat] = useState<'ALL' | NotificationCategory>('ALL');

  if (!ctx || !ctx.drawerOpen) return null;

  const {
    notifications,
    unreadCount,
    setDrawerOpen,
    preferences,
    browserPermission,
    requestBrowserPermission,
    updatePreferences,
    toggleCategoryPref,
    markRead,
    markAllRead,
    clearNotifications,
  } = ctx;

  const visible = notifications.filter((n) => filterCat === 'ALL' || n.category === filterCat);

  const handleToggleBrowserPush = async () => {
    if (browserPermission === 'default') {
      const perm = await requestBrowserPermission();
      if (perm === 'granted') {
        updatePreferences({ browserPushEnabled: true });
      }
      return;
    }
    if (browserPermission === 'granted') {
      updatePreferences({ browserPushEnabled: !preferences.browserPushEnabled });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Notification Center"
    >
      <div
        className="fixed inset-0 bg-[#020612]/75 backdrop-blur-sm"
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-md bg-[#050d1e]/95 border-l border-cyan-500/20 flex flex-col h-full shadow-2xl">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-cyan-500/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-cyan-300 shrink-0" />
            <h2 className="text-sm font-bold text-slate-100">Notification Feed</h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              · {unreadCount} unread
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                title="Mark all as read"
                className="px-2 py-1 text-[11px] font-mono text-cyan-300 hover:text-cyan-200 rounded hover:bg-white/[0.04] flex items-center gap-1 whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Read all</span>
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={clearNotifications}
                title="Clear all notifications"
                className="p-1.5 text-slate-400 hover:text-rose-300 rounded hover:bg-white/[0.04]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close notifications"
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-white/[0.04]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Delivery Controls (OS Desktop Alerts, Audio, Category Subscriptions) */}
        <div className="px-4 py-3 border-b border-slate-800/80 space-y-2.5 text-xs font-mono">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void handleToggleBrowserPush()}
              disabled={browserPermission === 'denied' || browserPermission === 'unsupported'}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border transition-colors whitespace-nowrap ${
                browserPermission === 'granted' && preferences.browserPushEnabled
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-cyan-500/50'
              } disabled:opacity-50`}
            >
              {browserPermission === 'granted' && preferences.browserPushEnabled ? (
                <Bell className="w-3.5 h-3.5" />
              ) : (
                <BellOff className="w-3.5 h-3.5" />
              )}
              <span>
                {browserPermission === 'unsupported'
                  ? 'Desktop Alerts Unsupported'
                  : browserPermission === 'denied'
                  ? 'Desktop Alerts Blocked'
                  : browserPermission === 'default'
                  ? 'Enable Desktop Alerts'
                  : preferences.browserPushEnabled
                  ? 'Desktop Alerts Active'
                  : 'Desktop Alerts Muted'}
              </span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  updatePreferences({ audioChimeEnabled: !preferences.audioChimeEnabled })
                }
                title="Toggle subtle audio chime for alerts and fills"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md border transition-colors whitespace-nowrap ${
                  preferences.audioChimeEnabled
                    ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200'
                    : 'border-slate-700 bg-slate-900/70 text-slate-400'
                }`}
              >
                {preferences.audioChimeEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>Chime</span>
              </button>

              <button
                type="button"
                onClick={() => updatePreferences({ toastEnabled: !preferences.toastEnabled })}
                className={`px-2.5 py-1.5 rounded-md border transition-colors whitespace-nowrap ${
                  preferences.toastEnabled
                    ? 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200'
                    : 'border-slate-700 bg-slate-900/70 text-slate-400'
                }`}
              >
                Toasts {preferences.toastEnabled ? 'On' : 'Off'}
              </button>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pt-1">
            {CATEGORIES.map((cat) => {
              const active = filterCat === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFilterCat(cat.id)}
                  className={`px-2.5 py-1 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-200 font-semibold border border-cyan-400/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Per-category mute toggles */}
          <div className="flex items-center gap-2 flex-wrap text-[10px] text-slate-400">
            <span>Subscribed:</span>
            {(['INCIDENT', 'TRADE', 'RISK', 'AI', 'APP'] as NotificationCategory[]).map((cat) => {
              const enabled = preferences.categories[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleCategoryPref(cat)}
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

        {/* Feed Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/70">
          {visible.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-300">No notifications recorded</p>
              <p className="text-xs text-slate-500">
                Trades, risk circuit breakers, feed incidents, AI findings, and app state changes appear here in real time.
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
                  className={`p-3.5 transition-colors space-y-1.5 cursor-pointer ${
                    item.read ? 'opacity-75 hover:bg-slate-900/40' : 'bg-cyan-950/15 hover:bg-cyan-950/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <div className="flex items-center gap-1.5 text-slate-400 min-w-0">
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
                          <span className="text-cyan-300 font-semibold">NEW</span>
                        </>
                      )}
                    </div>
                    <span className="text-slate-500 shrink-0">
                      {new Date(item.timestampIso).toLocaleTimeString()}
                    </span>
                  </div>

                  <div className="text-xs font-semibold text-slate-100">{item.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{item.message}</p>

                  <div className="flex items-center gap-3 pt-1 text-[11px] font-mono">
                    {item.targetTab && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markRead(item.id);
                          setDrawerOpen(false);
                          onNavigateTab(item.targetTab!);
                        }}
                        className="flex items-center gap-1 text-cyan-300 hover:text-cyan-200 hover:underline whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Go to Desk</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markRead(item.id);
                        setDrawerOpen(false);
                        onInspectWithCopilot(item);
                      }}
                      className="flex items-center gap-1 text-teal-300 hover:text-teal-200 hover:underline whitespace-nowrap"
                    >
                      <Bot className="w-3 h-3" />
                      <span>Analyze with AI Copilot</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
