import * as THREE from 'three';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import { edgeColors, isVirtualTenantGroup, relationshipLabel, stableHash } from '../../utils/graphUtils';
import { type GraphLabelData } from './graphLabelVisibility';
import {
  type GraphLayoutMode,
  type GraphZone,
  type LayoutStabilityMetrics,
  type ResolvedGraphLayoutMode,
  layoutGraph,
  makeEdgeGeometry,
} from './graphLayout';
import {
  buildRelationshipDistances,
  directionEndpoints,
  edgeLabelPosition,
  edgeOffsetVector,
  edgeRelevanceOpacity,
  edgeVisual,
  labelPriority,
  nodeDisplayOpacity,
  nodeRelevanceOpacity,
  nodeSignalColor,
} from './graphVisualPolicy';
import { iconColor, makeNodeIcon } from './nodeIcons';
import {
  enableGraphBloom,
  makeCausalLaneGuides,
  makeDependencyPulse,
  makeEdgeArrow,
  makeEdgeLabel,
  makeFocusRings,
  makeGraphParticleField,
  makeHopRingGuides,
  makeLabel,
  makeNodeIllumination,
  makeNodeLayers,
  makeRelationshipFlowPulse,
  makeSelectionAnchor,
  makeSemanticZone,
  renderLayers,
  setPulse,
  visualBrillianceOpacity,
} from './threeGraphObjects';

export type TenantGraphSceneBuild = {
  anchorNodeId?: string;
  edgePickables: THREE.Object3D[];
  flowObjects: THREE.Object3D[];
  focusKey: string;
  focusedZone?: GraphZone;
  focusPoint?: THREE.Vector3;
  group: THREE.Group;
  illuminationKey: string;
  illuminationObjects: THREE.Object3D[];
  labelSprites: THREE.Sprite[];
  layoutMode: ResolvedGraphLayoutMode;
  newlyAddedPositions: THREE.Vector3[];
  nodePickables: THREE.Object3D[];
  particleObjects: THREE.Object3D[];
  positions: Map<string, THREE.Vector3>;
  primaryFocusPositions: THREE.Vector3[];
  pulseObjects: THREE.Object3D[];
  stability: LayoutStabilityMetrics;
  zonePickables: THREE.Object3D[];
};

type TenantGraphSceneOptions = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  expandedFromNodeId?: string;
  focusedZoneId?: string;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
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
  layoutMode = 'auto',
  previousAnchorNodeId,
  previousMode,
  previousPositions,
  selectedEdgeId,
  selectedNodeId,
}: TenantGraphSceneOptions): TenantGraphSceneBuild {
  const group = new THREE.Group();
  const edgePickables: THREE.Object3D[] = [];
  const flowObjects: THREE.Object3D[] = [];
  const illuminationObjects: THREE.Object3D[] = [];
  const labelSprites: THREE.Sprite[] = [];
  const nodePickables: THREE.Object3D[] = [];
  const particleObjects: THREE.Object3D[] = [];
  const pulseObjects: THREE.Object3D[] = [];
  const zonePickables: THREE.Object3D[] = [];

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
  const { positions, zones } = layout;

  const relationshipDistances = buildRelationshipDistances(graph, selectedNodeId);
  const hasRelationshipFocus = Boolean(selectedNodeId && relationshipDistances.size > 0);
  const focusedZone = focusedZoneId ? zones.find((zone) => zone.id === focusedZoneId) : undefined;
  const focusedZoneNodeIds = new Set(focusedZone?.nodeIds ?? []);
  const hasZoneFocus = Boolean(focusedZone && focusedZoneNodeIds.size > 0);
  const activePathSet = new Set(activePathNodeIds ?? []);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const degreeByNodeId = computeDegreeMap(graph);

  const particles = makeGraphParticleField(positions, graph.nodes.length);
  particleObjects.push(particles.object);
  group.add(particles.object);

  if (layout.mode === 'hopRing') {
    if (layout.ringGuides.length > 0) {
      group.add(makeHopRingGuides(layout.ringGuides));
    }
    for (const zone of zones) {
      const zoneObject = makeSemanticZone(zone);
      zonePickables.push(...zoneObject.zonePickables);
      group.add(zoneObject.object);
    }
  } else if (layout.laneGuides.length > 0) {
    group.add(makeCausalLaneGuides(layout.laneGuides));
  }

  addEdges({
    activePathSet,
    centralNodeId: layout.anchorNodeId,
    edgePickables,
    flowObjects,
    focusedZoneNodeIds,
    graph,
    group,
    hasRelationshipFocus,
    hasZoneFocus,
    layoutMode: layout.mode,
    nodeById,
    positions,
    pulseObjects,
    relationshipDistances,
    selectedEdgeId,
    selectedNodeId,
  });

  addNodes({
    activePathSet,
    centralNodeId: layout.anchorNodeId,
    degreeByNodeId,
    focusedZoneNodeIds,
    getImage,
    graph,
    group,
    hasRelationshipFocus,
    hasZoneFocus,
    illuminationObjects,
    labelSprites,
    nodePickables,
    positions,
    pulseObjects,
    relationshipDistances,
    selectedNodeId,
  });

  const primaryFocusPositions: THREE.Vector3[] = [];
  for (const id of layout.primaryFocusNodeIds) {
    const pos = positions.get(id);
    if (pos) {
      primaryFocusPositions.push(pos);
    }
  }

  const newlyAddedPositions: THREE.Vector3[] = [];
  if (previousPositions && previousPositions.size > 0) {
    for (const [id, pos] of positions.entries()) {
      if (!previousPositions.has(id)) {
        newlyAddedPositions.push(pos);
      }
    }
  }

  return {
    anchorNodeId: layout.anchorNodeId,
    edgePickables,
    flowObjects,
    focusKey: cameraFocusKey(
      layout.mode,
      layout.anchorNodeId,
      focusedZoneId,
      activePathNodeIds,
      graph.nodes.length === 0,
    ),
    focusedZone,
    focusPoint: focusedZone?.center ?? focusPointForNode(positions, selectedNodeId ?? layout.anchorNodeId),
    group,
    illuminationKey: graphIlluminationKey(graph),
    illuminationObjects,
    labelSprites,
    layoutMode: layout.mode,
    newlyAddedPositions,
    nodePickables,
    particleObjects,
    positions,
    primaryFocusPositions,
    pulseObjects,
    stability: layout.stability,
    zonePickables,
  };
}

