import React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import type { VsieEdge } from '../../domain/vsieCanonicalGraph';

export interface AtlasGraphEdgeData extends Record<string, unknown> {
  vsieEdge: VsieEdge;
  dimmed?: boolean;
}

export const AtlasGraphEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}) => {
  const { vsieEdge, dimmed } = (data ?? {}) as AtlasGraphEdgeData;
  const isCritical = Boolean(vsieEdge?.isCriticalPath);
  const verStatus = vsieEdge?.verificationStatus ?? 'VERIFIED';

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 10,
  });

  // Encoding per V1.1 Spec Part 4.2:
  // solid = VERIFIED, dashed = INFERRED, dotted = UNVERIFIED
  const strokeDasharray =
    verStatus === 'INFERRED'
      ? '6 4'
      : verStatus === 'UNVERIFIED'
      ? '2 4'
      : undefined;

  const strokeColor = isCritical
    ? '#EF4444'
    : vsieEdge?.relationType === 'AUDIT_FLOW'
    ? '#64748B'
    : '#3B82F6';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: isCritical ? 2 : 1.5,
          strokeDasharray,
          opacity: dimmed ? 0.16 : isCritical ? 0.95 : 0.68,
          filter: isCritical ? 'drop-shadow(0 0 4px rgba(239,68,68,0.28))' : undefined,
        }}
      />
      {vsieEdge?.label && !dimmed && (
        <EdgeLabelRenderer>
          <div
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            }}
            className={`absolute pointer-events-none px-1.5 py-[1px] rounded border text-[8.5px] font-mono uppercase tracking-[0.06em] ${
              isCritical
                ? 'bg-[#EF4444]/15 border-[#EF4444]/40 text-[#FCA5A5]'
                : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            {vsieEdge.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
