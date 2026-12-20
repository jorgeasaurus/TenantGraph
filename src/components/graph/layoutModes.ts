import * as THREE from 'three';
import type { TenantEdge, TenantGraph, TenantNode, TenantNodeType } from '../../models/tenantGraph';
import { stableHash } from '../../utils/graphUtils';
import { type GraphZoneDefinition, zoneForNode } from '../../utils/graphZones';

export type GraphLayoutMode = 'auto' | 'hopRing' | 'causalFlow';
export type ResolvedGraphLayoutMode = 'hopRing' | 'causalFlow';

export type GraphZone = GraphZoneDefinition & {
  boundary: THREE.Vector3[];
  center: THREE.Vector3;
  labelPosition: THREE.Vector3;
  nodeIds: string[];
  nodeCount: number;
  radius: number;
};

export type HopRingGuide = {
  hop: number;
  label: string;
  radius: number;
};

export type CausalLaneGuide = {
  id: string;
  label: string;
  maxY: number;
  minY: number;
  x: number;
};

export type LayoutStabilityMetrics = {
  existingCount: number;
  maxExistingDisplacement: number;
  medianExistingDisplacement: number;
  movedExistingCount: number;
  preservedFromPrevious: boolean;
};

export type GraphLayoutOptions = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  expandedFromNodeId?: string;
  layoutMode?: GraphLayoutMode;
  previousAnchorNodeId?: string;
  previousMode?: ResolvedGraphLayoutMode;
  previousPositions?: ReadonlyMap<string, THREE.Vector3>;
  selectedNodeId?: string;
};

export type GraphLayout = {
  anchorNodeId?: string;
  laneGuides: CausalLaneGuide[];
  mode: ResolvedGraphLayoutMode;
  positions: Map<string, THREE.Vector3>;
  primaryFocusNodeIds: string[];
  ringGuides: HopRingGuide[];
  stability: LayoutStabilityMetrics;
  zones: GraphZone[];
};

export const MIN_NODE_SPACING = 58;
export const MAX_INCREMENTAL_EXISTING_DISPLACEMENT = 8;

const ZONE_BOUNDARY_PADDING = 34;
const HOP_RING_BASE_RADIUS = 132;
const HOP_RING_BAND_GAP = 112;
const HOP_SUBRING_STEP = 66;
const HOP_MAX_NODES_PER_SUBRING = 28;
const OUTER_ZONE_GAP = 148;
const CAUSAL_COLUMN_SPACING = 270;
const CAUSAL_ROW_SPACING = 84;
const PATH_STEP_SPACING = 210;

const emptyStability: LayoutStabilityMetrics = {
  existingCount: 0,
  maxExistingDisplacement: 0,
  medianExistingDisplacement: 0,
  movedExistingCount: 0,
  preservedFromPrevious: false,
};

export function resolveLayoutMode(
  graph: TenantGraph,
  options: Pick<GraphLayoutOptions, 'activePathNodeIds' | 'centralNodeId' | 'layoutMode' | 'selectedNodeId'>,
): ResolvedGraphLayoutMode {
  if (options.layoutMode === 'hopRing' || options.layoutMode === 'causalFlow') {
    return options.layoutMode;
  }

  if (options.activePathNodeIds && options.activePathNodeIds.length >= 2) {
    return 'causalFlow';
  }

  const activeSignIn = findActiveSignInNode(graph, options.selectedNodeId, options.centralNodeId);
  if (activeSignIn) {
    return 'causalFlow';
  }

  return 'hopRing';
}

export function computeGraphLayout(graph: TenantGraph, options: GraphLayoutOptions = {}): GraphLayout {
  const mode = resolveLayoutMode(graph, options);
  const anchorNode = resolveAnchorNode(graph, options.centralNodeId);
  const anchorNodeId = anchorNode?.id;

  if (graph.nodes.length === 0) {
    return {
      anchorNodeId,
      laneGuides: [],
      mode,
      positions: new Map(),
      primaryFocusNodeIds: [],
      ringGuides: [],
      stability: emptyStability,
      zones: [],
    };
  }

  if (mode === 'causalFlow') {
    return layoutCausalFlow(graph, anchorNodeId, options);
  }

  return layoutHopRing(graph, anchorNode, options);
}

function layoutHopRing(
  graph: TenantGraph,
  anchorNode: TenantNode | undefined,
  options: GraphLayoutOptions,
): GraphLayout {
  const anchorNodeId = anchorNode?.id;
  const adjacency = buildUndirectedAdjacency(graph);
  const degrees = buildDegreeMap(adjacency);

  const canPreservePrevious = Boolean(
    options.previousPositions &&
      options.previousPositions.size > 0 &&
      options.previousMode === 'hopRing' &&
      anchorNodeId &&
      anchorNodeId === options.previousAnchorNodeId &&
      options.previousPositions.has(anchorNodeId),
  );

  if (canPreservePrevious && options.previousPositions) {
    return layoutHopRingIncremental(graph, anchorNodeId, adjacency, degrees, options.previousPositions, options.expandedFromNodeId);
  }

  const positions = new Map<string, THREE.Vector3>();
  const ringGuides: HopRingGuide[] = [];
  const hopByNode = computeHopDistances(graph, anchorNodeId, adjacency);
  const hopGroups = new Map<number, TenantNode[]>();
  const disconnected: TenantNode[] = [];

  for (const node of graph.nodes) {
    const hop = hopByNode.get(node.id);
    if (hop === undefined) {
      disconnected.push(node);
    } else {
      const list = hopGroups.get(hop) ?? [];
      list.push(node);
      hopGroups.set(hop, list);
    }
  }

  if (anchorNodeId) {
    positions.set(anchorNodeId, new THREE.Vector3(0, 0, 0));
  }

  const sortedHops = [...hopGroups.keys()].filter((hop) => hop > 0).toSorted((a, b) => a - b);
  const nodeBandBounds = new Map<string, { maxR: number; minR: number }>();
  let previousBandEnd = 0;

  for (const hop of sortedHops) {
    const hopNodes = hopGroups.get(hop) ?? [];
    const ordered = sortNodesForRing(hopNodes, positions, adjacency, degrees);
    const subRingCount = Math.max(1, Math.ceil(ordered.length / HOP_MAX_NODES_PER_SUBRING));
    const perSubRing = Math.ceil(ordered.length / subRingCount);
    const circumferenceRadius = (perSubRing * (MIN_NODE_SPACING + 8)) / (Math.PI * 2);
    const baseRadius = Math.max(
      hop === 1 ? HOP_RING_BASE_RADIUS : previousBandEnd + HOP_RING_BAND_GAP,
      circumferenceRadius,
    );
    const bandEnd = baseRadius + (subRingCount - 1) * HOP_SUBRING_STEP;

    ringGuides.push({
      hop,
      label: hop === 1 ? '1-hop' : `${hop}-hop`,
      radius: baseRadius,
    });

    placeNodesOnConcentricSubRings(ordered, baseRadius, subRingCount, positions, nodeBandBounds, bandEnd);
    previousBandEnd = bandEnd;
  }

  if (disconnected.length > 0) {
    const outerStart = Math.max(previousBandEnd + OUTER_ZONE_GAP, 230);
    placeDisconnectedZones(disconnected, outerStart, degrees, positions, nodeBandBounds);
  }

  resolveHopRingMinimumSpacing(graph.nodes, positions, anchorNodeId, nodeBandBounds);

  const zones = buildSemanticZones(graph.nodes, positions, anchorNodeId);
  const stability = measureStability(options.previousPositions, positions, false);
  const primaryFocusNodeIds = graph.nodes.map((node) => node.id);

  return {
    anchorNodeId,
    laneGuides: [],
    mode: 'hopRing',
    positions,
    primaryFocusNodeIds,
    ringGuides,
    stability,
    zones,
  };
}