type EdgeBuildContext = {
  activePathSet: ReadonlySet<string>;
  centralNodeId?: string;
  edgePickables: THREE.Object3D[];
  flowObjects: THREE.Object3D[];
  focusedZoneNodeIds: Set<string>;
  graph: TenantGraph;
  group: THREE.Group;
  hasRelationshipFocus: boolean;
  hasZoneFocus: boolean;
  layoutMode: ResolvedGraphLayoutMode;
  nodeById: Map<string, TenantNode>;
  positions: Map<string, THREE.Vector3>;
  pulseObjects: THREE.Object3D[];
  relationshipDistances: Map<string, number>;
  selectedEdgeId?: string;
  selectedNodeId?: string;
};

function addEdges({
  activePathSet,
  centralNodeId,
  edgePickables,
  flowObjects,
  focusedZoneNodeIds,
  graph,
  group,
  hasRelationshipFocus,
  hasZoneFocus,
  layoutMode,
  nodeById,
  positions,
  pulseObjects,
  relationshipDistances,
  selectedEdgeId,
  selectedNodeId,
}: EdgeBuildContext): void {
  let anchorFlowCount = 0;

  for (const edge of graph.edges) {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) {
      continue;
    }

    const color = edgeColors[edge.type] ?? '#64748b';
    const visual = edgeVisual(edge.type);
    const onActivePath = activePathSet.size >= 2 && activePathSet.has(edge.source) && activePathSet.has(edge.target);
    const activeEdge =
      onActivePath ||
      edge.id === selectedEdgeId ||
      edge.source === selectedNodeId ||
      edge.target === selectedNodeId;
    const edgeInFocusedZone = focusedZoneNodeIds.has(edge.source) && focusedZoneNodeIds.has(edge.target);
    const edgeTouchesAnchor =
      edge.source === selectedNodeId ||
      edge.target === selectedNodeId ||
      edge.source === centralNodeId ||
      edge.target === centralNodeId;
    const relevanceOpacity = edgeRelevanceOpacity(edge, relationshipDistances, hasRelationshipFocus);
    const dimmedEdge =
      (hasRelationshipFocus && relevanceOpacity <= 0.25 && !activeEdge) ||
      (hasZoneFocus && !edgeInFocusedZone && !activeEdge);
    const opacity = dimmedEdge
      ? visual.dimOpacity
      : activeEdge
        ? visual.activeOpacity
        : edgeTouchesAnchor
          ? Math.min(visual.activeOpacity * 0.86, Math.max(visual.opacity, relevanceOpacity))
          : Math.min(visual.opacity, relevanceOpacity);
    const material = makeEdgeMaterial(color, opacity, visual.dashSize, visual.gapSize);
    const line = new THREE.Line(makeEdgeGeometry(source, target, edge.id, layoutMode), material);
    if (line.material instanceof THREE.LineDashedMaterial) {
      line.computeLineDistances();
    }
    line.userData.edge = edge;
    line.renderOrder = activeEdge ? renderLayers.interactions : renderLayers.edges;
    edgePickables.push(line);
    group.add(line);

    if (visual.doubleLine) {
      const offset = edgeOffsetVector(source, target, 3.4);
      const secondLine = new THREE.Line(
        makeEdgeGeometry(source.clone().add(offset), target.clone().add(offset), `${edge.id}:double`, layoutMode),
        material.clone() as THREE.LineBasicMaterial | THREE.LineDashedMaterial,
      );
      if (secondLine.material instanceof THREE.LineDashedMaterial) {
        secondLine.computeLineDistances();
      }
      secondLine.renderOrder = line.renderOrder;
      group.add(secondLine);
    }

    anchorFlowCount = addRelationshipCues({
      activeEdge,
      anchorFlowCount,
      centralNodeId,
      color,
      dimmedEdge,
      edge,
      edgeTouchesAnchor,
      flowObjects,
      graph,
      group,
      hasRelationshipFocus,
      nodeById,
      pulseObjects,
      selectedNodeId,
      source,
      target,
      visual,
    });
  }
}

