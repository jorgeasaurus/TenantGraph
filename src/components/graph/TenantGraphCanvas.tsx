import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import type { TenantGraph } from '../../models/tenantGraph';
import { describeHover } from './graphHoverCopy';
import { GraphLabelLayer, type GraphLabelLayerHandle } from './GraphLabelLayer';
import type { GraphLayoutMode, ResolvedGraphLayoutMode } from './graphLayout';
import { useNodeImageCache } from './useNodeImageCache';
import { useTenantGraphRenderer, type TenantGraphHoverState } from './useTenantGraphRenderer';

export type TenantGraphCanvasHandle = {
  fitView: () => void;
  resetView: () => void;
};

export type TenantGraphCanvasProps = {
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
  onLayoutModeChange?: (mode: GraphLayoutMode) => void;
  onResolvedLayoutModeChange?: (mode: ResolvedGraphLayoutMode) => void;
  onSelectCluster?: (zoneId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onTilt25DChange?: (tilt25D: boolean) => void;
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
  const labelLayerRef = useRef<GraphLabelLayerHandle>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const { getImage, version: nodeImageVersion } = useNodeImageCache(graph.nodes);
  const { containerRef, fitView, resetView } = useTenantGraphRenderer({
    activePathNodeIds,
    centralNodeId,
    expandedFromNodeId,
    focusedZoneId,
    getImage,
    graph,
    labelLayerRef,
    layoutMode,
    nodeImageVersion,
    selectedEdgeId,
    selectedNodeId,
    tilt25D,
    tooltipRef,
    onResolvedLayoutModeChange,
    onSelectCluster,
    onSelectEdge,
    onSelectNode,
    setHover,
  });

  useImperativeHandle(ref, () => ({ fitView, resetView }), [fitView, resetView]);

  const hoverCopy = useMemo(() => (hover ? describeHover(hover, graph) : undefined), [graph, hover]);

  return (
    <section
      aria-label="Interactive tenant relationship graph. Use the toolbar and sidebar controls to search, filter, reset, and inspect objects."
      className="graph-canvas"
      data-guide={dataGuide}
      ref={containerRef}
    >
      <GraphLabelLayer ref={labelLayerRef} />
      {hover && hoverCopy && (
        <div
          className="graph-tooltip"
          ref={tooltipRef}
          style={{
            transform: `translate3d(${Math.round(hover.initialX + 14)}px, ${Math.round(hover.initialY + 14)}px, 0)`,
          }}
        >
          <strong>{hoverCopy.title}</strong>
          <span>{hoverCopy.subtitle}</span>
          {hoverCopy.detail && <small>{hoverCopy.detail}</small>}
        </div>
      )}
    </section>
  );
}