function layoutHopRingIncremental(
  graph: TenantGraph,
  anchorNodeId: string | undefined,
  adjacency: Map<string, string[]>,
  degrees: Map<string, number>,
  previousPositions: ReadonlyMap<string, THREE.Vector3>,
  expandedFromNodeId?: string,
): GraphLayout {
  const positions = new Map<string, THREE.Vector3>();
  const existingIds = new Set<string>();
  const newNodes: TenantNode[] = [];

  for (const node of graph.nodes) {
    const previous = previousPositions.get(node.id);
    if (previous) {
      positions.set(node.id, new THREE.Vector3(previous.x, previous.y, 0));
      existingIds.add(node.id);
    } else {
      newNodes.push(node);
    }
  }

  if (newNodes.length > 0) {
    const childrenByParent = new Map<string, TenantNode[]>();
    const orphanNewNodes: TenantNode[] = [];

    for (const node of canonicalSortNodes(newNodes, degrees)) {
      const neighbors = adjacency.get(node.id) ?? [];
      let parentId: string | undefined;

      if (expandedFromNodeId && existingIds.has(expandedFromNodeId) && neighbors.includes(expandedFromNodeId)) {
        parentId = expandedFromNodeId;
      } else {
        parentId = neighbors.find((neighborId) => existingIds.has(neighborId));
      }

      if (parentId) {
        const list = childrenByParent.get(parentId) ?? [];
        list.push(node);
        childrenByParent.set(parentId, list);
      } else {
        orphanNewNodes.push(node);
      }
    }

    for (const [parentId, children] of childrenByParent.entries()) {
      const parentPos = positions.get(parentId);
      if (!parentPos) {
        orphanNewNodes.push(...children);
        continue;
      }

      const parentRadius = Math.hypot(parentPos.x, parentPos.y);
      const baseAngle =
        parentRadius > 1
          ? Math.atan2(parentPos.y, parentPos.x)
          : canonicalZoneAngle(zoneForNode(children[0]).order);
      const fanPerRow = 8;

      children.forEach((child, index) => {
        const row = Math.floor(index / fanPerRow);
        const col = index % fanPerRow;
        const rowCount = Math.min(fanPerRow, children.length - row * fanPerRow);
        const radius = Math.max(HOP_RING_BASE_RADIUS, parentRadius + 96 + row * HOP_SUBRING_STEP);
        const angularStep = Math.max((MIN_NODE_SPACING + 8) / radius, 0.2);
        const offsetIndex = col - (rowCount - 1) / 2;
        const angle = baseAngle + offsetIndex * angularStep;
        positions.set(child.id, new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0));
      });
    }

    if (orphanNewNodes.length > 0) {
      let maxExistingR = HOP_RING_BASE_RADIUS;
      for (const pos of positions.values()) {
        maxExistingR = Math.max(maxExistingR, Math.hypot(pos.x, pos.y));
      }
      placeDisconnectedZones(orphanNewNodes, maxExistingR + 110, degrees, positions);
    }

    resolveIncrementalSpacing(graph.nodes, positions, previousPositions, existingIds, anchorNodeId);
  }

  const hopByNode = computeHopDistances(graph, anchorNodeId, adjacency);
  const ringGuides = deriveRingGuidesFromPositions(hopByNode, positions);
  const zones = buildSemanticZones(graph.nodes, positions, anchorNodeId);
  const stability = measureStability(previousPositions, positions, true);

  return {
    anchorNodeId,
    laneGuides: [],
    mode: 'hopRing',
    positions,
    primaryFocusNodeIds: graph.nodes.map((node) => node.id),
    ringGuides,
    stability,
    zones,
  };
}

function layoutCausalFlow(
  graph: TenantGraph,
  anchorNodeId: string | undefined,
  options: GraphLayoutOptions,
): GraphLayout {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = buildUndirectedAdjacency(graph);
  const degrees = buildDegreeMap(adjacency);

  if (options.activePathNodeIds && options.activePathNodeIds.length >= 2) {
    const validPathIds = options.activePathNodeIds.filter((id) => nodeById.has(id));
    if (validPathIds.length >= 2) {
      return layoutPathCausalFlow(graph, anchorNodeId, validPathIds, adjacency, degrees, options.previousPositions);
    }
  }

  const activeSignIn = findActiveSignInNode(graph, options.selectedNodeId, options.centralNodeId);
  if (activeSignIn) {
    return layoutSignInCausalFlow(graph, activeSignIn, adjacency, degrees, options.previousPositions);
  }

  return layoutDomainCausalFlow(graph, anchorNodeId, adjacency, degrees, options.previousPositions);
}

