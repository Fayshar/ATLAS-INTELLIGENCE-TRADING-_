import React from 'react';
import type { EADI_PROVENANCE_TAGS } from '../domain/architectureSpecsCatalog';

export type EadiProvenanceTag = (typeof EADI_PROVENANCE_TAGS)[number];

interface ProvenanceBadgeProps {
  tag: EadiProvenanceTag;
  label?: string;
  className?: string;
}

const TAG_STYLES: Record<EadiProvenanceTag, string> = {
  LIVE: 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300',
  PAPER: 'bg-cyan-950/60 border-cyan-700/70 text-cyan-300',
  SHADOW: 'bg-indigo-950/60 border-indigo-700/70 text-indigo-300',
  SIMULATED: 'bg-violet-950/60 border-violet-700/70 text-violet-300',
  SYNTHETIC: 'bg-fuchsia-950/60 border-fuchsia-700/70 text-fuchsia-300',
  HISTORICAL: 'bg-slate-900 border-slate-700 text-slate-300',
  STALE: 'bg-amber-950/60 border-amber-700/70 text-amber-300',
  UNAVAILABLE: 'bg-rose-950/60 border-rose-800/70 text-rose-300',
  UNVERIFIED: 'bg-amber-950/70 border-amber-600/80 text-amber-200',
};

export const ProvenanceBadge: React.FC<ProvenanceBadgeProps> = ({
  tag,
  label,
  className = '',
}) => {
  return (
    <span
      data-provenance-tag={tag}
      className={`inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold tracking-tight whitespace-nowrap shrink-0 ${TAG_STYLES[tag]} ${className}`}
    >
      {label ?? tag}
    </span>
  );
};
