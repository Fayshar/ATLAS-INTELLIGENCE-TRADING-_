import React, { useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { WORKSPACE_CHORDS } from '../lib/workspaceRouting';
import { useDialogA11y } from '../hooks/useDialogA11y';
import type { DeskTab } from '../types/atlas';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  onSelectTab: (tab: DeskTab) => void;
}

const GLOBAL_SHORTCUTS = [
  { keys: 'Ctrl / Cmd + K', description: 'Open Global Command Palette (23 screens, capabilities, assets)' },
  { keys: 'Alt + K', description: 'Focus Adaptive Natural Language Command Bar (AACI-005)' },
  { keys: '[', description: 'Collapse or expand workspace navigation rail' },
  { keys: '?', description: 'Toggle Keyboard Shortcuts reference overlay' },
  { keys: '↑ / ↓ / Enter', description: 'Navigate and launch active result inside Command Palette' },
  { keys: 'Esc', description: 'Dismiss active modal, drawer, or navigation overlay' },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onClose,
  onSelectTab,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  useDialogA11y(open, onClose, closeBtnRef);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 dark:bg-slate-950/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts Reference"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl atlas-glass-panel-glow rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-blue-700 dark:text-blue-300 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Operator Keyboard Navigation
              </h2>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Zero-mouse workspace switching &amp; command dispatch
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-500/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5 space-y-5 text-xs">
          <div className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
              Global Controls
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-700/50 border-y border-slate-300/70 dark:border-slate-700/60">
              {GLOBAL_SHORTCUTS.map((sc) => (
                <div key={sc.keys} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-slate-700 dark:text-slate-200">{sc.description}</span>
                  <kbd className="px-2 py-0.5 rounded border border-blue-500/30 bg-slate-100 dark:bg-slate-900 font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300 shrink-0">
                    {sc.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                Go-To Workspace Chords (Press G, then key)
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Click any row to jump</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {WORKSPACE_CHORDS.map((chord) => (
                <button
                  key={chord.key}
                  type="button"
                  onClick={() => {
                    onSelectTab(chord.tab);
                    onClose();
                  }}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg atlas-glass-subnode text-left hover:border-blue-500/50 transition-colors"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {chord.label}
                  </span>
                  <span className="flex items-center gap-1 font-mono text-[11px] shrink-0">
                    <kbd className="px-1.5 py-0.5 rounded border border-blue-500/30 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                      g
                    </kbd>
                    <kbd className="px-1.5 py-0.5 rounded border border-blue-500/30 bg-slate-100 dark:bg-slate-900 text-blue-700 dark:text-blue-300 font-semibold uppercase">
                      {chord.key}
                    </kbd>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