function layoutPathCausalFlow(
  graph: TenantGraph,
  anchorNodeId: string | undefined,
  pathNodeIds: readonly string[],
  adjacency: Map<string, string[]>,
  degrees: Map<string, number>,
  previousPositions?: ReadonlyMap<string, THREE.Vector3>,
): GraphLayout {
  const positions = new Map<string, THREE.Vector3>();
  const laneGuides: CausalLaneGuide[] = [];
  const spineSet = new Set(pathNodeIds);
  const halfSpan = ((pathNodeIds.length - 1) * PATH_STEP_SPACING) / 2;
  const spineXById = new Map<string, number>();

  pathNodeIds.forEach((nodeId, index) => {
    const x = index * PATH_STEP_SPACING - halfSpan;
    positions.set(nodeId, new THREE.Vector3(x, 0, 0));
    spineXById.set(nodeId, x);
  });

  const contextBySpineId = new Map<string, TenantNode[]>();
  const placedIds = new Set(pathNodeIds);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));

  for (const spineId of pathNodeIds) {
    const neighbors = (adjacency.get(spineId) ?? [])
      .filter((neighborId) => !placedIds.has(neighborId))
      .map((neighborId) => nodeById.get(neighborId))
      .filter((node): node is TenantNode => Boolean(node));
    const ordered = canonicalSortNodes(neighbors, degrees);
    const attached = ordered.slice(0, 6);
    for (const neighbor of attached) {
      placedIds.add(neighbor.id);
    }
    if (attached.length > 0) {
      contextBySpineId.set(spineId, attached);
    }
  }

  let maxCausalY = 72;
  let minCausalY = -72;

  pathNodeIds.forEach((spineId, index) => {
    const x = spineXById.get(spineId) ?? 0;
    const contextNodes = contextBySpineId.get(spineId) ?? [];
    let colMinY = -60;
    let colMaxY = 60;

    contextNodes.forEach((node, idx) => {
      const sign = idx % 2 === 0 ? 1 : -1;
      const tier = Math.floor(idx / 2) + 1;
      const y = sign * (102 + (tier - 1) * 72);
      positions.set(node.id, new THREE.Vector3(x, y, 0));
      colMinY = Math.min(colMinY, y - 40);
      colMaxY = Math.max(colMaxY, y + 40);
    });

    maxCausalY = Math.max(maxCausalY, colMaxY);
    minCausalY = Math.min(minCausalY, colMinY);
    laneGuides.push({
      id: `path-step-${index}`,
      label: index === 0 ? 'Start' : index === pathNodeIds.length - 1 ? 'Target' : `Step ${index + 1}`,
      maxY: colMaxY,
      minY: colMinY,
      x,
    });
  });

  const backgroundNodes = canonicalSortNodes(
    graph.nodes.filter((node) => !placedIds.has(node.id)),
    degrees,
  );
  placeSubordinateBand(backgroundNodes, minCausalY - 140, Math.max(600, pathNodeIds.length * PATH_STEP_SPACING), positions);

  const zones = buildSemanticZones(graph.nodes, positions, anchorNodeId);
  const primaryFocusNodeIds = [...spineSet];

  return {
    anchorNodeId: pathNodeIds[0],
    laneGuides,
    mode: 'causalFlow',
    positions,
    primaryFocusNodeIds,
    ringGuides: [],
    stability: measureStability(previousPositions, positions, false),
    zones,
  };
}

function layoutSignInCausalFlow(
  graph: TenantGraph,
  signInNode: TenantNode,
  adjacency: Map<string, string[]>,
  degrees: Map<string, number>,
  previousPositions?: ReadonlyMap<string, THREE.Vector3>,
): GraphLayout {
  const positions = new Map<string, THREE.Vector3>();
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const directNeighborIds = new Set(adjacency.get(signInNode.id) ?? []);

  const actorColumn: TenantNode[] = [];
  const eventColumn: TenantNode[] = [signInNode];
  const deviceAppColumn: TenantNode[] = [];
  const policyColumn: TenantNode[] = [];
  const causalIds = new Set<string>([signInNode.id]);

  const directNeighbors = [...directNeighborIds]
    .map((id) => nodeById.get(id))
    .filter((node): node is TenantNode => Boolean(node));

  const signInUserIds = new Set<string>();
  for (const neighbor of canonicalSortNodes(directNeighbors, degrees)) {
    if (neighbor.type === 'user' || neighbor.type === 'networkLocation') {
      actorColumn.push(neighbor);
      causalIds.add(neighbor.id);
      if (neighbor.type === 'user') {
        signInUserIds.add(neighbor.id);
      }
    } else if (neighbor.type === 'device' || neighbor.type === 'cloudApp' || neighbor.type === 'app') {
      deviceAppColumn.push(neighbor);
      causalIds.add(neighbor.id);
    } else if (neighbor.type === 'conditionalAccessPolicy') {
      policyColumn.push(neighbor);
      causalIds.add(neighbor.id);
    }
  }

  // Pull user's directly attached devices into the Device & App column so noncompliant devices appear in the flow.
  for (const userId of signInUserIds) {
    const userDevices = (adjacency.get(userId) ?? [])
      .filter((id) => !causalIds.has(id))
      .map((id) => nodeById.get(id))
      .filter((node): node is TenantNode => Boolean(node && node.type === 'device'));
    for (const deviceNode of canonicalSortNodes(userDevices, degrees).slice(0, 4)) {
      deviceAppColumn.push(deviceNode);
      causalIds.add(deviceNode.id);
    }
  }

  const policyEdgeByTarget = new Map<string, TenantEdge>();
  for (const edge of graph.edges) {
    if (edge.source === signInNode.id && causalIds.has(edge.target)) {
      policyEdgeByTarget.set(edge.target, edge);
    } else if (edge.target === signInNode.id && causalIds.has(edge.source)) {
      policyEdgeByTarget.set(edge.source, edge);
    }
  }

  policyColumn.sort((first, second) => {
    const firstRank = caPolicyEdgeRank(policyEdgeByTarget.get(first.id));
    const secondRank = caPolicyEdgeRank(policyEdgeByTarget.get(second.id));
    return firstRank - secondRank || first.id.localeCompare(second.id);
  });

  const columns: Array<{ id: string; label: string; nodes: TenantNode[]; x: number }> = [
    { id: 'actor', label: 'Actor & Origin', nodes: actorColumn, x: -405 },
    { id: 'event', label: 'Sign-In Event', nodes: eventColumn, x: -135 },
    { id: 'target', label: 'Device & App', nodes: deviceAppColumn, x: 135 },
    { id: 'policies', label: 'CA Policies', nodes: policyColumn, x: 405 },
  ];

  const laneGuides: CausalLaneGuide[] = [];
  let minCausalY = -90;

  for (const column of columns) {
    const totalHeight = Math.max(0, (column.nodes.length - 1) * CAUSAL_ROW_SPACING);
    const startY = totalHeight / 2;
    let colMinY = -70;
    let colMaxY = 70;

    column.nodes.forEach((node, index) => {
      const y = startY - index * CAUSAL_ROW_SPACING;
      positions.set(node.id, new THREE.Vector3(column.x, y, 0));
      colMinY = Math.min(colMinY, y - 48);
      colMaxY = Math.max(colMaxY, y + 48);
    });

    minCausalY = Math.min(minCausalY, colMinY);
    laneGuides.push({
      id: column.id,
      label: column.label,
      maxY: colMaxY,
      minY: colMinY,
      x: column.x,
    });
  }

  const backgroundNodes = canonicalSortNodes(
    graph.nodes.filter((node) => !causalIds.has(node.id)),
    degrees,
  );
  placeSubordinateBand(backgroundNodes, minCausalY - 150, 980, positions);

  const zones = buildSemanticZones(graph.nodes, positions, signInNode.id);

  return {
    anchorNodeId: signInNode.id,
    laneGuides,
    mode: 'causalFlow',
    positions,
    primaryFocusNodeIds: [...causalIds],
    ringGuides: [],
    stability: measureStability(previousPositions, positions, false),
    zones,
  };
}

