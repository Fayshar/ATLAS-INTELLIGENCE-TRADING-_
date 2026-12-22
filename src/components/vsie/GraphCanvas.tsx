import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  MiniMap,
  MarkerType,
  useReactFlow,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Hand,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Plus,
  RotateCcw,
  Scan,
} from 'lucide-react';
import type { VsieEdge, VsieNode } from '../../domain/vsieCanonicalGraph';
import { AtlasGraphNode, type AtlasGraphNodeData } from './AtlasGraphNode';
import { AtlasGraphEdge, type AtlasGraphEdgeData } from './AtlasGraphEdge';

interface GraphCanvasProps {
  nodes: VsieNode[];
  edges: VsieEdge[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  minHeightClass?: string;
}

const nodeTypes = {
  atlasNode: AtlasGraphNode,
};

const edgeTypes = {
  atlasEdge: AtlasGraphEdge,
};

const GraphCanvasInner: React.FC<GraphCanvasProps> = ({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
  minHeightClass = 'min-h-[440px]',
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { fitView, zoomIn, zoomOut, getZoom, setViewport } = useReactFlow();
  const [interactionMode, setInteractionMode] = useState<'SELECT' | 'PAN'>('PAN');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [mobileLegendOpen, setMobileLegendOpen] = useState(false);

  // Determine immediate neighbor IDs when a node is selected (for subtle highlight without visual clutter)
  const neighborIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedNodeId) return set;
    set.add(selectedNodeId);
    for (const e of edges) {
      if (e.source === selectedNodeId) set.add(e.target);
      if (e.target === selectedNodeId) set.add(e.source);
    }
    return set;
  }, [edges, selectedNodeId]);

  const rfNodes: Node<AtlasGraphNodeData>[] = useMemo(() => {
    // Render containment groups behind regular nodes
    const sorted = [...nodes].sort((a, b) => {
      if (a.componentType === 'CONTAINMENT_GROUP' && b.componentType !== 'CONTAINMENT_GROUP') return -1;
      if (a.componentType !== 'CONTAINMENT_GROUP' && b.componentType === 'CONTAINMENT_GROUP') return 1;
      return 0;
    });

    return sorted.map((n) => {
      const isGroup = n.componentType === 'CONTAINMENT_GROUP';
      const isSel = selectedNodeId === n.id;
      const isNeighbor = Boolean(selectedNodeId && neighborIds.has(n.id));
      const dimmed = false;

      return {
        id: n.id,
        type: 'atlasNode',
        position: n.position,
        draggable: !isGroup && interactionMode === 'SELECT',
        selectable: !isGroup,
        zIndex: isGroup ? 0 : isSel ? 30 : n.isCriticalPathNode ? 20 : 10,
        style: isGroup
          ? {
              width: n.width ?? 480,
              height: n.height ?? 220,
              zIndex: 0,
            }
          : undefined,
        data: {
          vsieNode: n,
          isSelected: isSel,
          isNeighborHighlighted: isNeighbor && !isSel,
          dimmed,
        },
      };
    });
  }, [nodes, selectedNodeId, neighborIds, interactionMode]);

  const rfEdges: Edge<AtlasGraphEdgeData>[] = useMemo(() => {
    return edges.map((e) => {
      const isCritical = Boolean(e.isCriticalPath);
      const dimmed = Boolean(
        selectedNodeId &&
          !isCritical &&
          e.source !== selectedNodeId &&
          e.target !== selectedNodeId
      );
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: 'atlasEdge',
        zIndex: isCritical ? 15 : 5,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: isCritical ? '#EF4444' : e.relationType === 'AUDIT_FLOW' ? '#64748B' : '#3B82F6',
        },
        data: {
          vsieEdge: e,
          dimmed,
        },
      };
    });
  }, [edges, selectedNodeId]);

  const handleFit = useCallback(() => {
    void fitView({ padding: 0.12, duration: 220 });
    window.setTimeout(() => setZoomPct(Math.round(getZoom() * 100)), 250);
  }, [fitView, getZoom]);

  const handleReset = useCallback(() => {
    void setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 180 });
    void fitView({ padding: 0.12, duration: 240 });
    window.setTimeout(() => setZoomPct(Math.round(getZoom() * 100)), 260);
  }, [fitView, getZoom, setViewport]);

  // Re-fit smoothly whenever visible node/edge count or container size changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.12, duration: 180 });
      setZoomPct(Math.round(getZoom() * 100));
    }, 90);
    return () => window.clearTimeout(timer);
  }, [nodes.length, edges.length, fitView, getZoom]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    let timer: number | undefined;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void fitView({ padding: 0.12, duration: 150 });
        setZoomPct(Math.round(getZoom() * 100));
      }, 120);
    });
    ro.observe(el);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [fitView, getZoom]);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
    window.setTimeout(() => {
      void fitView({ padding: 0.12, duration: 180 });
      setZoomPct(Math.round(getZoom() * 100));
    }, 100);
  }, [fitView, getZoom]);

  return (
    <div
      ref={wrapperRef}
      className={`relative rounded-[10px] border border-[var(--border-subtle)] atlas-dot-canvas overflow-hidden ${
        isFullscreen ? 'fixed inset-3 z-50 h-auto' : `w-full h-full ${minHeightClass}`
      }`}
    >
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.12 }}
        minZoom={0.18}
        maxZoom={1.75}
        panOnDrag
        zoomOnPinch
        zoomOnScroll
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_evt, node) => {
          const vsieNode = (node.data as AtlasGraphNodeData)?.vsieNode;
          if (vsieNode && vsieNode.componentType !== 'CONTAINMENT_GROUP') {
            onSelectNode(vsieNode.id);
          }
        }}
        onMoveEnd={(_evt, viewport) => {
          setZoomPct(Math.round((viewport?.zoom ?? 1) * 100));
        }}
      >
        {/* Bottom-left Minimap (desktop/tablet only) */}
        <MiniMap
          position="bottom-left"
          pannable
          zoomable
          className="!hidden sm:!block !bg-[var(--bg-shell)]/90 !border !border-[var(--border-subtle)] !rounded-[8px] !m-3"
          nodeColor={(n) => {
            const d = n.data as AtlasGraphNodeData;
            if (d?.vsieNode?.componentType === 'CONTAINMENT_GROUP') return 'rgba(148,163,184,0.12)';
            if (d?.vsieNode?.isCriticalPathNode) return '#EF4444';
            if (d?.vsieNode?.evidenceStatus === 'UNVERIFIED') return '#64748B';
            return '#3B82F6';
          }}
          maskColor="rgba(7, 11, 18, 0.58)"
          style={{ width: 132, height: 86 }}
        />
      </ReactFlow>

      {/* Top-left floating toolbar */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-0.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/92 p-1 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => setInteractionMode('SELECT')}
          title="Drag Nodes Mode"
          aria-label="Drag nodes mode"
          className={`p-1.5 rounded-[6px] transition-colors ${
            interactionMode === 'SELECT'
              ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <MousePointer2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setInteractionMode('PAN')}
          title="Pan Canvas Mode"
          aria-label="Pan canvas mode"
          className={`p-1.5 rounded-[6px] transition-colors ${
            interactionMode === 'PAN'
              ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          <Hand className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
        <button
          type="button"
          onClick={handleFit}
          title="Fit Graph to Screen"
          aria-label="Fit graph to screen"
          className="p-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <Scan className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleReset}
          title="Reset View"
          aria-label="Reset view"
          className="p-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Expand Canvas'}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Expand canvas'}
          className="p-1.5 rounded-[6px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Top-right zoom pill (− XX% +); clicking percentage fits entire graph */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/92 px-1.5 py-1 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => {
            void zoomOut({ duration: 150 });
            window.setTimeout(() => setZoomPct(Math.round(getZoom() * 100)), 170);
          }}
          aria-label="Zoom out"
          className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <Minus className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={handleFit}
          title="Click to fit graph"
          className="min-w-[38px] text-center text-[11px] font-mono tabular-nums text-[var(--text-primary)] hover:text-[#22D3EE] transition-colors"
        >
          {zoomPct}%
        </button>
        <button
          type="button"
          onClick={() => {
            void zoomIn({ duration: 150 });
            window.setTimeout(() => setZoomPct(Math.round(getZoom() * 100)), 170);
          }}
          aria-label="Zoom in"
          className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>

      {/* Bottom-right Legend: compact toggle on mobile so it never clips or obscures nodes */}
      <div className="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={() => setMobileLegendOpen((p) => !p)}
          className="sm:hidden px-2.5 py-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/95 text-[10.5px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {mobileLegendOpen ? 'Hide Legend' : 'Legend'}
        </button>
        <div
          className={`${
            mobileLegendOpen ? 'block' : 'hidden sm:block'
          } rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-shell)]/95 px-2.5 py-2 backdrop-blur-sm space-y-1.5 text-[10px] font-mono text-[var(--text-secondary)]`}
        >
          <div className="flex items-center gap-2">
            <span className="w-5 h-[2px] bg-[#EF4444] shrink-0" />
            <span className="text-[var(--text-primary)]">Critical path</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-5 h-[1.5px] bg-[#3B82F6] shrink-0" />
            <span>Verified flow</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-5 border-t-[1.5px] border-dashed border-[#3B82F6] shrink-0" />
            <span>Inferred edge</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-5 border-t-[1.5px] border-dotted border-[#64748B] shrink-0" />
            <span>Unverified / boundary</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export const GraphCanvas: React.FC<GraphCanvasProps> = (props) => (
  <ReactFlowProvider>
    <GraphCanvasInner {...props} />
  </ReactFlowProvider>
);
