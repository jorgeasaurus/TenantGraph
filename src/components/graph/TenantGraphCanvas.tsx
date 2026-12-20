import { useImperativeHandle, useState, type KeyboardEvent, type Ref } from 'react';
import type { TenantGraph } from '../../models/tenantGraph';
import { relatedEdges } from '../../utils/graphUtils';
import { describeHover } from './graphHoverCopy';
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
  onOpenInspector?: () => void;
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
  onOpenInspector,
  onSelectCluster,
  onSelectEdge,
  onSelectNode,
}: TenantGraphCanvasProps) {
  const [hover, setHover] = useState<TenantGraphHoverState>();
  const { getImage, version: nodeImageVersion } = useNodeImageCache(graph.nodes);
  const { containerRef, fitView, resetView } = useTenantGraphRenderer({
    centralNodeId,
    focusedZoneId,
    getImage,
    graph,
    nodeImageVersion,
    selectedEdgeId,
    selectedNodeId,
    onSelectCluster,
    onSelectEdge,
    onSelectNode,
    setHover,
  });

  useImperativeHandle(ref, () => ({ fitView, resetView }), [fitView, resetView]);

  const hoverCopy = hover ? describeHover(hover, graph) : undefined;

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' && selectedNodeId) {
      event.preventDefault();
      onOpenInspector?.();
      return;
    }

    if (event.key === 'n' || event.key === 'N') {
      if (graph.nodes.length === 0) {
        return;
      }
      event.preventDefault();
      const neighbors = selectedNodeId
        ? relatedEdges(graph, selectedNodeId).map((edge) =>
            edge.source === selectedNodeId ? edge.target : edge.source,
          )
        : [];
      const pool = neighbors.length > 0 ? [...new Set(neighbors)] : graph.nodes.map((node) => node.id);
      const currentIdx = selectedNodeId ? pool.indexOf(selectedNodeId) : -1;
      const step = event.shiftKey ? -1 : 1;
      const nextId = pool[(currentIdx + step + pool.length) % pool.length];
      if (nextId) {
        onSelectNode(nextId);
      }
    }
  };

  return (
    <section
      aria-label="Interactive tenant relationship graph. Press Command+K or slash to search, N to cycle connected nodes, Enter to inspect, F to fit view."
      className="graph-canvas"
      data-guide={dataGuide}
      tabIndex={0}
      ref={containerRef}
      onKeyDown={handleKeyDown}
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
