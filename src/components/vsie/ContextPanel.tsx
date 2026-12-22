import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Info,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  VsieBlastRadiusAnalysis,
  VsieChangeImpactReport,
} from '../../domain/vsieCanonicalGraph';

interface ContextPanelProps {
  analysis: VsieBlastRadiusAnalysis | null;
  changeImpact?: VsieChangeImpactReport | null;
  evidenceOpen: boolean;
  onToggleEvidence: () => void;
  onClose?: () => void;
  onOpenDeskTab?: (tab: string) => void;
  className?: string;
}

function pillStyle(pill: VsieBlastRadiusAnalysis['statusPill']): string {
  switch (pill) {
    case 'CRITICAL PATH DETECTED':
      return 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#FCA5A5]';
    case 'VERIFIED':
      return 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#4ADE80]';
    case 'INFERRED':
      return 'bg-[#F59E0B]/12 border-[#F59E0B]/35 text-[#FBBF24]';
    default:
      return 'bg-[#64748B]/18 border-[#64748B]/40 text-[#CBD5E1]';
  }
}

function severityStyle(sev: 'High' | 'Medium' | 'Low'): string {
  if (sev === 'High') return 'bg-[#EF4444]/15 border-[#EF4444]/35 text-[#FCA5A5]';
  if (sev === 'Medium') return 'bg-[#F59E0B]/15 border-[#F59E0B]/35 text-[#FBBF24]';
  return 'bg-[#22C55E]/12 border-[#22C55E]/35 text-[#4ADE80]';
}

