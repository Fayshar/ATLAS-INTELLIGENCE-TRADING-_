import React from 'react';
import { AlertTriangle, Bot, CheckCircle2, Info, ShieldAlert, TrendingUp, X } from 'lucide-react';
import type { DeskTab } from '../types/atlas';
import {
  useOptionalNotifications,
  type AtlasNotification,
} from '../contexts/NotificationContext';

interface NotificationToastStackProps {
  onNavigateTab: (tab: DeskTab) => void;
  onInspectWithCopilot: (notif: AtlasNotification) => void;
}

export const NotificationToastStack: React.FC<NotificationToastStackProps> = ({
  onNavigateTab,
  onInspectWithCopilot,
}) => {
  const ctx = useOptionalNotifications();
  if (!ctx || ctx.toasts.length === 0) return null;

  const { toasts, dismissToast, markRead } = ctx;

  return (
    <aside
      aria-label="Live operational alerts"
      className="fixed top-16 right-4 z-50 flex flex-col gap-2.5 w-[min(92vw,380px)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const isCritical = toast.severity === 'CRITICAL';
        const isWarning = toast.severity === 'WARNING';
        const isSuccess = toast.severity === 'SUCCESS';

        const borderClass = isCritical
          ? 'border-rose-500/50 bg-[#190914]/95'
          : isWarning
          ? 'border-amber-500/50 bg-[#161006]/95'
          : isSuccess
          ? 'border-emerald-500/45 bg-[#061813]/95'
          : 'border-cyan-500/40 bg-[#061024]/95';

        const Icon = isCritical
          ? ShieldAlert
          : isWarning
          ? AlertTriangle
          : isSuccess
          ? CheckCircle2
          : toast.category === 'TRADE'
          ? TrendingUp
          : toast.category === 'AI'
          ? Bot
          : Info;

        const iconColor = isCritical
          ? 'text-rose-400'
          : isWarning
          ? 'text-amber-300'
          : isSuccess
          ? 'text-emerald-400'
          : 'text-cyan-300';

        return (
          <div
            key={toast.id}
            role={isCritical ? 'alert' : 'status'}
            className={`pointer-events-auto rounded-lg border px-3.5 py-3 shadow-2xl backdrop-blur-xl transition-all duration-150 ${borderClass}`}
          >
            <div className="flex items-start gap-2.5">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                  <span>
                    {toast.category} · {toast.severity}
                    {toast.symbol ? ` · ${toast.symbol}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => dismissToast(toast.id)}
                    aria-label="Dismiss notification"
                    className="text-slate-400 hover:text-slate-100 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-xs font-semibold text-slate-100 leading-snug">
                  {toast.title}
                </div>
                <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                  {toast.message}
                </p>

                <div className="flex items-center gap-2 pt-1 text-[11px] font-mono">
                  {toast.targetTab && (
                    <button
                      type="button"
                      onClick={() => {
                        markRead(toast.id);
                        dismissToast(toast.id);
                        onNavigateTab(toast.targetTab!);
                      }}
                      className="text-cyan-300 hover:text-cyan-200 hover:underline whitespace-nowrap"
                    >
                      Open Desk
                    </button>
                  )}
                  {(toast.category === 'INCIDENT' || toast.category === 'RISK' || isCritical || isWarning) && (
                    <button
                      type="button"
                      onClick={() => {
                        markRead(toast.id);
                        dismissToast(toast.id);
                        onInspectWithCopilot(toast);
                      }}
                      className="text-teal-300 hover:text-teal-200 hover:underline whitespace-nowrap flex items-center gap-1"
                    >
                      <Bot className="w-3 h-3 shrink-0" />
                      <span>AI Triage</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </aside>
  );
};
