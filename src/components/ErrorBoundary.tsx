import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error ? error.message : 'Unexpected client rendering error.';
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown) {
    console.error('ATLAS UI ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen atlas-workspace-bg atlas-hud-grid text-slate-100 flex items-center justify-center p-6 font-sans">
          <div className="max-w-lg w-full atlas-glass-panel-glow border-rose-500/40 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-bold">ATLAS Console Render Fault</h1>
            </div>
            <p className="text-xs font-mono text-slate-300 border border-rose-500/20 bg-rose-500/[0.04] rounded-lg p-3 break-words">
              {this.state.message}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-md atlas-btn-primary text-xs font-mono font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Console</span>
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-md atlas-glass-subnode text-slate-200 text-xs font-mono whitespace-nowrap shrink-0"
              >
                Retry Render
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
