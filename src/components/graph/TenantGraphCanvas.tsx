import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import type { TenantGraph } from '../../models/tenantGraph';
import { describeHover } from './graphHoverCopy';
import { GraphLabelLayer, type GraphLabelLayerHandle } from './GraphLabelLayer';
import { useNodeImageCache } from './useNodeImageCache';
import { useTenantGraphRenderer, type TenantGraphHoverState } from './useTenantGraphRenderer';

export type TenantGraphCanvasHandle = {
  fitView: () => void;
  resetView: () => void;
};

type TenantGraphCanvasProps = {
  centralNodeId?: string;
  'data-guide'?: string;
  focusedZoneId?: string;
  graph: TenantGraph;
  ref?: Ref<TenantGraphCanvasHandle>;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  onSelectEdge: (edgeId: string) => void;
  onSelectCluster?: (zoneId: string) => void;
  onSelectNode: (nodeId: string) => void;
};

export function TenantGraphCanvas({
  centralNodeId,
  'data-guide': dataGuide,
  focusedZoneId,
  graph,
  ref,
  selectedEdgeId,
  selectedNodeId,
  onSelectCluster,
  onSelectEdge,
  onSelectNode,
}: TenantGraphCanvasProps) {
  const [hover, setHover] = useState<TenantGraphHoverState>();
  const labelLayerRef = useRef<GraphLabelLayerHandle>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const { getImage, version: nodeImageVersion } = useNodeImageCache(graph.nodes);
  const { containerRef, fitView, resetView } = useTenantGraphRenderer({
    centralNodeId,
    focusedZoneId,
    getImage,
    graph,
    labelLayerRef,
    nodeImageVersion,
    selectedEdgeId,
    selectedNodeId,
    tooltipRef,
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
          style={{ transform: `translate3d(${Math.round(hover.initialX + 14)}px, ${Math.round(hover.initialY + 14)}px, 0)` }}
        >
          <strong>{hoverCopy.title}</strong>
          <span>{hoverCopy.subtitle}</span>
          {hoverCopy.detail && <small>{hoverCopy.detail}</small>}
        </div>
      )}
    </section>
  );
}