function layoutDomainCausalFlow(
  graph: TenantGraph,
  anchorNodeId: string | undefined,
  adjacency: Map<string, string[]>,
  degrees: Map<string, number>,
  previousPositions?: ReadonlyMap<string, THREE.Vector3>,
): GraphLayout {
  const columnDefs: Array<{ id: string; label: string; types: readonly TenantNodeType[] }> = [
    { id: 'people', label: 'People & Origin', types: ['user', 'networkLocation', 'signInEvent'] },
    { id: 'groups', label: 'Groups & Roles', types: ['group', 'directoryRole'] },
    { id: 'devices', label: 'Devices', types: ['device'] },
    { id: 'apps', label: 'Apps & Assignments', types: ['appAssignment', 'app', 'cloudApp'] },
    {
      id: 'policies',
      label: 'Policies & Guardrails',
      types: [
        'compliancePolicy',
        'deviceConfigurationProfile',
        'settingsCatalogPolicy',
        'enrollmentProfile',
        'conditionalAccessPolicy',
        'assignmentFilter',
        'scopeTag',
      ],
    },
  ];

  const typeToCol = new Map<TenantNodeType, number>();
  columnDefs.forEach((def, index) => {
    for (const type of def.types) {
      typeToCol.set(type, index);
    }
  });

  const buckets: TenantNode[][] = columnDefs.map(() => []);
  for (const node of graph.nodes) {
    const colIndex = typeToCol.get(node.type) ?? columnDefs.length - 1;
    buckets[colIndex].push(node);
  }

  const nonEmptyColumns = columnDefs
    .map((def, index) => ({ def, nodes: buckets[index] }))
    .filter((entry) => entry.nodes.length > 0);

  const positions = new Map<string, THREE.Vector3>();
  const laneGuides: CausalLaneGuide[] = [];
  const maxRowsPerSubColumn = 12;
  const subColStep = 74;
  let cursorX = 0;

  const columnLayouts = nonEmptyColumns.map(({ def, nodes }) => {
    const subColCount = Math.max(1, Math.ceil(nodes.length / maxRowsPerSubColumn));
    const width = (subColCount - 1) * subColStep;
    const centerX = cursorX + width / 2;
    cursorX += width + CAUSAL_COLUMN_SPACING;
    return { centerX, def, nodes, subColCount, width };
  });

  const totalWidth = cursorX > 0 ? cursorX - CAUSAL_COLUMN_SPACING : 0;
  const shiftX = -totalWidth / 2;

  for (const column of columnLayouts) {
    const ordered = sortNodesByNeighborY(column.nodes, positions, adjacency, degrees);
    const rows = Math.ceil(ordered.length / column.subColCount);
    const totalHeight = Math.max(0, (rows - 1) * (MIN_NODE_SPACING + 10));
    const startY = totalHeight / 2;
    const baseX = column.centerX + shiftX - column.width / 2;
    let minY = -70;
    let maxY = 70;

    ordered.forEach((node, index) => {
      const subCol = Math.floor(index / rows);
      const row = index % rows;
      const x = baseX + subCol * subColStep;
      const y = startY - row * (MIN_NODE_SPACING + 10);
      positions.set(node.id, new THREE.Vector3(x, y, 0));
      minY = Math.min(minY, y - 44);
      maxY = Math.max(maxY, y + 44);
    });

    laneGuides.push({
      id: column.def.id,
      label: column.def.label,
      maxY,
      minY,
      x: column.centerX + shiftX,
    });
  }

  const zones = buildSemanticZones(graph.nodes, positions, anchorNodeId);

  return {
    anchorNodeId,
    laneGuides,
    mode: 'causalFlow',
    positions,
    primaryFocusNodeIds: graph.nodes.map((node) => node.id),
    ringGuides: [],
    stability: measureStability(previousPositions, positions, false),
    zones,
  };
}

