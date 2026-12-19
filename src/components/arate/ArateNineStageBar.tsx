import React from 'react';
import { CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import type { MarketStateSnapshot } from '../../domain/arateEngine';

export interface ArateStageMeta {
  stageNum: number;
  label: string;
  formulaSummary: string;
  guardrail: string;
}

export interface ArateNineStageBarProps {
  stages: ArateStageMeta[];
  snapshot: MarketStateSnapshot | null;
  tracesCount: number;
  selectedStageNum: number;
  isPipelineView: boolean;
  onSelectStage: (stageNum: number) => void;
}

export const ArateNineStageBar: React.FC<ArateNineStageBarProps> = ({
  stages,
  snapshot,
  tracesCount,
  selectedStageNum,
  isPipelineView,
  onSelectStage,
}) => {
  const completedStages = new Set(snapshot?.pipelineStagesCompleted ?? []);

  return (
    <div
      aria-label="ARATE 9-Stage Pipeline"
      className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-1.5 pt-3 border-t border-slate-300/70 dark:border-slate-700/60 text-[11px] font-mono tabular-nums"
    >
      {stages.map((st, idx) => {
        const stageKey = snapshot?.pipelineStagesCompleted?.[idx];
        const isComplete =
          idx === 8
            ? Boolean(snapshot && tracesCount >= 0)
            : Boolean(stageKey && completedStages.has(stageKey));
        const isQuarantine = idx === 1 && Boolean(snapshot?.noNewEntry);
        const isSelected = isPipelineView && selectedStageNum === st.stageNum;

        return (
          <button
            key={st.stageNum}
            type="button"
            onClick={() => onSelectStage(st.stageNum)}
            className={`text-left px-2.5 py-2 rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
              isQuarantine
                ? 'bg-rose-500/12 border-rose-500/45 text-rose-700 dark:text-rose-200'
                : isSelected
                ? 'atlas-nav-active text-blue-700 dark:text-blue-200'
                : isComplete
                ? 'bg-emerald-500/[0.05] border-emerald-500/30 text-slate-900 dark:text-slate-100 hover:border-blue-500/50'
                : 'atlas-glass-subnode text-slate-600 dark:text-slate-400'
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">
                {String(st.stageNum).padStart(2, '0')}
              </span>
              {isQuarantine ? (
                <ShieldAlert className="w-3 h-3 text-rose-500 shrink-0" />
              ) : isComplete ? (
                <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
              ) : (
                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
              )}
            </div>
            <div className="truncate font-semibold mt-0.5">{st.label}</div>
            <div
              className={`text-[10px] mt-0.5 ${
                isQuarantine
                  ? 'text-rose-600 dark:text-rose-300 font-semibold'
                  : isComplete
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500'
              }`}
            >
              {isQuarantine ? 'QUARANTINED' : isComplete ? 'VERIFIED' : 'PENDING'}
            </div>
          </button>
        );
      })}
    </div>
  );
};