const SparklineSvg: React.FC<{ values: number[]; critical?: boolean }> = ({
  values,
  critical,
}) => {
  const safeVals = values.length >= 2 ? values : [1, 2, 2, 3, 2, 4];
  const max = Math.max(...safeVals, 1);
  const min = Math.min(...safeVals, 0);
  const span = Math.max(1, max - min);
  const w = 96;
  const h = 34;

  const pts = safeVals.map((v, i) => {
    const x = (i / (safeVals.length - 1)) * w;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${h} ${pts.join(' ')} ${w},${h}`;
  const stroke = critical ? '#22D3EE' : '#3B82F6';

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="shrink-0"
      aria-label="Impact propagation trend"
    >
      <polygon points={area} fill={stroke} fillOpacity="0.14" />
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const ContextPanel: React.FC<ContextPanelProps> = ({
  analysis,
  changeImpact,
  evidenceOpen,
  onToggleEvidence,
  onClose,
  onOpenDeskTab,
  className = '',
}) => {
  if (!analysis) {
    return (
      <aside
        className={`w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4 flex flex-col items-center justify-center text-center text-[12px] text-[var(--text-muted)] ${className}`}
      >
        Select any architecture node to inspect blast radius, dependencies, and evidence.
      </aside>
    );
  }

  const isCrit = analysis.statusPill === 'CRITICAL PATH DETECTED';

  return (
    <aside
      className={`w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] flex flex-col overflow-hidden ${className}`}
    >
      {/* 1. Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-subtle)] shrink-0">
        <h3 className="text-[15px] font-semibold text-[var(--text-primary)] tracking-tight truncate">
          Impact & Blast Radius
        </h3>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close contextual panel"
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="p-3.5 space-y-3 overflow-y-auto flex-1">
        {/* 2. Status Pill + 3. Path Chain */}
        <div className="space-y-2 pb-3 border-b border-[var(--border-subtle)]/75">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-mono uppercase tracking-[0.06em] font-semibold ${pillStyle(
                analysis.statusPill
              )}`}
            >
              {analysis.statusPill}
            </span>
            <span className="text-[10px] font-mono uppercase tracking-[0.05em] text-[var(--text-muted)]">
              {analysis.selectedNode.governanceState}
            </span>
          </div>

          <div className="text-[12px] font-mono text-[var(--text-primary)] leading-snug break-words">
            {analysis.pathChainSummary}
          </div>

          <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
            {analysis.selectedNode.description}
          </p>
        </div>

        {/* 4. Confidence Metric */}
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>Evidence Confidence</span>
            <Info className="w-3 h-3 text-[var(--text-muted)] ml-auto" />
          </div>
          <div className="text-[22px] font-semibold tabular-nums text-[var(--text-primary)] leading-none">
            {analysis.confidencePct}%
          </div>
          <svg
            width="100%"
            height="6"
            className="block rounded overflow-hidden"
            role="progressbar"
            aria-valuenow={analysis.confidencePct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <rect x="0" y="0" width="100%" height="6" rx="3" fill="rgba(148,163,184,0.18)" />
            <rect
              x="0"
              y="0"
              width={`${Math.max(4, Math.min(100, analysis.confidencePct))}%`}
              height="6"
              rx="3"
              fill={
                analysis.confidenceLabel === 'High'
                  ? '#3B82F6'
                  : analysis.confidenceLabel === 'Medium'
                  ? '#F59E0B'
                  : '#64748B'
              }
            />
          </svg>
          <div
            className={`text-[11px] font-medium ${
              analysis.confidenceLabel === 'High'
                ? 'text-[#22C55E]'
                : analysis.confidenceLabel === 'Medium'
                ? 'text-[#F59E0B]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {analysis.confidenceLabel} · Derived from verified edges
          </div>
        </div>

        {/* 5. Impacted Components + Sparkline */}
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)] mb-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Impacted Nodes</span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-[22px] font-semibold tabular-nums text-[var(--text-primary)] leading-none">
                {analysis.impactedCount}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1">
                {analysis.upstreamIds.length} up · {analysis.downstreamIds.length} down
              </div>
            </div>
            <SparklineSvg values={analysis.sparklineValues} critical={isCrit} />
          </div>
        </div>

        {/* 6. Owner Row */}
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)]">
              <Users className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span>Owner</span>
            </div>
            <div className="text-[12.5px] font-mono font-medium text-[var(--text-primary)] truncate mt-1">
              {analysis.ownerTeam}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)]">
              {analysis.selectedNode.division}
            </div>
          </div>
          <div className="w-9 h-9 rounded-full border border-[#22C55E]/35 bg-[#22C55E]/12 text-[#4ADE80] text-[11px] font-mono font-semibold flex items-center justify-center shrink-0">
            {analysis.ownerInitials}
          </div>
        </div>

        {/* 7. Potential Impact */}
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/70 p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] uppercase tracking-[0.06em] text-[var(--text-secondary)]">
              Potential Impact
            </span>
            <span
              className={`text-[10px] font-mono uppercase tracking-[0.05em] px-2 py-0.5 rounded border font-semibold ${severityStyle(
                analysis.impactSeverity
              )}`}
            >
              {analysis.impactSeverity}
            </span>
          </div>
          <p className="text-[11.5px] text-[var(--text-secondary)] leading-snug">
            {analysis.potentialImpactSummary}
          </p>
        </div>

        {/* Optional Change Impact Preview (when mode = CHANGE_IMPACT) */}
        {changeImpact && (
          <div className="rounded-[8px] border border-[#22D3EE]/30 bg-[#22D3EE]/5 p-3 space-y-1.5">
            <div className="text-[10.5px] font-mono uppercase tracking-[0.06em] text-[#22D3EE]">
              Read-Only Change Impact
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Direct dependents: <span className="text-[var(--text-primary)] font-mono">{changeImpact.directDependents.length}</span> · Indirect: <span className="text-[var(--text-primary)] font-mono">{changeImpact.indirectDependents.length}</span>
            </div>
            <ul className="space-y-1 pt-1">
              {changeImpact.requiredVerificationSteps.slice(0, 3).map((step) => (
                <li key={step} className="text-[10.5px] text-[var(--text-muted)] leading-snug">
                  • {step}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Level 3 — Verify Evidence Drawer */}
        {evidenceOpen && (
          <div className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3 space-y-2.5">
            <div className="text-[10px] font-mono uppercase tracking-[0.06em] text-[#22D3EE]">
              Level 3 · Evidence & Source Files
            </div>
            <div className="space-y-1">
              {analysis.sourceFiles.map((file) => (
                <div
                  key={file}
                  className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-primary)] break-all"
                >
                  <FileCode2 className="w-3 h-3 text-[#60A5FA] shrink-0" />
                  <span>{file}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {analysis.evidenceRefs.map((ref) => (
                <span
                  key={ref}
                  className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[9.5px] font-mono text-[var(--text-secondary)]"
                >
                  {ref}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 8. Footer Actions + Governance Disclaimer */}
      <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-shell)]/40 shrink-0 space-y-2">
        {analysis.selectedNode.targetDeskTab && onOpenDeskTab && (
          <button
            type="button"
            onClick={() => onOpenDeskTab(analysis.selectedNode.targetDeskTab!)}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-[8px] border border-[#22D3EE]/45 bg-[#22D3EE]/15 hover:bg-[#22D3EE]/25 text-[#22D3EE] text-[12px] font-semibold transition-colors"
          >
            <span>Open {analysis.selectedNode.name}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleEvidence}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] text-[12px] font-medium text-[var(--text-primary)] transition-colors"
        >
          <span>{evidenceOpen ? 'Hide Evidence' : 'Open Evidence & Risk Report'}</span>
          {evidenceOpen ? (
            <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          )}
        </button>
        <p className="text-[10px] leading-snug text-[var(--text-muted)]">
          {analysis.governanceDisclaimer}
        </p>
      </div>
    </aside>
  );
};