function placeNodesOnConcentricSubRings(
  ordered: TenantNode[],
  baseRadius: number,
  subRingCount: number,
  positions: Map<string, THREE.Vector3>,
  nodeBandBounds: Map<string, { maxR: number; minR: number }>,
  bandEnd: number,
): void {
  if (ordered.length === 0) {
    return;
  }

  const startAngle = -Math.PI / 2;
  const bandMin = Math.max(baseRadius - 8, 60);
  const bandMax = bandEnd + 8;

  if (subRingCount === 1) {
    const step = (Math.PI * 2) / ordered.length;
    ordered.forEach((node, index) => {
      const angle = startAngle + index * step;
      positions.set(node.id, new THREE.Vector3(Math.cos(angle) * baseRadius, Math.sin(angle) * baseRadius, 0));
      nodeBandBounds.set(node.id, { maxR: bandMax, minR: bandMin });
    });
    return;
  }

  const buckets: TenantNode[][] = Array.from({ length: subRingCount }, () => []);
  ordered.forEach((node, index) => {
    buckets[index % subRingCount].push(node);
  });

  buckets.forEach((ringNodes, subIndex) => {
    if (ringNodes.length === 0) {
      return;
    }
    const radius = baseRadius + subIndex * HOP_SUBRING_STEP;
    const step = (Math.PI * 2) / ringNodes.length;
    const phase = subIndex * (step * 0.5);
    ringNodes.forEach((node, index) => {
      const angle = startAngle + phase + index * step;
      positions.set(node.id, new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0));
      nodeBandBounds.set(node.id, { maxR: bandMax, minR: bandMin });
    });
  });
}

function placeDisconnectedZones(
  nodes: TenantNode[],
  startRadius: number,
  degrees: Map<string, number>,
  positions: Map<string, THREE.Vector3>,
  nodeBandBounds?: Map<string, { maxR: number; minR: number }>,
): void {
  const byZone = new Map<string, { definition: GraphZoneDefinition; nodes: TenantNode[] }>();
  for (const node of nodes) {
    const definition = zoneForNode(node);
    const entry = byZone.get(definition.id) ?? { definition, nodes: [] };
    entry.nodes.push(node);
    byZone.set(definition.id, entry);
  }

  const orderedZones = [...byZone.values()].toSorted(
    (first, second) => first.definition.order - second.definition.order || first.definition.id.localeCompare(second.definition.id),
  );

  const weights = orderedZones.map((zone) => Math.max(1.2, Math.sqrt(zone.nodes.length)));
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const sectorGap = orderedZones.length > 1 ? 0.14 : 0;
  const usableAngle = Math.max(Math.PI, Math.PI * 2 - sectorGap * orderedZones.length);
  let currentAngle = -Math.PI / 2;

  orderedZones.forEach((zone, zoneIndex) => {
    const sectorSpan = (weights[zoneIndex] / totalWeight) * usableAngle;
    const sectorStart = currentAngle;
    currentAngle += sectorSpan + sectorGap;

    const typeBuckets = new Map<TenantNodeType, TenantNode[]>();
    for (const node of canonicalSortNodes(zone.nodes, degrees)) {
      const bucket = typeBuckets.get(node.type) ?? [];
      bucket.push(node);
      typeBuckets.set(node.type, bucket);
    }

    const sortedTypes = [...typeBuckets.keys()].toSorted();
    const typeGap = sortedTypes.length > 1 ? 0.06 : 0;
    const usableTypeAngle = Math.max(0.25, sectorSpan - typeGap * Math.max(0, sortedTypes.length - 1));
    const typeWeights = sortedTypes.map((type) => Math.max(1, Math.sqrt((typeBuckets.get(type) ?? []).length)));
    const totalTypeWeight = typeWeights.reduce((sum, w) => sum + w, 0);
    let typeAngleCursor = sectorStart;

    sortedTypes.forEach((type, typeIndex) => {
      const bucketNodes = typeBuckets.get(type) ?? [];
      const typeSpan = (typeWeights[typeIndex] / totalTypeWeight) * usableTypeAngle;
      const typeStart = typeAngleCursor;
      typeAngleCursor += typeSpan + typeGap;

      let placed = 0;
      let row = 0;
      while (placed < bucketNodes.length) {
        const radius = startRadius + row * (MIN_NODE_SPACING + 12);
        const arcLength = radius * typeSpan;
        const capacity = Math.max(1, Math.floor(arcLength / (MIN_NODE_SPACING + 6)));
        const rowNodes = bucketNodes.slice(placed, placed + capacity);
        const rowStep = rowNodes.length > 1 ? typeSpan / (rowNodes.length - 1) : 0;
        const rowStartAngle = rowNodes.length > 1 ? typeStart : typeStart + typeSpan / 2;

        rowNodes.forEach((node, idx) => {
          const angle = rowStartAngle + idx * rowStep;
          positions.set(node.id, new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0));
          nodeBandBounds?.set(node.id, { maxR: Number.POSITIVE_INFINITY, minR: startRadius - 10 });
        });

        placed += rowNodes.length;
        row += 1;
      }
    });
  });
}

function placeSubordinateBand(
  nodes: TenantNode[],
  topY: number,
  targetWidth: number,
  positions: Map<string, THREE.Vector3>,
): void {
  if (nodes.length === 0) {
    return;
  }

  const spacing = MIN_NODE_SPACING + 10;
  const columns = Math.max(6, Math.min(20, Math.floor(targetWidth / spacing)));
  const rowWidth = (Math.min(columns, nodes.length) - 1) * spacing;

  nodes.forEach((node, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = -rowWidth / 2 + col * spacing;
    const y = topY - row * spacing;
    positions.set(node.id, new THREE.Vector3(x, y, 0));
  });
}