function makeEdgeMaterial(
  color: string,
  opacity: number,
  dashSize?: number,
  gapSize?: number,
): THREE.LineBasicMaterial | THREE.LineDashedMaterial {
  if (dashSize && gapSize) {
    return new THREE.LineDashedMaterial({
      blending: THREE.AdditiveBlending,
      color,
      dashSize,
      depthWrite: false,
      gapSize,
      opacity: visualBrillianceOpacity(opacity),
      transparent: true,
    });
  }

  return new THREE.LineBasicMaterial({
    blending: THREE.AdditiveBlending,
    color,
    depthWrite: false,
    opacity: visualBrillianceOpacity(opacity),
    transparent: true,
  });
}

type RelationshipCueContext = {
  activeEdge: boolean;
  anchorFlowCount: number;
  centralNodeId?: string;
  color: string;
  dimmedEdge: boolean;
  edge: TenantEdge;
  edgeTouchesAnchor: boolean;
  flowObjects: THREE.Object3D[];
  graph: TenantGraph;
  group: THREE.Group;
  hasRelationshipFocus: boolean;
  nodeById: Map<string, TenantNode>;
  pulseObjects: THREE.Object3D[];
  selectedNodeId?: string;
  source: THREE.Vector3;
  target: THREE.Vector3;
  visual: ReturnType<typeof edgeVisual>;
};

function addRelationshipCues({
  activeEdge,
  anchorFlowCount,
  centralNodeId,
  color,
  dimmedEdge,
  edge,
  edgeTouchesAnchor,
  flowObjects,
  graph,
  group,
  hasRelationshipFocus,
  nodeById,
  pulseObjects,
  selectedNodeId,
  source,
  target,
  visual,
}: RelationshipCueContext): number {
  let nextAnchorFlowCount = anchorFlowCount;
  const sourceNode = nodeById.get(edge.source);
  const targetNode = nodeById.get(edge.target);
  const arrowEndpoints = directionEndpoints(edge, source, target, sourceNode, targetNode);
  if (arrowEndpoints && !dimmedEdge) {
    group.add(makeEdgeArrow(arrowEndpoints.source, arrowEndpoints.target, color, activeEdge ? 0.82 : 0.46));
  }
  if (visual.animated && !dimmedEdge) {
    const pulse = makeDependencyPulse(source, target, color, stableHash(edge.id));
    pulseObjects.push(pulse);
    group.add(pulse);
  }
  if (edgeTouchesAnchor && !dimmedEdge && anchorFlowCount < 48) {
    const pulseStartsAtSource = edge.source === selectedNodeId || edge.source === centralNodeId;
    const flowPulse = makeRelationshipFlowPulse(
      pulseStartsAtSource ? source : target,
      pulseStartsAtSource ? target : source,
      color,
      stableHash(edge.id),
      activeEdge,
    );
    flowObjects.push(flowPulse);
    group.add(flowPulse);
    nextAnchorFlowCount += 1;
  }

  if ((activeEdge || (!hasRelationshipFocus && graph.edges.length <= 36)) && !dimmedEdge) {
    group.add(makeEdgeLabel(relationshipLabel(edge), edgeLabelPosition(source, target, edge.id), color, activeEdge));
  }

  return nextAnchorFlowCount;
}

