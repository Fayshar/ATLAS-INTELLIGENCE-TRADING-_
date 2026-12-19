import React from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';

interface WorkspaceErrorBoundaryProps {
  resetKey: string;
  workspaceLabel: string;
  onReturnCommandCentre?: () => void;
  children: React.ReactNode;
}

interface WorkspaceErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class WorkspaceErrorBoundary extends React.Component<
  WorkspaceErrorBoundaryProps,
  WorkspaceErrorBoundaryState
> {
  constructor(props: WorkspaceErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): WorkspaceErrorBoundaryState {
    const errorMessage =
      error instanceof Error ? error.message : 'Unexpected workspace rendering error.';
    return { hasError: true, errorMessage };
  }

  componentDidUpdate(prevProps: WorkspaceErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  componentDidCatch(error: unknown) {
    console.error(`ATLAS WorkspaceBoundary fault [${this.props.workspaceLabel}]:`, error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <section
          role="alert"
          aria-label="Isolated workspace fault recovery"
          className="atlas-glass-panel-glow border-rose-500/35 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {this.props.workspaceLabel} Encountered a Render Fault
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Fault isolated to this workspace panel. Risk Guardian, Header telemetry, and other desks remain unaffected.
                </p>
              </div>
            </div>
          </div>

          <pre className="text-xs font-mono text-rose-700 dark:text-rose-200 border border-rose-500/25 bg-rose-500/[0.05] rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-words">
            {this.state.errorMessage}
          </pre>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-3.5 py-2 rounded-lg atlas-btn-primary font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>Retry Workspace</span>
            </button>
            {this.props.onReturnCommandCentre && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  this.props.onReturnCommandCentre?.();
                }}
                className="px-3.5 py-2 rounded-lg atlas-glass-subnode text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Return to Command Centre</span>
              </button>
            )}
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}

export const WorkspaceLoadingState: React.FC<{ label?: string }> = ({ label = 'workspace module' }) => {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${label}`}
      className="space-y-5 animate-pulse"
    >
      <span className="sr-only">Loading {label}...</span>

      <div className="atlas-glass-panel rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="h-4 w-56 rounded bg-slate-300/60 dark:bg-slate-700/60" />
          <div className="h-7 w-32 rounded-lg bg-slate-300/50 dark:bg-slate-800/70" />
        </div>
        <div className="h-3 w-80 max-w-full rounded bg-slate-300/40 dark:bg-slate-800/50" />
      </div>

      <div className="atlas-glass-panel rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-200 dark:divide-slate-700/50">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="p-4 space-y-2">
            <div className="h-2.5 w-24 rounded bg-slate-300/50 dark:bg-slate-800/60" />
            <div className="h-6 w-28 rounded bg-slate-300/60 dark:bg-slate-700/60" />
            <div className="h-2.5 w-20 rounded bg-slate-300/40 dark:bg-slate-800/50" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 atlas-glass-panel rounded-xl p-5 space-y-3 min-h-[260px]">
          <div className="h-4 w-44 rounded bg-slate-300/60 dark:bg-slate-700/60" />
          <div className="space-y-2.5 pt-2">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="h-8 rounded bg-slate-300/35 dark:bg-slate-800/50" />
            ))}
          </div>
        </div>
        <div className="xl:col-span-5 atlas-glass-panel rounded-xl p-5 space-y-3 min-h-[260px]">
          <div className="h-4 w-40 rounded bg-slate-300/60 dark:bg-slate-700/60" />
          <div className="h-44 rounded-lg bg-slate-300/35 dark:bg-slate-800/50" />
        </div>
      </div>
    </div>
  );
};
