import * as THREE from 'three';
import type { TenantGraph } from '../../models/tenantGraph';
import { computeNodeDegrees } from './graphLabelVisibility';
import {
  type CausalLaneGuide,
  type GraphLayoutMode,
  type GraphZone,
  type HopRingGuide,
  layoutGraph,
  type LayoutStabilityMetrics,
  type ResolvedGraphLayoutMode,
} from './graphLayout';
import {
  createInstancedGraphLayer,
  type EdgeCurveHitData,
  type FocusUpdateState,
  type InstancedGraphLayer,
} from './instancedGraphLayer';

export type TenantGraphSceneBuild = {
  anchorNodeId?: string;
  degrees: Map<string, number>;
  drawObjectCount: number;
  edgeCurves: Map<string, EdgeCurveHitData>;
  focusKey: string;
  focusedZone?: GraphZone;
  focusPoint?: THREE.Vector3;
  group: THREE.Group;
  instancedLayer: InstancedGraphLayer;
  laneGuides: CausalLaneGuide[];
  layoutMode: ResolvedGraphLayoutMode;
  newlyAddedNodeIds: string[];
  positions: Map<string, THREE.Vector3>;
  primaryFocusNodeIds: string[];
  ringGuides: HopRingGuide[];
  stability: LayoutStabilityMetrics;
  zones: GraphZone[];
  dispose: () => void;
  setViewportSize: (width: number, height: number) => void;
  syncMedia: (getImage: (nodeId: string) => HTMLImageElement | undefined) => boolean;
  updateFocus: (focus: FocusUpdateState) => void;
};

type TenantGraphSceneOptions = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  expandedFromNodeId?: string;
  focusedZoneId?: string;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
  hoveredEdgeId?: string;
  hoveredNodeId?: string;
  layoutMode?: GraphLayoutMode;
  previousAnchorNodeId?: string;
  previousMode?: ResolvedGraphLayoutMode;
  previousPositions?: ReadonlyMap<string, THREE.Vector3>;
  selectedEdgeId?: string;
  selectedNodeId?: string;
};

export function buildTenantGraphScene({
  activePathNodeIds,
  centralNodeId,
  expandedFromNodeId,
  focusedZoneId,
  getImage,
  graph,
  hoveredEdgeId,
  hoveredNodeId,
  layoutMode = 'auto',
  previousAnchorNodeId,
  previousMode,
  previousPositions,
  selectedEdgeId,
  selectedNodeId,
}: TenantGraphSceneOptions): TenantGraphSceneBuild {
  const layout = layoutGraph(graph, {
    activePathNodeIds,
    centralNodeId,
    expandedFromNodeId,
    layoutMode,
    previousAnchorNodeId,
    previousMode,
    previousPositions,
    selectedNodeId,
  });

  const { anchorNodeId, laneGuides, mode, positions, primaryFocusNodeIds, ringGuides, stability, zones } = layout;
  const causalFocusNodeIds =
    mode === 'causalFlow' && primaryFocusNodeIds.length > 0 && primaryFocusNodeIds.length < graph.nodes.length
      ? primaryFocusNodeIds
      : [];
  const degrees = computeNodeDegrees(graph);
  const focusedZone = focusedZoneId ? zones.find((zone) => zone.id === focusedZoneId) : undefined;
  const newlyAddedNodeIds = previousPositions
    ? graph.nodes.filter((node) => !previousPositions.has(node.id)).map((node) => node.id)
    : [];

  const instancedLayer = createInstancedGraphLayer(
    graph,
    positions,
    zones,
    {
      centralNodeId: anchorNodeId ?? centralNodeId,
      focusedZoneId,
      hoveredEdgeId,
      hoveredNodeId,
      primaryFocusNodeIds: causalFocusNodeIds,
      selectedEdgeId,
      selectedNodeId,
    },
    getImage,
    { laneGuides, mode, ringGuides },
  );

  return {
    anchorNodeId,
    degrees,
    drawObjectCount: instancedLayer.drawObjectCount,
    edgeCurves: instancedLayer.edgeCurves,
    focusKey: graphTopologyKey(graph, mode, anchorNodeId, activePathNodeIds),
    focusedZone,
    focusPoint: focusedZone?.center ?? focusPointForNode(positions, selectedNodeId ?? anchorNodeId ?? centralNodeId),
    group: instancedLayer.group,
    instancedLayer,
    laneGuides,
    layoutMode: mode,
    newlyAddedNodeIds,
    positions,
    primaryFocusNodeIds: causalFocusNodeIds,
    ringGuides,
    stability,
    zones,
    dispose: instancedLayer.dispose,
    setViewportSize: instancedLayer.setViewportSize,
    syncMedia: instancedLayer.syncMedia,
    updateFocus: instancedLayer.updateFocus,
  };
}

export function pointsForZone(zone: GraphZone, positions: ReadonlyMap<string, THREE.Vector3>): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (const nodeId of zone.nodeIds) {
    const position = positions.get(nodeId);
    if (position) {
      points.push(position);
    }
  }
  return points;
}

export function graphTopologyKey(
  graph: TenantGraph,
  resolvedMode?: ResolvedGraphLayoutMode,
  anchorNodeId?: string,
  activePathNodeIds?: readonly string[],
): string {
  const nodeKey = graph.nodes.map((node) => node.id).join('|');
  const edgeKey = graph.edges
    .map((edge) => {
      const mode = edge.metadata?.targetMode ?? edge.metadata?.filterMode ?? edge.metadata?.caOutcome ?? '';
      return `${edge.id}:${String(mode)}`;
    })
    .join('|');
  const pathKey = activePathNodeIds?.join('>') ?? '';
  return `${resolvedMode ?? ''}:${anchorNodeId ?? ''}:${pathKey}:${graph.nodes.length}:${graph.edges.length}:${nodeKey}::${edgeKey}`;
}

function focusPointForNode(
  positions: ReadonlyMap<string, THREE.Vector3>,
  nodeId: string | undefined,
): THREE.Vector3 | undefined {
  return nodeId ? positions.get(nodeId) : undefined;
}