type NodeBuildContext = {
  activePathSet: ReadonlySet<string>;
  centralNodeId?: string;
  degreeByNodeId: ReadonlyMap<string, number>;
  focusedZoneNodeIds: Set<string>;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
  group: THREE.Group;
  hasRelationshipFocus: boolean;
  hasZoneFocus: boolean;
  illuminationObjects: THREE.Object3D[];
  labelSprites: THREE.Sprite[];
  nodePickables: THREE.Object3D[];
  positions: Map<string, THREE.Vector3>;
  pulseObjects: THREE.Object3D[];
  relationshipDistances: Map<string, number>;
  selectedNodeId?: string;
};

function addNodes({
  activePathSet,
  centralNodeId,
  degreeByNodeId,
  focusedZoneNodeIds,
  getImage,
  graph,
  group,
  hasRelationshipFocus,
  hasZoneFocus,
  illuminationObjects,
  labelSprites,
  nodePickables,
  positions,
  pulseObjects,
  relationshipDistances,
  selectedNodeId,
}: NodeBuildContext): void {
  for (const node of graph.nodes) {
    const position = positions.get(node.id);
    if (!position) {
      continue;
    }

    const isCentral = node.id === centralNodeId;
    const isSelected = node.id === selectedNodeId;
    const inActivePath = activePathSet.has(node.id);
    const relationshipDistance = relationshipDistances.get(node.id);
    const nodeOpacity = inActivePath ? 1 : nodeRelevanceOpacity(relationshipDistance, hasRelationshipFocus);
    const dimmedByZone = hasZoneFocus && !focusedZoneNodeIds.has(node.id);
    const dimmed = !inActivePath && ((hasRelationshipFocus && nodeOpacity <= 0.25) || dimmedByZone);
    const isActive = isCentral || isSelected || inActivePath || relationshipDistance === 0 || relationshipDistance === 1;
    const iconSize = isSelected ? 34 : isCentral || inActivePath ? 32 : 22;
    const color = iconColor(node);

    const illumination = makeNodeIllumination(position, iconSize, color, {
      dimmed,
      prominent: isCentral || isSelected || inActivePath,
    });
    illuminationObjects.push(...(illumination.illuminationObjects ?? []));
    group.add(illumination.object);

    const layers = makeNodeLayers(position, iconSize, color, {
      active: isActive,
      dimmed,
      signalColor: nodeSignalColor(node),
    });
    pulseObjects.push(...(layers.pulseObjects ?? []));
    group.add(layers.object);
    if (isCentral || isSelected) {
      addSelectedNodeCues(group, pulseObjects, node, position, iconSize, color, isCentral);
    }
    addNodeIcon({
      color,
      dimmedByZone,
      getImage,
      group,
      iconSize,
      isCentral,
      isSelected,
      node,
      nodeOpacity,
      nodePickables,
      position,
    });
    addNodeLabel({
      color,
      degree: degreeByNodeId.get(node.id) ?? 0,
      group,
      inActivePath,
      isCentral,
      isSelected,
      labelSprites,
      node,
      position,
      relationshipDistance,
    });
  }
}