function resolveHopRingMinimumSpacing(
  nodes: readonly TenantNode[],
  positions: Map<string, THREE.Vector3>,
  anchorNodeId: string | undefined,
  nodeBandBounds: ReadonlyMap<string, { maxR: number; minR: number }>,
): void {
  const orderedIds = nodes.map((node) => node.id).toSorted();
  const minDist = MIN_NODE_SPACING;
  const minDistSq = minDist * minDist;

  for (let iteration = 0; iteration < 28; iteration += 1) {
    let moved = false;

    for (let i = 0; i < orderedIds.length; i += 1) {
      const idA = orderedIds[i];
      const posA = positions.get(idA);
      if (!posA) continue;

      for (let j = i + 1; j < orderedIds.length; j += 1) {
        const idB = orderedIds[j];
        const posB = positions.get(idB);
        if (!posB) continue;

        let dx = posB.x - posA.x;
        let dy = posB.y - posA.y;
        let distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq) {
          continue;
        }

        moved = true;
        if (distSq < 0.0001) {
          const angle = ((stableHash(`${idA}:${idB}`) % 360) * Math.PI) / 180;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          distSq = 1;
        }

        const dist = Math.sqrt(distSq);
        const overlap = (minDist - dist) + 0.6;
        const nx = dx / dist;
        const ny = dy / dist;
        const aFixed = idA === anchorNodeId;
        const bFixed = idB === anchorNodeId;

        if (!aFixed && !bFixed) {
          posA.x -= nx * overlap * 0.5;
          posA.y -= ny * overlap * 0.5;
          posB.x += nx * overlap * 0.5;
          posB.y += ny * overlap * 0.5;
        } else if (aFixed && !bFixed) {
          posB.x += nx * overlap;
          posB.y += ny * overlap;
        } else if (!aFixed && bFixed) {
          posA.x -= nx * overlap;
          posA.y -= ny * overlap;
        }

        clampToRadialBand(posA, nodeBandBounds.get(idA));
        clampToRadialBand(posB, nodeBandBounds.get(idB));
      }
    }

    if (!moved) {
      break;
    }
  }
}

function resolveIncrementalSpacing(
  nodes: readonly TenantNode[],
  positions: Map<string, THREE.Vector3>,
  previousPositions: ReadonlyMap<string, THREE.Vector3>,
  existingIds: ReadonlySet<string>,
  anchorNodeId: string | undefined,
): void {
  const orderedIds = nodes.map((node) => node.id).toSorted();
  const minDist = MIN_NODE_SPACING;
  const minDistSq = minDist * minDist;

  for (let iteration = 0; iteration < 32; iteration += 1) {
    let moved = false;

    for (let i = 0; i < orderedIds.length; i += 1) {
      const idA = orderedIds[i];
      const posA = positions.get(idA);
      if (!posA) continue;
      const aExisting = existingIds.has(idA);

      for (let j = i + 1; j < orderedIds.length; j += 1) {
        const idB = orderedIds[j];
        const bExisting = existingIds.has(idB);
        if (aExisting && bExisting) {
          continue;
        }

        const posB = positions.get(idB);
        if (!posB) continue;

        let dx = posB.x - posA.x;
        let dy = posB.y - posA.y;
        let distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq) {
          continue;
        }

        moved = true;
        if (distSq < 0.0001) {
          const angle = ((stableHash(`${idA}:${idB}`) % 360) * Math.PI) / 180;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          distSq = 1;
        }

        const dist = Math.sqrt(distSq);
        const overlap = minDist - dist + 0.75;
        const nx = dx / dist;
        const ny = dy / dist;

        if (!aExisting && !bExisting) {
          posA.x -= nx * overlap * 0.5;
          posA.y -= ny * overlap * 0.5;
          posB.x += nx * overlap * 0.5;
          posB.y += ny * overlap * 0.5;
        } else if (aExisting && !bExisting) {
          const existingPush = idA === anchorNodeId ? 0 : Math.min(overlap * 0.05, 1.5);
          posA.x -= nx * existingPush;
          posA.y -= ny * existingPush;
          clampExistingDisplacement(posA, previousPositions.get(idA));
          posB.x += nx * (overlap - existingPush);
          posB.y += ny * (overlap - existingPush);
        } else if (!aExisting && bExisting) {
          const existingPush = idB === anchorNodeId ? 0 : Math.min(overlap * 0.05, 1.5);
          posB.x += nx * existingPush;
          posB.y += ny * existingPush;
          clampExistingDisplacement(posB, previousPositions.get(idB));
          posA.x -= nx * (overlap - existingPush);
          posA.y -= ny * (overlap - existingPush);
        }
      }
    }

    if (!moved) {
      break;
    }
  }
}

function clampToRadialBand(position: THREE.Vector3, band?: { maxR: number; minR: number }): void {
  if (!band) {
    return;
  }
  const radius = Math.hypot(position.x, position.y);
  if (radius < 0.001) {
    return;
  }
  if (radius < band.minR) {
    const scale = band.minR / radius;
    position.x *= scale;
    position.y *= scale;
  } else if (Number.isFinite(band.maxR) && radius > band.maxR) {
    const scale = band.maxR / radius;
    position.x *= scale;
    position.y *= scale;
  }
}

function clampExistingDisplacement(position: THREE.Vector3, anchor?: THREE.Vector3): void {
  if (!anchor) {
    return;
  }
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const dist = Math.hypot(dx, dy);
  if (dist > MAX_INCREMENTAL_EXISTING_DISPLACEMENT && dist > 0.001) {
    const scale = MAX_INCREMENTAL_EXISTING_DISPLACEMENT / dist;
    position.x = anchor.x + dx * scale;
    position.y = anchor.y + dy * scale;
  }
}

