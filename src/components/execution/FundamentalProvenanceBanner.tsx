import React from 'react';
import { Clock, Database, GitBranch, X } from 'lucide-react';
import type { MarketAsset } from '../../types/atlas';
import type { FundamentalOverviewView } from './executionTypes';

interface FundamentalProvenanceBannerProps {
  selectedAsset: MarketAsset;
  fundamentalOverview: FundamentalOverviewView | null;
  fundamentalDrawerOpen: boolean;
  setFundamentalDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  countdownNowMs: number;
}

export const FundamentalProvenanceBanner: React.FC<FundamentalProvenanceBannerProps> = ({
  selectedAsset,
  fundamentalOverview,
  fundamentalDrawerOpen,
  setFundamentalDrawerOpen,
  countdownNowMs,
}) => {
  const faSec = fundamentalOverview?.fundamentalSection;
  const evEval = fundamentalOverview?.eventEvaluation;
  const obsList = fundamentalOverview?.observations ?? [];
  const uniqueOrigins = Array.from(
    new Set(obsList.filter((o) => o.status === 'ACTIVE').map((o) => o.upstreamOriginId))
  );
  const activeWindowsList = (fundamentalOverview?.eventWindows ?? []).filter((w) => {
    const preMs = Date.parse(w.preEventStartIso);
    const postMs = Date.parse(w.postEventEndIso);
    return Number.isFinite(preMs) && Number.isFinite(postMs) && postMs >= countdownNowMs - 60_000;
  });
  const nextWindow = [...activeWindowsList].sort(
    (a, b) => Date.parse(a.activeStartIso) - Date.parse(b.activeStartIso)
  )[0];

  let countdownText = 'No Scheduled Window';
  if (nextWindow) {
    const activeStartMs = Date.parse(nextWindow.activeStartIso);
    const activeEndMs = Date.parse(nextWindow.activeEndIso);
    const postEndMs = Date.parse(nextWindow.postEventEndIso);
    const targetMs =
      countdownNowMs < activeStartMs
        ? activeStartMs
        : countdownNowMs <= activeEndMs
        ? activeEndMs
        : postEndMs;
    const diffSec = Math.max(0, Math.floor((targetMs - countdownNowMs) / 1000));
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    const label =
      countdownNowMs < activeStartMs
        ? 'Starts in'
        : countdownNowMs <= activeEndMs
        ? 'Ends in'
        : 'Post cools';
    countdownText = `${nextWindow.title} · ${label} ${mins}m ${secs.toString().padStart(2, '0')}s`;
  }

  const phase = evEval?.phase ?? 'CLEAR';
  const phaseStyle =
    phase === 'ACTIVE_WINDOW'
      ? 'atlas-glass-panel border-rose-500/45 bg-rose-950/30 text-rose-200'
      : phase === 'PRE_EVENT' || phase === 'POST_EVENT'
      ? 'atlas-glass-panel border-blue-500/40 bg-blue-950/25 text-blue-200'
      : 'atlas-glass-panel text-slate-200';

  const completeness = faSec?.completenessStatus ?? 'UNAVAILABLE';
  const completenessColor =
    completeness === 'COMPLETE'
      ? 'text-emerald-300'
      : completeness === 'PARTIALLY_COMPLETE'
      ? 'text-blue-300'
      : completeness === 'CONFLICTING_EVIDENCE' || completeness === 'STALE_EVIDENCE'
      ? 'text-blue-300'
      : 'text-slate-400';

  return (
    <>
      <div className={`p-3.5 rounded-xl font-mono text-xs flex items-center justify-between flex-wrap gap-3 ${phaseStyle}`}>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Database className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="font-bold text-slate-100">
              Fundamental Gate ({selectedAsset.symbol})
            </span>
          </div>
          <span className={`text-[11px] font-bold ${completenessColor}`}>
            · {completeness}
          </span>
          <span className="text-[11px] text-slate-300 tabular-nums">
            · Origins:{' '}
            <strong className="text-blue-300">
              {faSec?.independentOriginCount ?? uniqueOrigins.length}
            </strong>
            {uniqueOrigins.length > 0 ? ` (${uniqueOrigins.slice(0, 3).join(', ')})` : ''}
          </span>
          <span className="flex items-center gap-1 text-[11px] tabular-nums">
            <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>
              Phase: <strong>{phase}</strong>
              {evEval?.clusterEscalated ? ' [CLUSTER]' : ''} · {countdownText}
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => setFundamentalDrawerOpen((prev) => !prev)}
          className="px-2.5 py-1 text-[11px] font-semibold rounded-lg atlas-glass-subnode text-blue-300 hover:text-blue-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>
            {fundamentalDrawerOpen
              ? 'Hide Vintages & Revisions'
              : `Vintages & Revisions (${obsList.length})`}
          </span>
        </button>
      </div>

      {fundamentalDrawerOpen && (
        <div className="p-4 atlas-glass-panel-glow rounded-xl space-y-3 font-mono text-xs">
          <div className="flex items-center justify-between border-b border-slate-300/70 dark:border-slate-700/60 pb-2.5">
            <div>
              <h4 className="text-sm font-bold text-slate-100 font-sans">
                Fundamental Vintage & Revision History — {selectedAsset.symbol}
              </h4>
              <p className="text-[11px] text-slate-400 font-sans mt-0.5">
                Append-only observation vintages, independent upstreamOriginId lineage, epistemic tiers, and supersession chains.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFundamentalDrawerOpen(false)}
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg atlas-glass-subnode transition-colors"
              aria-label="Close fundamental revision drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {(fundamentalOverview?.observations ?? []).length === 0 ? (
            <div className="pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-slate-400 text-[11px]">
              No fundamental observation vintages recorded yet for {selectedAsset.symbol}.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto border border-slate-300/70 dark:border-slate-700/60 bg-slate-500/[0.04] divide-y divide-slate-200 dark:divide-slate-700/50 rounded-lg">
              {(fundamentalOverview?.observations ?? []).map((obs) => (
                <div
                  key={obs.observationId}
                  className="p-2.5 flex items-center justify-between gap-3 flex-wrap text-[11px]"
                >
                  <div className="space-y-0.5 min-w-[220px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-bold ${
                          obs.status === 'ACTIVE'
                            ? 'text-emerald-300'
                            : obs.status === 'SUPERSEDED'
                            ? 'text-slate-400'
                            : 'text-rose-300'
                        }`}
                      >
                        {obs.status}
                      </span>
                      <span className="text-blue-300 font-semibold">{obs.provider}</span>
                      <span className="text-slate-400">· Origin: {obs.upstreamOriginId}</span>
                      <span className="text-blue-300">· {obs.epistemicStatus}</span>
                    </div>
                    <div className="text-slate-300">
                      Value: <strong>{String(obs.normalizedValue)}</strong> {obs.normalizedUnit}
                      {obs.supersededBy ? (
                        <span className="text-slate-400 ml-2">
                          → Superseded by {obs.supersededBy}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right text-[10px] text-slate-400 tabular-nums">
                    <div>Pub: {obs.publishedAtIso}</div>
                    <div className="truncate max-w-[240px]">Digest: {obs.rawDigest}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
};