function addSelectedNodeCues(
  group: THREE.Group,
  pulseObjects: THREE.Object3D[],
  node: TenantNode,
  position: THREE.Vector3,
  iconSize: number,
  color: string,
  isCentral: boolean,
): void {
  const haloOpacity = visualBrillianceOpacity(isCentral ? 0.34 : 0.28);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(iconSize * 0.8, 18, 10),
    new THREE.MeshBasicMaterial({
      blending: THREE.AdditiveBlending,
      color,
      depthWrite: false,
      opacity: haloOpacity,
      transparent: true,
    }),
  );
  halo.position.copy(position);
  halo.renderOrder = renderLayers.interactions + 2;
  enableGraphBloom(halo);
  setPulse(halo, haloOpacity, stableHash(node.id) * 0.01, 0.08, 1.7);
  pulseObjects.push(halo);
  group.add(halo);
  const anchor = makeSelectionAnchor(position, iconSize, color, stableHash(node.id));
  pulseObjects.push(...(anchor.pulseObjects ?? []));
  group.add(anchor.object);
  const focusRings = makeFocusRings(position, iconSize * 0.42, color, stableHash(node.id));
  pulseObjects.push(...(focusRings.pulseObjects ?? []));
  group.add(focusRings.object);
}

type NodeIconContext = {
  color: string;
  dimmedByZone: boolean;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  group: THREE.Group;
  iconSize: number;
  isCentral: boolean;
  isSelected: boolean;
  node: TenantNode;
  nodeOpacity: number;
  nodePickables: THREE.Object3D[];
  position: THREE.Vector3;
};

function addNodeIcon({
  color,
  dimmedByZone,
  getImage,
  group,
  iconSize,
  isCentral,
  isSelected,
  node,
  nodeOpacity,
  nodePickables,
  position,
}: NodeIconContext): void {
  const icon = makeNodeIcon(node, color, isCentral || isSelected, getImage(node.id));
  icon.position.copy(position);
  icon.scale.set(iconSize, iconSize, 1);
  icon.userData.node = node;
  icon.renderOrder = isSelected ? renderLayers.interactions + 3 : renderLayers.nodes + 2;
  (icon.material as THREE.SpriteMaterial).opacity = dimmedByZone
    ? 0.14
    : nodeDisplayOpacity(nodeOpacity, isCentral || isSelected);
  nodePickables.push(icon);
  group.add(icon);
}

type NodeLabelContext = {
  color: string;
  degree: number;
  group: THREE.Group;
  inActivePath: boolean;
  isCentral: boolean;
  isSelected: boolean;
  labelSprites: THREE.Sprite[];
  node: TenantNode;
  position: THREE.Vector3;
  relationshipDistance?: number;
};

function addNodeLabel({
  color,
  degree,
  group,
  inActivePath,
  isCentral,
  isSelected,
  labelSprites,
  node,
  position,
  relationshipDistance,
}: NodeLabelContext): void {
  const prominent = isCentral || isSelected || inActivePath;
  const label = makeLabel(node.label, position, prominent, color);
  label.userData.graphLabel = {
    basePosition: position.clone(),
    direct: relationshipDistance === 1,
    labelText: node.label,
    nodeId: node.id,
    priority: labelPriority(isSelected, isCentral, relationshipDistance, {
      degree,
      inActivePath,
      isBroadTarget: isVirtualTenantGroup(node),
    }),
    prominent,
    relationshipDistance,
    selected: isSelected,
  } satisfies GraphLabelData;
  const labelMaterial = label.material as THREE.SpriteMaterial;
  labelMaterial.opacity = 0;
  label.visible = false;
  labelSprites.push(label);
  group.add(label);
}

export function pointsForZone(zone: GraphZone, positions: Map<string, THREE.Vector3>): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (const nodeId of zone.nodeIds) {
    const position = positions.get(nodeId);
    if (position) {
      points.push(position);
    }
  }
  return points;
}

function computeDegreeMap(graph: TenantGraph): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const edge of graph.edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }
  return degrees;
}

function focusPointForNode(positions: Map<string, THREE.Vector3>, nodeId: string | undefined): THREE.Vector3 | undefined {
  return nodeId ? positions.get(nodeId) : undefined;
}

function cameraFocusKey(
  layoutMode: ResolvedGraphLayoutMode,
  anchorNodeId: string | undefined,
  focusedZoneId: string | undefined,
  activePathNodeIds: readonly string[] | undefined,
  isEmpty: boolean,
): string {
  return [
    isEmpty ? 'empty' : 'loaded',
    layoutMode,
    focusedZoneId ?? 'graph',
    anchorNodeId ?? '',
    activePathNodeIds && activePathNodeIds.length >= 2 ? activePathNodeIds.join('|') : '',
  ].join(':');
}

function graphIlluminationKey(graph: TenantGraph): string {
  return [
    graph.nodes.length,
    graph.edges.length,
    graph.nodes.map((node) => node.id).join('|'),
  ].join(':');
}
