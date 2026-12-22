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

  const pct = Math.max(0, Math.min(100, progress.overallProgressPct));

  return (
    <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-shell)] px-5 sm:px-7 lg:px-10 py-2">
      <div className="max-w-[1480px] mx-auto flex items-center justify-between flex-wrap gap-x-6 gap-y-1.5 text-[11px] font-mono tabular-nums">
        {/* Always-Visible Active Phase & Progress Indicator */}
        <div className="flex items-center gap-2.5 text-[var(--text-secondary)] flex-wrap min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Layers className="w-3.5 h-3.5 text-[var(--accent-cyan)] shrink-0" />
            <span className="font-semibold text-[var(--accent-cyan)] whitespace-nowrap">
              {progress.activePhase.phaseLabel}/{progress.maxPhaseNumber}
            </span>
            <span className="text-[var(--text-primary)] truncate max-w-[200px] sm:max-w-[280px]">
              {progress.activePhase.engineeringFocus}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className="text-[var(--text-secondary)] font-medium whitespace-nowrap">
              {progress.activePhase.gateStatus} ({progress.activeTrimester})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="progressbar"
              aria-label="Master Roadmap Progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="w-20 sm:w-24 h-2 flex items-center shrink-0"
            >
              <svg viewBox="0 0 100 6" className="w-full h-1.5 overflow-visible" aria-hidden="true">
                <rect x="0" y="0" width="100" height="6" rx="3" fill="var(--bg-elevated)" />
                <rect x="0" y="0" width={pct} height="6" rx="3" fill="var(--status-green)" />
              </svg>
            </div>
            <span className="text-[var(--status-green)] font-semibold whitespace-nowrap">
              {pct}%
            </span>
            <span className="text-[var(--text-muted)] hidden lg:inline whitespace-nowrap">
              ({progress.implementedOrBeyondCount}/{progress.totalPhases} Built · {progress.validatedCount}/{progress.totalPhases} Validated)
            </span>
          </div>

          {onOpenRoadmap && (
            <button
              type="button"
              onClick={onOpenRoadmap}
              className="text-[var(--accent-cyan)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Phase Map
            </button>
          )}
        </div>

        {/* Autonomy & Governance Ceiling */}
        <div className="flex items-center gap-2.5 text-[var(--text-secondary)] overflow-x-auto">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-green)] shrink-0" />
            <span className="font-semibold text-[var(--text-primary)]">
              {current.short} {current.label}
            </span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span className={liveTradingEnabled ? 'text-[var(--status-amber)] font-semibold' : 'text-[var(--status-green)] font-semibold'}>
              {liveTradingEnabled ? 'Live Armed' : 'Live Locked (L2 Max)'}
            </span>
          </div>

          {pendingCopilotCount > 0 && onOpenCloudAutonomy && (
            <button
              type="button"
              onClick={onOpenCloudAutonomy}
              className="text-[var(--status-amber)] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              · {pendingCopilotCount} Co-Pilot Pending
            </button>
          )}

          {onOpenCloudAutonomy && (
            <button
              type="button"
              onClick={onOpenCloudAutonomy}
              className="text-[var(--status-green)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cloud Autonomy
            </button>
          )}

          {onOpenControlPlane && (
            <button
              type="button"
              onClick={onOpenControlPlane}
              className="text-[var(--accent-cyan)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              MAS Control Plane
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
