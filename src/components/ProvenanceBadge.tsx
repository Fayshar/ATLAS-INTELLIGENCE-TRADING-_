import React from 'react';
import type { EADI_PROVENANCE_TAGS } from '../domain/architectureSpecsCatalog';

export type EadiProvenanceTag = (typeof EADI_PROVENANCE_TAGS)[number];

interface ProvenanceBadgeProps {
  tag: EadiProvenanceTag;
  label?: string;
  className?: string;
}

const TAG_STYLES: Record<EadiProvenanceTag, string> = {
  LIVE: 'text-emerald-400',
  PAPER: 'text-blue-300',
  SHADOW: 'text-indigo-300',
  SIMULATED: 'text-violet-300',
  SYNTHETIC: 'text-fuchsia-300',
  HISTORICAL: 'text-slate-300',
  STALE: 'text-amber-300',
  UNAVAILABLE: 'text-rose-400',
  UNVERIFIED: 'text-amber-300',
};

export const ProvenanceBadge: React.FC<ProvenanceBadgeProps> = ({
  tag,
  label,
  className = '',
}) => {
  return (
    <span
      data-provenance-tag={tag}
      className={`inline-flex items-center font-mono text-[11px] font-semibold tracking-tight whitespace-nowrap shrink-0 ${TAG_STYLES[tag]} ${className}`}
    >
      · {label ?? tag}
    </span>
  );
};
