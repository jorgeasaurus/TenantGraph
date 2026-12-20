import { useImperativeHandle, useState, type Ref } from 'react';
import type { TenantGraph } from '../../models/tenantGraph';
import { describeHover } from './graphHoverCopy';
import type { GraphLayoutMode, ResolvedGraphLayoutMode } from './graphLayout';
import { useNodeImageCache } from './useNodeImageCache';
import { useTenantGraphRenderer, type TenantGraphHoverState } from './useTenantGraphRenderer';

export type TenantGraphCanvasHandle = {
  fitView: () => void;
  resetView: () => void;
};

type TenantGraphCanvasProps = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  'data-guide'?: string;
  expandedFromNodeId?: string;
  focusedZoneId?: string;
  graph: TenantGraph;
  layoutMode?: GraphLayoutMode;
  ref?: Ref<TenantGraphCanvasHandle>;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  tilt25D?: boolean;
  onResolvedLayoutModeChange?: (mode: ResolvedGraphLayoutMode) => void;
  onSelectCluster?: (zoneId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  onSelectNode: (nodeId: string) => void;
};

export function TenantGraphCanvas({
  activePathNodeIds,
  centralNodeId,
  'data-guide': dataGuide,
  expandedFromNodeId,
  focusedZoneId,
  graph,
  layoutMode = 'auto',
  ref,
  selectedEdgeId,
  selectedNodeId,
  tilt25D = false,
  onResolvedLayoutModeChange,
  onSelectCluster,
  onSelectEdge,
  onSelectNode,
}: TenantGraphCanvasProps) {
  const [hover, setHover] = useState<TenantGraphHoverState>();
  const { getImage, version: nodeImageVersion } = useNodeImageCache(graph.nodes);
  const { containerRef, fitView, resetView } = useTenantGraphRenderer({
    activePathNodeIds,
    centralNodeId,
    expandedFromNodeId,
    focusedZoneId,
    getImage,
    graph,
    layoutMode,
    nodeImageVersion,
    selectedEdgeId,
    selectedNodeId,
    tilt25D,
    onResolvedLayoutModeChange,
    onSelectCluster,
    onSelectEdge,
    onSelectNode,
    setHover,
  });

  useImperativeHandle(ref, () => ({ fitView, resetView }), [fitView, resetView]);

  const hoverCopy = hover ? describeHover(hover, graph) : undefined;

  return (
    <section
      aria-label="Interactive tenant relationship graph. Use the toolbar and sidebar controls to search, filter, reset, and inspect objects."
      className="graph-canvas"
      data-guide={dataGuide}
      ref={containerRef}
    >
      {hover && hoverCopy && (
        <div className="graph-tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <strong>{hoverCopy.title}</strong>
          <span>{hoverCopy.subtitle}</span>
          {hoverCopy.detail && <small>{hoverCopy.detail}</small>}
        </div>
      )}
    </section>
  );
}