function buildSemanticZones(
  nodes: readonly TenantNode[],
  positions: ReadonlyMap<string, THREE.Vector3>,
  anchorNodeId?: string,
): GraphZone[] {
  const byZone = new Map<string, { definition: GraphZoneDefinition; nodes: TenantNode[] }>();

  for (const node of nodes) {
    if (node.id === anchorNodeId && nodes.length > 1) {
      continue;
    }
    const definition = zoneForNode(node);
    const entry = byZone.get(definition.id) ?? { definition, nodes: [] };
    entry.nodes.push(node);
    byZone.set(definition.id, entry);
  }

  const orderedZones = [...byZone.values()].toSorted(
    (first, second) => first.definition.order - second.definition.order || first.definition.id.localeCompare(second.definition.id),
  );

  return orderedZones.map((zone) => {
    const zonePositions: THREE.Vector3[] = [];
    for (const node of zone.nodes) {
      const pos = positions.get(node.id);
      if (pos) {
        zonePositions.push(pos);
      }
    }

    const center = averageVector(zonePositions);
    let maxRadius = 42;
    let maxY = center.y;
    for (const pos of zonePositions) {
      maxRadius = Math.max(maxRadius, center.distanceTo(pos) + 30);
      maxY = Math.max(maxY, pos.y);
    }

    return {
      ...zone.definition,
      boundary: makeZoneBoundaryXY(center, zonePositions, maxRadius),
      center,
      labelPosition: new THREE.Vector3(center.x, maxY + ZONE_BOUNDARY_PADDING + 14, 1),
      nodeCount: zone.nodes.length,
      nodeIds: zone.nodes.map((node) => node.id),
      radius: maxRadius,
    };
  });
}

function makeZoneBoundaryXY(
  center: THREE.Vector3,
  positions: readonly THREE.Vector3[],
  fallbackRadius: number,
): THREE.Vector3[] {
  const uniquePoints: THREE.Vector2[] = [];
  for (const position of positions) {
    const point = new THREE.Vector2(position.x, position.y);
    if (!uniquePoints.some((candidate) => candidate.distanceToSquared(point) < 0.01)) {
      uniquePoints.push(point);
    }
  }

  if (uniquePoints.length < 3) {
    return makeFallbackBoundaryXY(center, Math.min(180, Math.max(48, fallbackRadius)));
  }

  const hull = convexHull(uniquePoints);
  const padded = hull.map((point) => {
    const direction = new THREE.Vector2(point.x - center.x, point.y - center.y);
    if (direction.lengthSq() === 0) {
      direction.set(1, 0);
    }
    direction.normalize().multiplyScalar(ZONE_BOUNDARY_PADDING);
    return new THREE.Vector3(point.x + direction.x, point.y + direction.y, -4);
  });

  return padded.length >= 3 ? padded : makeFallbackBoundaryXY(center, fallbackRadius);
}

function makeFallbackBoundaryXY(center: THREE.Vector3, radius: number): THREE.Vector3[] {
  return Array.from({ length: 18 }, (_, index) => {
    const angle = (index / 18) * Math.PI * 2;
    return new THREE.Vector3(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius, -4);
  });
}

function deriveRingGuidesFromPositions(
  hopByNode: ReadonlyMap<string, number>,
  positions: ReadonlyMap<string, THREE.Vector3>,
): HopRingGuide[] {
  const radiiByHop = new Map<number, number[]>();
  for (const [nodeId, hop] of hopByNode.entries()) {
    if (hop <= 0) continue;
    const pos = positions.get(nodeId);
    if (!pos) continue;
    const list = radiiByHop.get(hop) ?? [];
    list.push(Math.hypot(pos.x, pos.y));
    radiiByHop.set(hop, list);
  }

  return [...radiiByHop.keys()]
    .toSorted((a, b) => a - b)
    .map((hop) => {
      const radii = (radiiByHop.get(hop) ?? []).toSorted((a, b) => a - b);
      const median = radii[Math.floor(radii.length / 2)] ?? HOP_RING_BASE_RADIUS * hop;
      return {
        hop,
        label: hop === 1 ? '1-hop' : `${hop}-hop`,
        radius: Math.round(median),
      };
    });
}

function measureStability(
  previousPositions: ReadonlyMap<string, THREE.Vector3> | undefined,
  nextPositions: ReadonlyMap<string, THREE.Vector3>,
  preservedFromPrevious: boolean,
): LayoutStabilityMetrics {
  if (!previousPositions || previousPositions.size === 0) {
    return emptyStability;
  }

  const displacements: number[] = [];
  let movedExistingCount = 0;
  let maxExistingDisplacement = 0;

  for (const [id, prev] of previousPositions.entries()) {
    const next = nextPositions.get(id);
    if (!next) continue;
    const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
    displacements.push(dist);
    if (dist > 0.5) {
      movedExistingCount += 1;
    }
    if (dist > maxExistingDisplacement) {
      maxExistingDisplacement = dist;
    }
  }

  if (displacements.length === 0) {
    return emptyStability;
  }

  displacements.sort((a, b) => a - b);
  const medianExistingDisplacement = displacements[Math.floor(displacements.length / 2)];

  return {
    existingCount: displacements.length,
    maxExistingDisplacement: Math.round(maxExistingDisplacement * 100) / 100,
    medianExistingDisplacement: Math.round(medianExistingDisplacement * 100) / 100,
    movedExistingCount,
    preservedFromPrevious,
  };
}

function buildUndirectedAdjacency(graph: TenantGraph): Map<string, string[]> {
  const sets = new Map<string, Set<string>>();
  for (const node of graph.nodes) {
    sets.set(node.id, new Set());
  }
  for (const edge of graph.edges) {
    if (!sets.has(edge.source) || !sets.has(edge.target) || edge.source === edge.target) {
      continue;
    }
    sets.get(edge.source)?.add(edge.target);
    sets.get(edge.target)?.add(edge.source);
  }

  const sorted = new Map<string, string[]>();
  for (const [id, neighbors] of sets.entries()) {
    sorted.set(id, [...neighbors].toSorted());
  }
  return sorted;
}

function buildDegreeMap(adjacency: ReadonlyMap<string, string[]>): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const [id, neighbors] of adjacency.entries()) {
    degrees.set(id, neighbors.length);
  }
  return degrees;
}

function computeHopDistances(
  graph: TenantGraph,
  anchorNodeId: string | undefined,
  adjacency: ReadonlyMap<string, string[]>,
): Map<string, number> {
  const distances = new Map<string, number>();
  if (!anchorNodeId || !graph.nodes.some((node) => node.id === anchorNodeId)) {
    return distances;
  }

  distances.set(anchorNodeId, 0);
  const queue: string[] = [anchorNodeId];

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    const nextHop = (distances.get(current) ?? 0) + 1;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!distances.has(neighbor)) {
        distances.set(neighbor, nextHop);
        queue.push(neighbor);
      }
    }
  }

  return distances;
}

