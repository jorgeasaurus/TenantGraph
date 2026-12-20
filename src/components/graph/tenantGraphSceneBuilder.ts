import * as THREE from 'three';
import type { TenantGraph } from '../../models/tenantGraph';
import { computeNodeDegrees } from './graphLabelVisibility';
import { type GraphZone, layoutGraph } from './graphLayout';
import {
  createInstancedGraphLayer,
  type EdgeCurveHitData,
  type FocusUpdateState,
  type InstancedGraphLayer,
} from './instancedGraphLayer';

export type TenantGraphSceneBuild = {
  degrees: Map<string, number>;
  drawObjectCount: number;
  edgeCurves: Map<string, EdgeCurveHitData>;
  focusKey: string;
  focusedZone?: GraphZone;
  focusPoint?: THREE.Vector3;
  group: THREE.Group;
  instancedLayer: InstancedGraphLayer;
  positions: Map<string, THREE.Vector3>;
  zones: GraphZone[];
  dispose: () => void;
  setViewportSize: (width: number, height: number) => void;
  syncMedia: (getImage: (nodeId: string) => HTMLImageElement | undefined) => boolean;
  updateFocus: (focus: FocusUpdateState) => void;
};

type TenantGraphSceneOptions = {
  centralNodeId?: string;
  focusedZoneId?: string;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
  hoveredEdgeId?: string;
  hoveredNodeId?: string;
  selectedEdgeId?: string;
  selectedNodeId?: string;
};

export function buildTenantGraphScene({
  centralNodeId,
  focusedZoneId,
  getImage,
  graph,
  hoveredEdgeId,
  hoveredNodeId,
  selectedEdgeId,
  selectedNodeId,
}: TenantGraphSceneOptions): TenantGraphSceneBuild {
  const { positions, zones } = layoutGraph(graph, centralNodeId);
  const degrees = computeNodeDegrees(graph);
  const focusedZone = focusedZoneId ? zones.find((zone) => zone.id === focusedZoneId) : undefined;
  const instancedLayer = createInstancedGraphLayer(
    graph,
    positions,
    zones,
    {
      centralNodeId,
      focusedZoneId,
      hoveredEdgeId,
      hoveredNodeId,
      selectedEdgeId,
      selectedNodeId,
    },
    getImage,
  );

  return {
    degrees,
    drawObjectCount: instancedLayer.drawObjectCount,
    edgeCurves: instancedLayer.edgeCurves,
    focusKey: graphTopologyKey(graph),
    focusedZone,
    focusPoint: focusedZone?.center ?? focusPointForNode(positions, selectedNodeId ?? centralNodeId),
    group: instancedLayer.group,
    instancedLayer,
    positions,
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

export function graphTopologyKey(graph: TenantGraph): string {
  const nodeKey = graph.nodes.map((node) => node.id).join('|');
  const edgeKey = graph.edges
    .map((edge) => {
      const mode = edge.metadata?.targetMode ?? edge.metadata?.filterMode ?? edge.metadata?.caOutcome ?? '';
      return `${edge.id}:${String(mode)}`;
    })
    .join('|');
  return `${graph.nodes.length}:${graph.edges.length}:${nodeKey}::${edgeKey}`;
}

function focusPointForNode(
  positions: ReadonlyMap<string, THREE.Vector3>,
  nodeId: string | undefined,
): THREE.Vector3 | undefined {
  return nodeId ? positions.get(nodeId) : undefined;
}
