import React from 'react';
import { Layers, ShieldCheck } from 'lucide-react';
import type { AutonomyLevel } from '../domain/masGovernance';
import { getMasterRoadmapProgressSummary } from '../domain/architectureSpecsCatalog';
import type { DynamicRoadmapProgressSummary } from '../domain/phase3Readiness';

interface AutonomyLevelBannerProps {
  autonomyLevel: AutonomyLevel;
  liveTradingEnabled: boolean;
  pendingCopilotCount?: number;
  dynamicProgress?: DynamicRoadmapProgressSummary | null;
  onOpenControlPlane?: () => void;
  onOpenCloudAutonomy?: () => void;
  onOpenRoadmap?: () => void;
}

const LEVELS: Array<{ id: AutonomyLevel; short: string; label: string; live: boolean }> = [
  { id: 'L0_SHADOW_PAPER', short: 'L0', label: 'Shadow / Paper', live: false },
  { id: 'L1_ASSISTED_COPILOT', short: 'L1', label: 'Assisted Copilot', live: false },
  { id: 'L2_GUARDED_PAPER_AUTO', short: 'L2', label: 'Guarded Paper Auto', live: false },
  { id: 'L3_SUPERVISED_LIVE', short: 'L3', label: 'Supervised Live', live: true },
  { id: 'L4_BOUNDED_AUTO_LIVE', short: 'L4', label: 'Bounded Auto', live: true },
  { id: 'L5_FULL_AUTONOMOUS', short: 'L5', label: 'Full Auto', live: true },
];

export const AutonomyLevelBanner: React.FC<AutonomyLevelBannerProps> = ({
  autonomyLevel,
  liveTradingEnabled,
  pendingCopilotCount = 0,
  dynamicProgress = null,
  onOpenControlPlane,
  onOpenCloudAutonomy,
  onOpenRoadmap,
}) => {
  const current = LEVELS.find((l) => l.id === autonomyLevel) ?? LEVELS[0];
  const progress = dynamicProgress ?? getMasterRoadmapProgressSummary();

  return (
    <div className="border-b border-cyan-500/12 bg-[#040a1a]/75 backdrop-blur-md px-4 sm:px-6 lg:px-8 py-2">
      <div className="max-w-[1440px] mx-auto flex items-center justify-between flex-wrap gap-x-5 gap-y-1.5 text-xs font-mono tabular-nums">
        {/* Always-Visible Active Phase & Progress Indicator */}
        <div className="flex items-center gap-2.5 text-slate-200 flex-wrap min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Layers className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="font-semibold text-cyan-300 whitespace-nowrap">
              {progress.activePhase.phaseLabel}/{progress.maxPhaseNumber}
            </span>
            <span className="text-slate-300 truncate max-w-[200px] sm:max-w-[280px]">
              {progress.activePhase.engineeringFocus}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-amber-300 font-semibold whitespace-nowrap">
              {progress.activePhase.gateStatus} ({progress.activeTrimester})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="progressbar"
              aria-label="Master Roadmap Progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.overallProgressPct}
              className="w-20 sm:w-24 h-1.5 bg-slate-800 rounded-sm overflow-hidden shrink-0"
            >
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all"
                style={{ width: `${progress.overallProgressPct}%` }}
              />
            </div>
            <span className="text-emerald-300 font-semibold whitespace-nowrap">
              {progress.overallProgressPct}%
            </span>
            <span className="text-slate-400 hidden lg:inline whitespace-nowrap">
              ({progress.implementedOrBeyondCount}/{progress.totalPhases} Built · {progress.validatedCount}/{progress.totalPhases} Validated)
            </span>
          </div>

          {onOpenRoadmap && (
            <button
              type="button"
              onClick={onOpenRoadmap}
              className="text-cyan-400 hover:text-cyan-300 hover:underline whitespace-nowrap shrink-0"
            >
              Phase Map
            </button>
          )}
        </div>

        {/* Autonomy & Governance Ceiling */}
        <div className="flex items-center gap-2.5 text-slate-300 overflow-x-auto">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="font-semibold text-slate-100">
              {current.short} {current.label}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className={liveTradingEnabled ? 'text-amber-300 font-semibold' : 'text-emerald-400 font-semibold'}>
              {liveTradingEnabled ? 'Live Armed' : 'Live Locked (L2 Max)'}
            </span>
          </div>

          {pendingCopilotCount > 0 && onOpenCloudAutonomy && (
            <button
              type="button"
              onClick={onOpenCloudAutonomy}
              className="text-amber-300 hover:text-amber-200 font-semibold whitespace-nowrap shrink-0"
            >
              · {pendingCopilotCount} Co-Pilot Pending
            </button>
          )}

          {onOpenCloudAutonomy && (
            <button
              type="button"
              onClick={onOpenCloudAutonomy}
              className="text-emerald-400 hover:text-emerald-300 hover:underline whitespace-nowrap shrink-0"
            >
              Cloud Autonomy
            </button>
          )}

          {onOpenControlPlane && (
            <button
              type="button"
              onClick={onOpenControlPlane}
              className="text-cyan-400 hover:text-cyan-300 hover:underline whitespace-nowrap shrink-0"
            >
              MAS Control Plane
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