function resolveAnchorNode(graph: TenantGraph, centralNodeId?: string): TenantNode | undefined {
  if (centralNodeId) {
    const match = graph.nodes.find((node) => node.id === centralNodeId);
    if (match) {
      return match;
    }
  }
  const canonical = [...graph.nodes].toSorted((a, b) => a.id.localeCompare(b.id));
  return canonical[0];
}

function findActiveSignInNode(
  graph: TenantGraph,
  selectedNodeId?: string,
  centralNodeId?: string,
): TenantNode | undefined {
  if (selectedNodeId) {
    const selected = graph.nodes.find((node) => node.id === selectedNodeId);
    if (selected?.type === 'signInEvent') {
      return selected;
    }
  }
  if (centralNodeId) {
    const central = graph.nodes.find((node) => node.id === centralNodeId);
    if (central?.type === 'signInEvent') {
      return central;
    }
  }
  return undefined;
}

function sortNodesForRing(
  nodes: readonly TenantNode[],
  placedPositions: ReadonlyMap<string, THREE.Vector3>,
  adjacency: ReadonlyMap<string, string[]>,
  degrees: ReadonlyMap<string, number>,
): TenantNode[] {
  return [...nodes].toSorted((first, second) => {
    const firstZone = zoneForNode(first).order;
    const secondZone = zoneForNode(second).order;
    if (firstZone !== secondZone) {
      return firstZone - secondZone;
    }

    const firstAngle = neighborBarycenterAngle(first.id, placedPositions, adjacency);
    const secondAngle = neighborBarycenterAngle(second.id, placedPositions, adjacency);
    if (firstAngle !== undefined && secondAngle !== undefined && Math.abs(firstAngle - secondAngle) > 0.001) {
      return firstAngle - secondAngle;
    }

    if (first.type !== second.type) {
      return first.type.localeCompare(second.type);
    }

    const degreeDiff = (degrees.get(second.id) ?? 0) - (degrees.get(first.id) ?? 0);
    return degreeDiff !== 0 ? degreeDiff : first.id.localeCompare(second.id);
  });
}

function sortNodesByNeighborY(
  nodes: readonly TenantNode[],
  placedPositions: ReadonlyMap<string, THREE.Vector3>,
  adjacency: ReadonlyMap<string, string[]>,
  degrees: ReadonlyMap<string, number>,
): TenantNode[] {
  return [...nodes].toSorted((first, second) => {
    const firstY = neighborBarycenterY(first.id, placedPositions, adjacency);
    const secondY = neighborBarycenterY(second.id, placedPositions, adjacency);
    if (firstY !== undefined && secondY !== undefined && Math.abs(firstY - secondY) > 0.5) {
      return secondY - firstY;
    }
    if (first.type !== second.type) {
      return first.type.localeCompare(second.type);
    }
    const degreeDiff = (degrees.get(second.id) ?? 0) - (degrees.get(first.id) ?? 0);
    return degreeDiff !== 0 ? degreeDiff : first.id.localeCompare(second.id);
  });
}

function neighborBarycenterAngle(
  nodeId: string,
  placedPositions: ReadonlyMap<string, THREE.Vector3>,
  adjacency: ReadonlyMap<string, string[]>,
): number | undefined {
  let sumCos = 0;
  let sumSin = 0;
  let count = 0;

  for (const neighborId of adjacency.get(nodeId) ?? []) {
    const pos = placedPositions.get(neighborId);
    if (!pos || (Math.abs(pos.x) < 0.01 && Math.abs(pos.y) < 0.01)) {
      continue;
    }
    const angle = Math.atan2(pos.y, pos.x);
    sumCos += Math.cos(angle);
    sumSin += Math.sin(angle);
    count += 1;
  }

  return count > 0 ? Math.atan2(sumSin, sumCos) : undefined;
}

function neighborBarycenterY(
  nodeId: string,
  placedPositions: ReadonlyMap<string, THREE.Vector3>,
  adjacency: ReadonlyMap<string, string[]>,
): number | undefined {
  let sumY = 0;
  let count = 0;
  for (const neighborId of adjacency.get(nodeId) ?? []) {
    const pos = placedPositions.get(neighborId);
    if (!pos) continue;
    sumY += pos.y;
    count += 1;
  }
  return count > 0 ? sumY / count : undefined;
}

function canonicalSortNodes(nodes: readonly TenantNode[], degrees: ReadonlyMap<string, number>): TenantNode[] {
  return [...nodes].toSorted((first, second) => {
    const zoneDiff = zoneForNode(first).order - zoneForNode(second).order;
    if (zoneDiff !== 0) return zoneDiff;
    if (first.type !== second.type) return first.type.localeCompare(second.type);
    const degreeDiff = (degrees.get(second.id) ?? 0) - (degrees.get(first.id) ?? 0);
    return degreeDiff !== 0 ? degreeDiff : first.id.localeCompare(second.id);
  });
}

function caPolicyEdgeRank(edge?: TenantEdge): number {
  if (!edge) return 3;
  if (edge.type === 'blockedBy') return 0;
  if (edge.type === 'grantedBy') return 1;
  return 2;
}

function canonicalZoneAngle(order: number): number {
  const normalized = Math.min(7, Math.max(0, order));
  return -Math.PI / 2 + (normalized / 8) * Math.PI * 2;
}

function averageVector(points: readonly THREE.Vector3[]): THREE.Vector3 {
  if (points.length === 0) {
    return new THREE.Vector3();
  }
  const sum = new THREE.Vector3();
  for (const point of points) {
    sum.add(point);
  }
  return sum.multiplyScalar(1 / points.length);
}

function convexHull(points: THREE.Vector2[]): THREE.Vector2[] {
  const sorted = points.toSorted((first, second) => first.x - second.x || first.y - second.y);
  const lower: THREE.Vector2[] = [];
  const upper: THREE.Vector2[] = [];

  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }

  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const point = sorted[index];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function cross(origin: THREE.Vector2, first: THREE.Vector2, second: THREE.Vector2): number {
  return (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x);
}
