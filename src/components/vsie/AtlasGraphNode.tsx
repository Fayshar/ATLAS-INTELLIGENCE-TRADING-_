import React from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Activity,
  Box,
  Cpu,
  Database,
  Globe,
  Layers,
  Lock,
  Radio,
  Server,
  ShieldAlert,
  ShieldCheck,
  Workflow,
} from 'lucide-react';
import type { VsieNode } from '../../domain/vsieCanonicalGraph';

export interface AtlasGraphNodeData extends Record<string, unknown> {
  vsieNode: VsieNode;
  isSelected?: boolean;
  isNeighborHighlighted?: boolean;
  dimmed?: boolean;
}

function renderComponentIcon(node: VsieNode) {
  const cls = 'w-4 h-4';
  switch (node.componentType) {
    case 'EXTERNAL_FEED':
      return <Globe className={cls} />;
    case 'GOVERNANCE_GATE':
      return node.isCriticalPathNode ? (
        <ShieldAlert className={cls} />
      ) : (
        <ShieldCheck className={cls} />
      );
    case 'DATABASE':
      return <Database className={cls} />;
    case 'BROKER_ADAPTER':
      return <Radio className={cls} />;
    case 'ENGINE':
      return <Cpu className={cls} />;
    case 'DIVISION':
      return <Layers className={cls} />;
    case 'SERVICE':
      return <Server className={cls} />;
    case 'MODULE':
      return node.governanceState === 'LOCKED_SAFE' ? (
        <Lock className={cls} />
      ) : (
        <Box className={cls} />
      );
    case 'CONTAINMENT_GROUP':
      return <Workflow className={cls} />;
    default:
      return <Activity className={cls} />;
  }
}

function iconTileTone(node: VsieNode): string {
  if (node.isCriticalPathNode) {
    return 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/35';
  }
  if (node.evidenceStatus === 'UNVERIFIED') {
    return 'bg-[#64748B]/15 text-[#93A4B8] border-[#64748B]/30';
  }
  if (node.healthStatus === 'WARNING') {
    return 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30';
  }
  if (node.componentType === 'GOVERNANCE_GATE') {
    return 'bg-[#22C55E]/15 text-[#22C55E] border-[#22C55E]/30';
  }
  return 'bg-[#3B82F6]/15 text-[#60A5FA] border-[#3B82F6]/30';
}

function evidenceBadgeTone(status: VsieNode['evidenceStatus']): string {
  if (status === 'VERIFIED') return 'text-[#22C55E] border-[#22C55E]/30 bg-[#22C55E]/10';
  if (status === 'INFERRED') return 'text-[#F59E0B] border-[#F59E0B]/30 bg-[#F59E0B]/10';
  return 'text-[#93A4B8] border-[#64748B]/35 bg-[#64748B]/15';
}

export const AtlasGraphNode: React.FC<NodeProps> = ({ data }) => {
  const { vsieNode, isSelected, isNeighborHighlighted, dimmed } = data as AtlasGraphNodeData;

  // Containment boundary node matching reference screenshot dashed VPC box
  if (vsieNode.componentType === 'CONTAINMENT_GROUP') {
    return (
      <div
        className="w-full h-full rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-shell)]/45 p-3 pointer-events-none select-none flex flex-col justify-between"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-center text-[#93A4B8]">
              <Workflow className="w-3.5 h-3.5" />
            </div>
            <div className="leading-tight">
              <div className="text-[11px] font-semibold font-mono text-[var(--text-primary)] tracking-tight">
                {vsieNode.name}
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                {vsieNode.subtitle}
              </div>
            </div>
          </div>
          <span className="text-[9px] font-mono uppercase tracking-[0.06em] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)] bg-[var(--bg-panel)]">
            {vsieNode.governanceState}
          </span>
        </div>

        {vsieNode.zoneChips && vsieNode.zoneChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-auto pt-2">
            {vsieNode.zoneChips.map((chip) => (
              <div
                key={chip}
                className="flex items-center gap-1 px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)]/85 text-[10px] font-mono text-[var(--text-secondary)]"
              >
                <Lock className="w-2.5 h-2.5 text-[#5F7085]" />
                <span>{chip}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const isCrit = Boolean(vsieNode.isCriticalPathNode);
  const borderClass = isCrit
    ? 'atlas-critical-node'
    : isSelected
    ? 'border-[#22D3EE] ring-1 ring-[#22D3EE]/35'
    : isNeighborHighlighted
    ? 'border-[#3B82F6]/70'
    : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]';

  return (
    <div
      className={`relative min-w-[172px] max-w-[205px] rounded-[10px] border bg-[var(--bg-elevated)] px-2.5 py-2 transition-all cursor-pointer select-none ${borderClass} ${
        dimmed ? 'opacity-35' : 'opacity-100'
      }`}
    >
      {/* Handles for clean horizontal/vertical flows */}
      <Handle
        type="target"
        position={Position.Left}
        className="!w-1.5 !h-1.5 !bg-[var(--border-strong)] !border-0 opacity-0 group-hover:opacity-100"
      />
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        className="!w-1.5 !h-1.5 !bg-[var(--border-strong)] !border-0 opacity-0"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="!w-1.5 !h-1.5 !bg-[var(--border-strong)] !border-0 opacity-0"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom"
        className="!w-1.5 !h-1.5 !bg-[var(--border-strong)] !border-0 opacity-0"
      />

      {/* Restrained single-path critical alert dot (matches reference screenshot) */}
      {isCrit && (
        <span
          title="Part of active critical analysis path"
          className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center border border-[var(--bg-canvas)] shadow-sm"
        >
          !
        </span>
      )}

      <div className="flex items-start gap-2">
        <div
          className={`w-7 h-7 rounded-[7px] border shrink-0 flex items-center justify-center ${iconTileTone(
            vsieNode
          )}`}
        >
          {renderComponentIcon(vsieNode)}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[12px] font-semibold text-[var(--text-primary)] truncate">
            {vsieNode.name}
          </div>
          <div className="text-[10.5px] text-[var(--text-secondary)] truncate mt-0.5">
            {vsieNode.subtitle}
          </div>
        </div>
      </div>

      {/* Compact single-row metadata strip */}
      <div className="mt-2 flex items-center justify-between gap-1.5">
        <span
          className={`text-[9px] font-mono uppercase tracking-[0.06em] px-1.5 py-[1px] rounded border ${evidenceBadgeTone(
            vsieNode.evidenceStatus
          )}`}
        >
          {vsieNode.evidenceStatus}
        </span>
        <span className="text-[9px] font-mono uppercase tracking-[0.04em] text-[var(--text-muted)] truncate">
          {vsieNode.governanceState.replace('_', ' ')}
        </span>
      </div>
    </div>
  );
};
