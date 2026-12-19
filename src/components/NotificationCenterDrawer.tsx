import React, { useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bot,
  Check,
  CheckCheck,
  ExternalLink,
  Inbox,
  Search,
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
  type NotificationSeverity,
} from '../contexts/NotificationContext';
import { useDialogA11y } from '../hooks/useDialogA11y';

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

const SEVERITY_STYLES: Record<NotificationSeverity, string> = {
  CRITICAL:
    'text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/30',
  WARNING:
    'text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/30',
  SUCCESS:
    'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
  INFO:
    'text-blue-700 dark:text-blue-300 bg-blue-500/10 border-blue-500/30',
};

export const NotificationCenterDrawer: React.FC<NotificationCenterDrawerProps> = ({
  onNavigateTab,
  onInspectWithCopilot,
}) => {
  const ctx = useOptionalNotifications();
  const [filterCat, setFilterCat] = useState<'ALL' | NotificationCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [unreadOnly, setUnreadOnly] = useState<boolean>(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const isOpen = Boolean(ctx?.drawerOpen);
  useDialogA11y(isOpen, () => ctx?.setDrawerOpen(false), closeBtnRef);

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

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visible = notifications.filter((n) => {
    if (filterCat !== 'ALL' && n.category !== filterCat) return false;
    if (unreadOnly && n.read) return false;
    if (normalizedQuery) {
      const hay = `${n.title} ${n.message} ${n.category} ${n.severity} ${n.symbol ?? ''}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) return false;
    }
    return true;
  });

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
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Notifications Table"
    >
      <div
        className="fixed inset-0 bg-slate-950/65 dark:bg-black/75 backdrop-blur-sm"
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      <section className="relative z-10 w-[min(96vw,1080px)] max-h-[86vh] rounded-2xl bg-white dark:bg-[#0e131d] border border-slate-200 dark:border-slate-700/70 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/60 flex items-center justify-between gap-3 flex-wrap bg-slate-50/80 dark:bg-[#0b0f17]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center shrink-0">
              <Inbox className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Notifications
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {notifications.length} total ·{' '}
                  <span className={unreadCount > 0 ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''}>
                    {unreadCount} unread
                  </span>
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Quiet sidebar inbox for trades, risk alerts, feed incidents, AI findings, and system events.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={clearNotifications}
                className="px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close notifications"
              className="p-2 min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toolbar: Search, Category Filters, Delivery Controls */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-700/60 space-y-3 bg-white dark:bg-[#0e131d]">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, message, symbol, or category..."
                aria-label="Search notifications"
                className="atlas-input w-full pl-9 pr-3 py-1.5 text-xs"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap text-xs font-mono">
              <button
                type="button"
                onClick={() => setUnreadOnly((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  unreadOnly
                    ? 'border-blue-500/45 bg-blue-500/12 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Unread only
              </button>

              <button
                type="button"
                onClick={() => void handleToggleBrowserPush()}
                disabled={browserPermission === 'denied' || browserPermission === 'unsupported'}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  browserPermission === 'granted' && preferences.browserPushEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                } disabled:opacity-50`}
              >
                {browserPermission === 'granted' && preferences.browserPushEnabled ? (
                  <Bell className="w-3.5 h-3.5" />
                ) : (
                  <BellOff className="w-3.5 h-3.5" />
                )}
                <span>
                  {browserPermission === 'unsupported'
                    ? 'OS Alerts N/A'
                    : browserPermission === 'denied'
                    ? 'OS Alerts Blocked'
                    : browserPermission === 'default'
                    ? 'Enable OS Alerts'
                    : preferences.browserPushEnabled
                    ? 'OS Alerts On'
                    : 'OS Alerts Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  updatePreferences({ audioChimeEnabled: !preferences.audioChimeEnabled })
                }
                title="Toggle subtle audio chime"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  preferences.audioChimeEnabled
                    ? 'border-blue-500/45 bg-blue-500/12 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {preferences.audioChimeEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>Chime</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap">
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
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 tabular-nums ${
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

            <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-slate-500 dark:text-slate-400">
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
        </div>

        {/* Table Content */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100/95 dark:bg-[#0b0f17]/95 backdrop-blur border-b border-slate-200 dark:border-slate-700/70">
              <tr className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th scope="col" className="py-2.5 px-4 font-semibold whitespace-nowrap w-24">
                  Status
                </th>
                <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap w-24">
                  Time
                </th>
                <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap w-24">
                  Severity
                </th>
                <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap w-24">
                  Category
                </th>
                <th scope="col" className="py-2.5 px-3 font-semibold min-w-[260px] whitespace-nowrap">
                  Event &amp; Details
                </th>
                <th scope="col" className="py-2.5 px-4 font-semibold whitespace-nowrap text-right w-48">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-14 px-6 text-center">
                    <div className="flex flex-col items-center gap-2 max-w-md mx-auto">
                      <Bell className="w-6 h-6 text-blue-500/80" />
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {notifications.length === 0
                          ? 'No notifications logged yet'
                          : 'No notifications match your filters'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {notifications.length === 0
                          ? 'Trades, risk alerts, feed incidents, AI findings, and system updates appear quietly in this table when opened from the sidebar.'
                          : 'Try clearing your search query, turning off "Unread only", or selecting the All category.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                visible.map((item) => {
                  const sevBadgeClass = SEVERITY_STYLES[item.severity];
                  const formattedTime = new Date(item.timestampIso).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  });

                  return (
                    <tr
                      key={item.id}
                      onClick={() => {
                        if (!item.read) markRead(item.id);
                      }}
                      className={`transition-colors cursor-pointer align-top ${
                        item.read
                          ? 'bg-white dark:bg-[#0e131d] hover:bg-slate-50 dark:hover:bg-slate-800/35'
                          : 'bg-blue-50/70 dark:bg-blue-500/[0.07] hover:bg-blue-50 dark:hover:bg-blue-500/[0.12]'
                      }`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px]">
                        {item.read ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                            Read
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-300 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400" />
                            Unread
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formattedTime}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border font-mono text-[10px] font-semibold tracking-wide ${sevBadgeClass}`}
                        >
                          {item.severity}
                        </span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300 font-medium">
                        {item.category}
                      </td>

                      <td className="py-3 px-3 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                            {item.title}
                          </span>
                          {item.symbol && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              {item.symbol}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed break-words">
                          {item.message}
                        </p>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center justify-end gap-2 font-mono text-[11px]">
                          {!item.read && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                markRead(item.id);
                              }}
                              title="Mark as read"
                              aria-label="Mark notification as read"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 hover:border-blue-500/40 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {item.targetTab && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                markRead(item.id);
                                setDrawerOpen(false);
                                onNavigateTab(item.targetTab!);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Open</span>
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
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                          >
                            <Bot className="w-3 h-3" />
                            <span>Triage</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
