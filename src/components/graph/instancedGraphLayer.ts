import * as THREE from 'three';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import { stableHash } from '../../utils/graphUtils';
import type { GraphZone } from './graphLayout';
import {
  buildRelationshipDistances,
  directionEndpoints,
  edgeOffsetVector,
  edgeRelevanceOpacity,
  edgeVisual,
  nodeDisplayOpacity,
  nodeRelevanceOpacity,
  nodeSignalColor,
  type EdgeArrowStyle,
  type EdgeGlyph,
  type EdgePattern,
  type EdgeVisual,
} from './graphVisualPolicy';
import {
  drawNodeGlyph,
  drawNodeMediaCell,
  iconColor,
  iconKindOrder,
  nodeIconKind,
  type IconKind,
} from './nodeIcons';
import { renderLayers } from './threeGraphObjects';

export type EdgeCurveHitData = {
  edge: TenantEdge;
  points: THREE.Vector3[];
};

export type FocusUpdateState = {
  centralNodeId?: string;
  focusedZoneId?: string;
  hoveredEdgeId?: string;
  hoveredNodeId?: string;
  selectedEdgeId?: string;
  selectedNodeId?: string;
};

export type InstancedGraphLayer = {
  drawObjectCount: number;
  edgeCurves: Map<string, EdgeCurveHitData>;
  group: THREE.Group;
  nodeOrder: TenantNode[];
  dispose: () => void;
  setViewportSize: (width: number, height: number) => void;
  syncMedia: (getImage: (nodeId: string) => HTMLImageElement | undefined) => boolean;
  updateFocus: (state: FocusUpdateState) => void;
};

type EdgeVertexSlice = {
  edge: TenantEdge;
  startVertex: number;
  vertexCount: number;
  visual: EdgeVisual;
};

type ArrowInstanceMeta = {
  edge: TenantEdge;
  visual: EdgeVisual;
};

type GlyphInstanceMeta = {
  edge: TenantEdge;
  visual: EdgeVisual;
};

type ZoneSlice = {
  borderStart: number;
  borderVerts: number;
  fillStart: number;
  fillVerts: number;
  zone: GraphZone;
};

const iconKindToIndex = new Map<IconKind, number>(iconKindOrder.map((kind, index) => [kind, index]));

const edgeGlyphToIndex: Partial<Record<EdgeGlyph, number>> = {
  excludeSlash: 0,
  blockCross: 1,
  reportOnlyDiamond: 2,
  grantCheck: 3,
  filterInclude: 4,
  filterExclude: 5,
  scopeTick: 6,
};

const edgePatternToId: Record<EdgePattern, number> = {
  solid: 0,
  doubleRail: 0,
  shortDash: 1,
  mediumDash: 2,
  longDash: 3,
  dotDash: 4,
  dotted: 5,
};

const arrowStyleToId: Record<EdgeArrowStyle, number> = {
  filled: 0,
  hollow: 1,
  openChevron: 2,
  doubleChevron: 3,
  none: -1,
};

const edgeCurveSegments = 12;
const maxMediaSlots = 64;
const mediaGridSize = 8;
const mediaCellPx = 128;

let cachedIconAtlas: THREE.Texture | undefined;
let cachedEdgeGlyphAtlas: THREE.Texture | undefined;

export function createInstancedGraphLayer(
  graph: TenantGraph,
  positions: ReadonlyMap<string, THREE.Vector3>,
  zones: readonly GraphZone[],
  initialFocus: FocusUpdateState,
  getImage: (nodeId: string) => HTMLImageElement | undefined,
): InstancedGraphLayer {
  const group = new THREE.Group();
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const positionedNodes = graph.nodes.filter((node) => positions.has(node.id));
  const nodeIndexById = new Map<string, number>();
  positionedNodes.forEach((node, index) => nodeIndexById.set(node.id, index));

  const viewportUniform = { value: new THREE.Vector2(1280, 720) };
  const ownedDisposables: Array<{ dispose: () => void }> = [];

  // 1. Batched semantic zones (1 fill draw call + 1 border draw call)
  const zoneBundle = buildZoneBatches(zones);
  if (zoneBundle.fillMesh) {
    group.add(zoneBundle.fillMesh);
    ownedDisposables.push(zoneBundle.fillMesh.geometry, zoneBundle.fillMesh.material as THREE.Material);
  }
  if (zoneBundle.borderLines) {
    group.add(zoneBundle.borderLines);
    ownedDisposables.push(zoneBundle.borderLines.geometry, zoneBundle.borderLines.material as THREE.Material);
  }

  // 2. Batched curved edge ribbons + instanced arrowheads + instanced semantic midpoint glyphs
  const edgeBundle = buildEdgeBatches(graph.edges, positions, nodeById, viewportUniform);
  if (edgeBundle.ribbonMesh) {
    group.add(edgeBundle.ribbonMesh);
    ownedDisposables.push(edgeBundle.ribbonMesh.geometry, edgeBundle.ribbonMesh.material as THREE.Material);
  }
  if (edgeBundle.arrowMesh) {
    group.add(edgeBundle.arrowMesh);
    ownedDisposables.push(edgeBundle.arrowMesh.geometry, edgeBundle.arrowMesh.material as THREE.Material);
  }
  if (edgeBundle.glyphMesh) {
    group.add(edgeBundle.glyphMesh);
    ownedDisposables.push(edgeBundle.glyphMesh.geometry, edgeBundle.glyphMesh.material as THREE.Material);
  }

  // 3. Instanced crisp analytical node cards (1 draw call for all nodes)
  const nodeBundle = buildNodeBatch(positionedNodes, positions);
  if (nodeBundle.mesh) {
    group.add(nodeBundle.mesh);
    ownedDisposables.push(nodeBundle.mesh.geometry, nodeBundle.mesh.material as THREE.Material);
  }

  // 4. Instanced media overlay atlas for loaded user photos / app icons (0 or 1 draw call)
  const mediaBundle = buildMediaBatch(positionedNodes.length);
  group.add(mediaBundle.mesh);
  ownedDisposables.push(mediaBundle.mesh.geometry, mediaBundle.mesh.material as THREE.Material);
  if (mediaBundle.texture) {
    ownedDisposables.push(mediaBundle.texture);
  }

  const packedMediaByNodeId = new Map<string, { instanceIndex: number; slot: number; src: string }>();
  const mediaNodeIndices: number[] = [];

  const syncMedia = (imageLookup: (nodeId: string) => HTMLImageElement | undefined): boolean => {
    if (!mediaBundle.context || !mediaBundle.texture) {
      return false;
    }

    let changed = false;
    for (let nodeIndex = 0; nodeIndex < positionedNodes.length; nodeIndex += 1) {
      const node = positionedNodes[nodeIndex];
      if (node.type !== 'app' && node.type !== 'user') {
        continue;
      }

      const image = imageLookup(node.id);
      if (!image) {
        continue;
      }

      const existing = packedMediaByNodeId.get(node.id);
      if (existing && existing.src === image.src) {
        continue;
      }

      const slot = existing ? existing.slot : packedMediaByNodeId.size;
      if (slot >= maxMediaSlots) {
        continue;
      }

      const col = slot % mediaGridSize;
      const row = Math.floor(slot / mediaGridSize);
      const ctx = mediaBundle.context;
      ctx.save();
      ctx.clearRect(col * mediaCellPx, row * mediaCellPx, mediaCellPx, mediaCellPx);
      ctx.translate(col * mediaCellPx, row * mediaCellPx);
      ctx.scale(mediaCellPx / 256, mediaCellPx / 256);
      drawNodeMediaCell(ctx, nodeIconKind(node), image);
      ctx.restore();

      const position = positions.get(node.id)!;
      const instanceIndex = existing ? existing.instanceIndex : mediaNodeIndices.length;
      if (!existing) {
        mediaNodeIndices.push(nodeIndex);
      }

      packedMediaByNodeId.set(node.id, { instanceIndex, slot, src: image.src });

      mediaBundle.centers[instanceIndex * 3] = position.x;
      mediaBundle.centers[instanceIndex * 3 + 1] = position.y;
      mediaBundle.centers[instanceIndex * 3 + 2] = position.z;
      mediaBundle.slots[instanceIndex] = slot;
      mediaBundle.scales[instanceIndex] = nodeBundle.scales[nodeIndex] ?? 22;
      mediaBundle.opacities[instanceIndex] = nodeBundle.opacities[nodeIndex] ?? 0.97;

      // Hide fallback vector glyph in nodeCards for nodes with a loaded photo/app icon
      nodeBundle.glyphIndices[nodeIndex] = -1;
      changed = true;
    }

    if (changed) {
      mediaBundle.mesh.count = mediaNodeIndices.length;
      mediaBundle.mesh.visible = mediaNodeIndices.length > 0;
      mediaBundle.centerAttr.needsUpdate = true;
      mediaBundle.slotAttr.needsUpdate = true;
      mediaBundle.scaleAttr.needsUpdate = true;
      mediaBundle.opacityAttr.needsUpdate = true;
      mediaBundle.texture.needsUpdate = true;
      if (nodeBundle.glyphIndexAttr) {
        nodeBundle.glyphIndexAttr.needsUpdate = true;
      }
    }

    return changed;
  };

  const updateFocus = (focus: FocusUpdateState): void => {
    const relationshipDistances = buildRelationshipDistances(graph, focus.selectedNodeId);
    const hasRelationshipFocus = Boolean(focus.selectedNodeId && relationshipDistances.size > 0);
    const focusedZone = focus.focusedZoneId ? zones.find((zone) => zone.id === focus.focusedZoneId) : undefined;
    const focusedZoneNodeIds = new Set(focusedZone?.nodeIds ?? []);
    const hasZoneFocus = Boolean(focusedZone && focusedZoneNodeIds.size > 0);

    // Update zone opacity in-place
    if (zoneBundle.fillOpacityAttr && zoneBundle.borderOpacityAttr) {
      for (const slice of zoneBundle.slices) {
        const isFocused = !hasZoneFocus || slice.zone.id === focus.focusedZoneId;
        const fillOpacity = isFocused ? 0.048 : 0.014;
        const borderOpacity = isFocused ? 0.34 : 0.08;
        zoneBundle.fillOpacities.fill(fillOpacity, slice.fillStart, slice.fillStart + slice.fillVerts);
        zoneBundle.borderOpacities.fill(borderOpacity, slice.borderStart, slice.borderStart + slice.borderVerts);
      }
      zoneBundle.fillOpacityAttr.needsUpdate = true;
      zoneBundle.borderOpacityAttr.needsUpdate = true;
    }

    // Update node card scales, state flags, and opacities in-place (zero allocations)
    if (nodeBundle.opacityAttr && nodeBundle.scaleAttr && nodeBundle.stateAttr) {
      for (let i = 0; i < positionedNodes.length; i += 1) {
        const node = positionedNodes[i];
        const isSelected = node.id === focus.selectedNodeId;
        const isHovered = node.id === focus.hoveredNodeId;
        const isCentral = node.id === focus.centralNodeId;
        const distance = relationshipDistances.get(node.id);
        const relevance = nodeRelevanceOpacity(distance, hasRelationshipFocus);
        const dimmedByZone = hasZoneFocus && !focusedZoneNodeIds.has(node.id);
        const opacity = isSelected || isHovered
          ? 1
          : dimmedByZone
            ? 0.14
            : nodeDisplayOpacity(relevance, isCentral);
        const scale = isSelected ? 33 : isHovered ? 29 : isCentral ? 27 : 22;

        nodeBundle.opacities[i] = opacity;
        nodeBundle.scales[i] = scale;
        nodeBundle.states[i * 3] = isSelected ? 1 : 0;
        nodeBundle.states[i * 3 + 1] = isHovered ? 1 : 0;
        // states[i * 3 + 2] (hasSignal) stays unchanged from build
      }
      nodeBundle.opacityAttr.needsUpdate = true;
      nodeBundle.scaleAttr.needsUpdate = true;
      nodeBundle.stateAttr.needsUpdate = true;
    }

    // Sync media overlay opacities/scales in-place
    if (mediaNodeIndices.length > 0) {
      for (let m = 0; m < mediaNodeIndices.length; m += 1) {
        const nodeIndex = mediaNodeIndices[m];
        mediaBundle.opacities[m] = nodeBundle.opacities[nodeIndex] ?? 0.97;
        mediaBundle.scales[m] = nodeBundle.scales[nodeIndex] ?? 22;
      }
      mediaBundle.opacityAttr.needsUpdate = true;
      mediaBundle.scaleAttr.needsUpdate = true;
    }

    // Helper for consistent edge focus opacity
    const computeEdgeOpacity = (edge: TenantEdge, visual: EdgeVisual): number => {
      const isDirectActive =
        edge.id === focus.selectedEdgeId ||
        edge.id === focus.hoveredEdgeId ||
        edge.source === focus.selectedNodeId ||
        edge.target === focus.selectedNodeId ||
        edge.source === focus.hoveredNodeId ||
        edge.target === focus.hoveredNodeId;
      const inFocusedZone = focusedZoneNodeIds.has(edge.source) && focusedZoneNodeIds.has(edge.target);
      const relevance = edgeRelevanceOpacity(edge, relationshipDistances, hasRelationshipFocus);
      const dimmed =
        (hasRelationshipFocus && relevance <= 0.15 && !isDirectActive) ||
        (hasZoneFocus && !inFocusedZone && !isDirectActive);

      if (dimmed) {
        return visual.dimOpacity;
      }
      if (isDirectActive) {
        return visual.activeOpacity;
      }
      return Math.min(visual.opacity, relevance);
    };

    // Update curved edge ribbon opacities in-place
    if (edgeBundle.ribbonOpacityAttr) {
      for (const slice of edgeBundle.ribbonSlices) {
        const opacity = computeEdgeOpacity(slice.edge, slice.visual);
        edgeBundle.ribbonOpacities.fill(opacity, slice.startVertex, slice.startVertex + slice.vertexCount);
      }
      edgeBundle.ribbonOpacityAttr.needsUpdate = true;
    }

    // Update directional arrow opacities in-place
    if (edgeBundle.arrowOpacityAttr) {
      for (let i = 0; i < edgeBundle.arrowMeta.length; i += 1) {
        const { edge, visual } = edgeBundle.arrowMeta[i];
        edgeBundle.arrowOpacities[i] = computeEdgeOpacity(edge, visual);
      }
      edgeBundle.arrowOpacityAttr.needsUpdate = true;
    }

    // Update midpoint semantic glyph opacities in-place
    if (edgeBundle.glyphOpacityAttr) {
      for (let i = 0; i < edgeBundle.glyphMeta.length; i += 1) {
        const { edge, visual } = edgeBundle.glyphMeta[i];
        const edgeOpacity = computeEdgeOpacity(edge, visual);
        edgeBundle.glyphOpacities[i] = edgeOpacity <= visual.dimOpacity + 0.01 ? 0 : Math.min(1, edgeOpacity + 0.12);
      }
      edgeBundle.glyphOpacityAttr.needsUpdate = true;
    }
  };

  // Apply initial focus + pack any already-loaded images
  updateFocus(initialFocus);
  syncMedia(getImage);

  let drawObjectCount = 0;
  group.traverse((child) => {
    if (
      (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.LineSegments || child instanceof THREE.Sprite) &&
      child.visible
    ) {
      drawObjectCount += 1;
    }
  });

  return {
    drawObjectCount,
    edgeCurves: edgeBundle.edgeCurves,
    group,
    nodeOrder: positionedNodes,
    dispose: () => {
      group.parent?.remove(group);
      for (const item of ownedDisposables) {
        item.dispose();
      }
    },
    setViewportSize: (width: number, height: number) => {
      viewportUniform.value.set(Math.max(1, width), Math.max(1, height));
    },
    syncMedia,
    updateFocus,
  };
}

function buildZoneBatches(zones: readonly GraphZone[]) {
  if (zones.length === 0) {
    return {
      borderLines: undefined,
      borderOpacities: new Float32Array(0),
      borderOpacityAttr: undefined,
      fillMesh: undefined,
      fillOpacities: new Float32Array(0),
      fillOpacityAttr: undefined,
      slices: [] as ZoneSlice[],
    };
  }

  const fillPositions: number[] = [];
  const fillColors: number[] = [];
  const fillIndices: number[] = [];
  const borderPositions: number[] = [];
  const borderColors: number[] = [];
  const slices: ZoneSlice[] = [];
  const scratchColor = new THREE.Color();

  for (const zone of zones) {
    if (zone.boundary.length < 3) {
      continue;
    }

    scratchColor.set(zone.color);
    const fillStart = fillPositions.length / 3;
    const centerIndex = fillStart;
    fillPositions.push(zone.center.x, -14, zone.center.z);
    fillColors.push(scratchColor.r, scratchColor.g, scratchColor.b);

    for (const point of zone.boundary) {
      fillPositions.push(point.x, -14, point.z);
      fillColors.push(scratchColor.r, scratchColor.g, scratchColor.b);
    }

    for (let i = 1; i <= zone.boundary.length; i += 1) {
      const next = i === zone.boundary.length ? 1 : i + 1;
      fillIndices.push(centerIndex, centerIndex + i, centerIndex + next);
    }
    const fillVerts = 1 + zone.boundary.length;

    const borderStart = borderPositions.length / 3;
    for (let i = 0; i < zone.boundary.length; i += 1) {
      const a = zone.boundary[i];
      const b = zone.boundary[(i + 1) % zone.boundary.length];
      borderPositions.push(a.x, -13.8, a.z, b.x, -13.8, b.z);
      borderColors.push(
        scratchColor.r,
        scratchColor.g,
        scratchColor.b,
        scratchColor.r,
        scratchColor.g,
        scratchColor.b,
      );
    }
    const borderVerts = zone.boundary.length * 2;

    slices.push({ borderStart, borderVerts, fillStart, fillVerts, zone });
  }

  const fillVertCount = fillPositions.length / 3;
  const fillOpacities = new Float32Array(fillVertCount).fill(0.048);
  const fillOpacityAttr = new THREE.BufferAttribute(fillOpacities, 1);
  fillOpacityAttr.setUsage(THREE.DynamicDrawUsage);

  const fillGeom = new THREE.BufferGeometry();
  fillGeom.setAttribute('position', new THREE.Float32BufferAttribute(fillPositions, 3));
  fillGeom.setAttribute('aColor', new THREE.Float32BufferAttribute(fillColors, 3));
  fillGeom.setAttribute('aOpacity', fillOpacityAttr);
  fillGeom.setIndex(fillIndices);

  const zoneShaderMaterial = (side: THREE.Side) =>
    new THREE.ShaderMaterial({
      blending: THREE.NormalBlending,
      depthWrite: false,
      side,
      transparent: true,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aOpacity;
        varying vec3 vColor;
        varying float vOpacity;
        void main() {
          vColor = aColor;
          vOpacity = aOpacity;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vOpacity;
        void main() {
          gl_FragColor = vec4(vColor, vOpacity);
        }
      `,
    });

  const fillMesh = new THREE.Mesh(fillGeom, zoneShaderMaterial(THREE.DoubleSide));
  fillMesh.renderOrder = renderLayers.clusters;

  const borderVertCount = borderPositions.length / 3;
  const borderOpacities = new Float32Array(borderVertCount).fill(0.34);
  const borderOpacityAttr = new THREE.BufferAttribute(borderOpacities, 1);
  borderOpacityAttr.setUsage(THREE.DynamicDrawUsage);

  const borderGeom = new THREE.BufferGeometry();
  borderGeom.setAttribute('position', new THREE.Float32BufferAttribute(borderPositions, 3));
  borderGeom.setAttribute('aColor', new THREE.Float32BufferAttribute(borderColors, 3));
  borderGeom.setAttribute('aOpacity', borderOpacityAttr);

  const borderLines = new THREE.LineSegments(borderGeom, zoneShaderMaterial(THREE.FrontSide));
  borderLines.renderOrder = renderLayers.clusters + 1;

  return {
    borderLines,
    borderOpacities,
    borderOpacityAttr,
    fillMesh,
    fillOpacities,
    fillOpacityAttr,
    slices,
  };
}

function buildEdgeBatches(
  edges: readonly TenantEdge[],
  positions: ReadonlyMap<string, THREE.Vector3>,
  nodeById: ReadonlyMap<string, TenantNode>,
  viewportUniform: { value: THREE.Vector2 },
) {
  const edgeCurves = new Map<string, EdgeCurveHitData>();
  const ribbonPositions: number[] = [];
  const ribbonTangents: number[] = [];
  const ribbonSides: number[] = [];
  const ribbonArcLengths: number[] = [];
  const ribbonColors: number[] = [];
  const ribbonStyles: number[] = [];
  const ribbonIndices: number[] = [];
  const ribbonSlices: EdgeVertexSlice[] = [];

  const arrowCenters: number[] = [];
  const arrowTangents: number[] = [];
  const arrowColors: number[] = [];
  const arrowStyles: number[] = [];
  const arrowMeta: ArrowInstanceMeta[] = [];

  const glyphCenters: number[] = [];
  const glyphColors: number[] = [];
  const glyphIndices: number[] = [];
  const glyphMeta: GlyphInstanceMeta[] = [];

  const scratchColor = new THREE.Color();
  const scratchTan = new THREE.Vector3();

  const appendRibbonSpine = (
    spinePoints: THREE.Vector3[],
    visual: EdgeVisual,
    color: THREE.Color,
  ): number => {
    const baseVertex = ribbonPositions.length / 3;
    const patternId = edgePatternToId[visual.pattern];
    let arcLen = 0;

    for (let i = 0; i < spinePoints.length; i += 1) {
      const point = spinePoints[i];
      if (i > 0) {
        arcLen += point.distanceTo(spinePoints[i - 1]);
      }

      if (i === 0) {
        scratchTan.subVectors(spinePoints[1], point);
      } else if (i === spinePoints.length - 1) {
        scratchTan.subVectors(point, spinePoints[i - 1]);
      } else {
        scratchTan.subVectors(spinePoints[i + 1], spinePoints[i - 1]);
      }
      if (scratchTan.lengthSq() < 1e-6) {
        scratchTan.set(1, 0, 0);
      } else {
        scratchTan.normalize();
      }

      for (const side of [-1, 1] as const) {
        ribbonPositions.push(point.x, point.y, point.z);
        ribbonTangents.push(scratchTan.x, scratchTan.y, scratchTan.z);
        ribbonSides.push(side);
        ribbonArcLengths.push(arcLen);
        ribbonColors.push(color.r, color.g, color.b);
        ribbonStyles.push(patternId, visual.width, 1);
      }

      if (i < spinePoints.length - 1) {
        const rowA = baseVertex + i * 2;
        const rowB = baseVertex + (i + 1) * 2;
        ribbonIndices.push(rowA, rowA + 1, rowB, rowA + 1, rowB + 1, rowB);
      }
    }

    return spinePoints.length * 2;
  };

  for (const edge of edges) {
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) {
      continue;
    }

    const visual = edgeVisual(edge);
    scratchColor.set(visual.color);
    const curve = createEdgeCurve(source, target, edge.id);
    const spinePoints = curve.getPoints(edgeCurveSegments);

    // Keep compact 7-point curve for ultra-fast screen-space hit-testing
    edgeCurves.set(edge.id, {
      edge,
      points: [
        spinePoints[0],
        spinePoints[2],
        spinePoints[4],
        spinePoints[6],
        spinePoints[8],
        spinePoints[10],
        spinePoints[12],
      ],
    });

    const startVertex = ribbonPositions.length / 3;
    let vertexCount = 0;

    if (visual.doubleLine) {
      const offset = edgeOffsetVector(source, target, 2.2);
      const spineA = spinePoints.map((pt) => pt.clone().add(offset));
      const spineB = spinePoints.map((pt) => pt.clone().sub(offset));
      vertexCount += appendRibbonSpine(spineA, visual, scratchColor);
      vertexCount += appendRibbonSpine(spineB, visual, scratchColor);
    } else {
      vertexCount += appendRibbonSpine(spinePoints, visual, scratchColor);
    }

    ribbonSlices.push({ edge, startVertex, vertexCount, visual });

    // Directional arrowhead instance
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    const endpoints = directionEndpoints(edge, source, target, sourceNode, targetNode);
    const arrowStyleId = arrowStyleToId[visual.arrowStyle];
    if (endpoints && arrowStyleId >= 0) {
      const reversed = endpoints.source === target && endpoints.target === source;
      const t = reversed ? 0.34 : 0.66;
      const arrowPos = curve.getPoint(t);
      const tangent = curve.getTangent(t);
      if (reversed) {
        tangent.negate();
      }
      if (tangent.lengthSq() < 1e-6) {
        tangent.set(1, 0, 0);
      } else {
        tangent.normalize();
      }

      arrowCenters.push(arrowPos.x, arrowPos.y, arrowPos.z);
      arrowTangents.push(tangent.x, tangent.y, tangent.z);
      arrowColors.push(scratchColor.r, scratchColor.g, scratchColor.b);
      arrowStyles.push(arrowStyleId, visual.width);
      arrowMeta.push({ edge, visual });
    }

    // Semantic midpoint badge glyph instance
    const glyphIndex = edgeGlyphToIndex[visual.glyph];
    if (glyphIndex !== undefined) {
      const midPos = curve.getPoint(0.5);
      glyphCenters.push(midPos.x, midPos.y, midPos.z);
      glyphColors.push(scratchColor.r, scratchColor.g, scratchColor.b);
      glyphIndices.push(glyphIndex);
      glyphMeta.push({ edge, visual });
    }
  }

  // Build curved ribbon Mesh (1 draw call)
  let ribbonMesh: THREE.Mesh | undefined;
  const ribbonVertCount = ribbonPositions.length / 3;
  const ribbonOpacities = new Float32Array(ribbonVertCount).fill(0.7);
  let ribbonOpacityAttr: THREE.BufferAttribute | undefined;

  if (ribbonVertCount > 0) {
    ribbonOpacityAttr = new THREE.BufferAttribute(ribbonOpacities, 1);
    ribbonOpacityAttr.setUsage(THREE.DynamicDrawUsage);

    const ribbonGeom = new THREE.BufferGeometry();
    ribbonGeom.setAttribute('position', new THREE.Float32BufferAttribute(ribbonPositions, 3));
    ribbonGeom.setAttribute('aTangent', new THREE.Float32BufferAttribute(ribbonTangents, 3));
    ribbonGeom.setAttribute('aSide', new THREE.Float32BufferAttribute(ribbonSides, 1));
    ribbonGeom.setAttribute('aArcLength', new THREE.Float32BufferAttribute(ribbonArcLengths, 1));
    ribbonGeom.setAttribute('aColor', new THREE.Float32BufferAttribute(ribbonColors, 3));
    ribbonGeom.setAttribute('aStyle', new THREE.Float32BufferAttribute(ribbonStyles, 3));
    ribbonGeom.setAttribute('aOpacity', ribbonOpacityAttr);
    ribbonGeom.setIndex(ribbonIndices);

    const ribbonMat = new THREE.ShaderMaterial({
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      transparent: true,
      uniforms: {
        uViewport: viewportUniform,
      },
      vertexShader: `
        uniform vec2 uViewport;
        attribute vec3 aTangent;
        attribute float aSide;
        attribute float aArcLength;
        attribute vec3 aColor;
        attribute vec3 aStyle;
        attribute float aOpacity;

        varying vec3 vColor;
        varying float vOpacity;
        varying float vArcLength;
        varying float vPatternId;
        varying float vSide;

        void main() {
          vColor = aColor;
          vOpacity = aOpacity;
          vArcLength = aArcLength;
          vPatternId = aStyle.x;
          vSide = aSide;

          vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          vec4 clipNext = projectionMatrix * modelViewMatrix * vec4(position + aTangent, 1.0);
          vec2 ndcPos = clipPos.xy / max(abs(clipPos.w), 0.0001);
          vec2 ndcNext = clipNext.xy / max(abs(clipNext.w), 0.0001);
          vec2 screenDir = (ndcNext - ndcPos) * uViewport;
          float dirLen = length(screenDir);
          vec2 dir = dirLen > 0.0001 ? screenDir / dirLen : vec2(1.0, 0.0);
          vec2 normal = vec2(-dir.y, dir.x);

          float halfWidthPx = aStyle.y * 0.72 + 0.55;
          vec2 offsetNdc = normal * aSide * (halfWidthPx * 2.0 / max(uViewport, vec2(1.0)));
          clipPos.xy += offsetNdc * clipPos.w;
          gl_Position = clipPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vOpacity;
        varying float vArcLength;
        varying float vPatternId;
        varying float vSide;

        void main() {
          if (vOpacity < 0.01) discard;

          float dashMask = 1.0;
          if (vPatternId > 0.5 && vPatternId < 1.5) {
            // shortDash (target:exclude, reportOnlyFailure)
            float m = mod(vArcLength, 9.5);
            dashMask = smoothstep(0.0, 0.5, m) * (1.0 - smoothstep(5.2, 5.8, m));
          } else if (vPatternId >= 1.5 && vPatternId < 2.5) {
            // mediumDash (member / memberOf)
            float m = mod(vArcLength, 14.2);
            dashMask = smoothstep(0.0, 0.5, m) * (1.0 - smoothstep(8.0, 8.6, m));
          } else if (vPatternId >= 2.5 && vPatternId < 3.5) {
            // longDash (scopeTag, accessed)
            float m = mod(vArcLength, 18.0);
            dashMask = smoothstep(0.0, 0.5, m) * (1.0 - smoothstep(11.6, 12.2, m));
          } else if (vPatternId >= 3.5 && vPatternId < 4.5) {
            // dotDash (filteredBy:include)
            float m = mod(vArcLength, 16.0);
            float longSeg = smoothstep(0.0, 0.45, m) * (1.0 - smoothstep(6.6, 7.2, m));
            float dotSeg = smoothstep(9.8, 10.2, m) * (1.0 - smoothstep(12.0, 12.5, m));
            dashMask = max(longSeg, dotSeg);
          } else if (vPatternId >= 4.5) {
            // dotted (filteredBy:exclude, notApplied, detectedApp)
            float m = mod(vArcLength, 6.4);
            dashMask = smoothstep(0.0, 0.45, m) * (1.0 - smoothstep(2.0, 2.5, m));
          }

          float edgeAA = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
          float alpha = vOpacity * dashMask * edgeAA;
          if (alpha < 0.015) discard;
          gl_FragColor = vec4(vColor, alpha);
        }
      `,
    });

    ribbonMesh = new THREE.Mesh(ribbonGeom, ribbonMat);
    ribbonMesh.frustumCulled = false;
    ribbonMesh.renderOrder = renderLayers.edges;
  }

  // Build instanced directional arrowheads (1 draw call)
  let arrowMesh: THREE.InstancedMesh | undefined;
  const arrowCount = arrowMeta.length;
  const arrowOpacities = new Float32Array(arrowCount).fill(0.8);
  let arrowOpacityAttr: THREE.InstancedBufferAttribute | undefined;

  if (arrowCount > 0) {
    const arrowGeom = new THREE.PlaneGeometry(1, 1);
    arrowOpacityAttr = new THREE.InstancedBufferAttribute(arrowOpacities, 1);
    arrowOpacityAttr.setUsage(THREE.DynamicDrawUsage);
    arrowGeom.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(arrowCenters), 3));
    arrowGeom.setAttribute('aTangent', new THREE.InstancedBufferAttribute(new Float32Array(arrowTangents), 3));
    arrowGeom.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(arrowColors), 3));
    arrowGeom.setAttribute('aArrowStyle', new THREE.InstancedBufferAttribute(new Float32Array(arrowStyles), 2));
    arrowGeom.setAttribute('aOpacity', arrowOpacityAttr);

    const arrowMat = new THREE.ShaderMaterial({
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      uniforms: {
        uViewport: viewportUniform,
      },
      vertexShader: `
        uniform vec2 uViewport;
        attribute vec3 aCenter;
        attribute vec3 aTangent;
        attribute vec3 aColor;
        attribute vec2 aArrowStyle;
        attribute float aOpacity;

        varying vec2 vUv;
        varying vec3 vColor;
        varying float vStyleId;
        varying float vOpacity;

        void main() {
          vUv = uv;
          vColor = aColor;
          vStyleId = aArrowStyle.x;
          vOpacity = aOpacity;

          vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(aCenter, 1.0);
          vec4 clipNext = projectionMatrix * modelViewMatrix * vec4(aCenter + aTangent, 1.0);
          vec2 ndcPos = clipPos.xy / max(abs(clipPos.w), 0.0001);
          vec2 ndcNext = clipNext.xy / max(abs(clipNext.w), 0.0001);
          vec2 screenDir = (ndcNext - ndcPos) * uViewport;
          float dirLen = length(screenDir);
          vec2 forward = dirLen > 0.0001 ? screenDir / dirLen : vec2(1.0, 0.0);
          vec2 right = vec2(-forward.y, forward.x);

          float sizePx = clamp(8.5 + aArrowStyle.y * 2.2, 10.0, 16.0);
          vec2 localPx = position.x * forward * sizePx + position.y * right * sizePx;
          clipPos.xy += (localPx * 2.0 / max(uViewport, vec2(1.0))) * clipPos.w;
          gl_Position = clipPos;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vStyleId;
        varying float vOpacity;

        float sdChevron(vec2 p, float tipX, float halfW) {
          float dy = abs(p.y);
          float lineX = tipX - dy * 1.15;
          float d = abs(p.x - lineX);
          float inY = step(dy, halfW);
          return mix(1.0, d, inY);
        }

        void main() {
          if (vOpacity < 0.02) discard;
          vec2 p = vUv * 2.0 - 1.0;
          float alpha = 0.0;

          if (vStyleId < 0.5) {
            // 0: filled crisp triangle pointing +X
            float slope = (0.78 - p.x) * 0.62;
            float inside = step(-0.62, p.x) * step(p.x, 0.78) * (1.0 - smoothstep(slope - 0.12, slope + 0.06, abs(p.y)));
            alpha = inside;
          } else if (vStyleId < 1.5) {
            // 1: hollow outlined triangle
            float slope = (0.78 - p.x) * 0.64;
            float outer = step(-0.62, p.x) * step(p.x, 0.78) * (1.0 - smoothstep(slope - 0.1, slope + 0.06, abs(p.y)));
            float innerSlope = (0.34 - p.x) * 0.64;
            float inner = step(-0.38, p.x) * step(p.x, 0.34) * (1.0 - smoothstep(innerSlope - 0.08, innerSlope + 0.06, abs(p.y)));
            alpha = clamp(outer - inner * 0.85, 0.0, 1.0);
          } else if (vStyleId < 2.5) {
            // 2: open chevron '>'
            float d = sdChevron(p, 0.55, 0.72);
            alpha = 1.0 - smoothstep(0.14, 0.28, d);
          } else {
            // 3: double chevron '>>' (CA blockedBy)
            float d1 = sdChevron(p, 0.74, 0.74);
            float d2 = sdChevron(p, 0.08, 0.74);
            float d = min(d1, d2);
            alpha = 1.0 - smoothstep(0.14, 0.28, d);
          }

          if (alpha < 0.05) discard;
          gl_FragColor = vec4(vColor, alpha * vOpacity);
        }
      `,
    });

    arrowMesh = new THREE.InstancedMesh(arrowGeom, arrowMat, arrowCount);
    arrowMesh.frustumCulled = false;
    arrowMesh.renderOrder = renderLayers.edges + 2;
  }

  // Build instanced midpoint semantic glyphs (1 draw call)
  let glyphMesh: THREE.InstancedMesh | undefined;
  const glyphCount = glyphMeta.length;
  const glyphOpacities = new Float32Array(glyphCount).fill(0.9);
  let glyphOpacityAttr: THREE.InstancedBufferAttribute | undefined;

  if (glyphCount > 0) {
    const glyphGeom = new THREE.PlaneGeometry(1, 1);
    glyphOpacityAttr = new THREE.InstancedBufferAttribute(glyphOpacities, 1);
    glyphOpacityAttr.setUsage(THREE.DynamicDrawUsage);
    glyphGeom.setAttribute('aCenter', new THREE.InstancedBufferAttribute(new Float32Array(glyphCenters), 3));
    glyphGeom.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(glyphColors), 3));
    glyphGeom.setAttribute('aGlyphIndex', new THREE.InstancedBufferAttribute(new Float32Array(glyphIndices), 1));
    glyphGeom.setAttribute('aOpacity', glyphOpacityAttr);

    const glyphMat = new THREE.ShaderMaterial({
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      uniforms: {
        uGlyphAtlas: { value: getEdgeGlyphAtlas() },
        uViewport: viewportUniform,
      },
      vertexShader: `
        uniform vec2 uViewport;
        attribute vec3 aCenter;
        attribute vec3 aColor;
        attribute float aGlyphIndex;
        attribute float aOpacity;

        varying vec2 vUv;
        varying vec3 vColor;
        varying float vGlyphIndex;
        varying float vOpacity;

        void main() {
          vUv = uv;
          vColor = aColor;
          vGlyphIndex = aGlyphIndex;
          vOpacity = aOpacity;

          vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(aCenter, 1.0);
          float sizePx = 18.0;
          vec2 offsetNdc = position.xy * (sizePx * 2.0 / max(uViewport, vec2(1.0)));
          clipPos.xy += offsetNdc * clipPos.w;
          gl_Position = clipPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uGlyphAtlas;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vGlyphIndex;
        varying float vOpacity;

        void main() {
          if (vOpacity < 0.05) discard;
          vec2 p = vUv * 2.0 - 1.0;
          float dist = length(p);
          if (dist > 0.98) discard;

          float bgAlpha = 1.0 - smoothstep(0.84, 0.96, dist);
          float ring = smoothstep(0.70, 0.78, dist) * (1.0 - smoothstep(0.86, 0.94, dist));
          vec3 col = mix(vec3(0.035, 0.06, 0.12), vColor, ring);

          float idx = floor(vGlyphIndex + 0.5);
          float cellCol = mod(idx, 8.0);
          float cellRow = floor(idx / 8.0);
          vec2 localUv = clamp((vUv - 0.14) / 0.72, 0.0, 1.0);
          vec2 atlasUv = vec2((cellCol + localUv.x) / 8.0, (1.0 - cellRow + localUv.y) / 2.0);
          vec4 sym = texture2D(uGlyphAtlas, atlasUv);
          float inGlyph = step(0.14, vUv.x) * step(vUv.x, 0.86) * step(0.14, vUv.y) * step(vUv.y, 0.86);
          col = mix(col, mix(vColor, vec3(0.98, 0.99, 1.0), 0.72), sym.a * inGlyph);

          gl_FragColor = vec4(col, bgAlpha * vOpacity);
        }
      `,
    });

    glyphMesh = new THREE.InstancedMesh(glyphGeom, glyphMat, glyphCount);
    glyphMesh.frustumCulled = false;
    glyphMesh.renderOrder = renderLayers.edges + 4;
  }

  return {
    arrowMesh,
    arrowMeta,
    arrowOpacities,
    arrowOpacityAttr,
    edgeCurves,
    glyphMesh,
    glyphMeta,
    glyphOpacities,
    glyphOpacityAttr,
    ribbonMesh,
    ribbonOpacities,
    ribbonOpacityAttr,
    ribbonSlices,
  };
}

function buildNodeBatch(
  nodes: readonly TenantNode[],
  positions: ReadonlyMap<string, THREE.Vector3>,
) {
  const count = nodes.length;
  const centers = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const opacities = new Float32Array(count);
  const states = new Float32Array(count * 3);
  const signalColors = new Float32Array(count * 3);
  const glyphIndices = new Float32Array(count);

  const scratchColor = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const node = nodes[i];
    const pos = positions.get(node.id)!;
    centers[i * 3] = pos.x;
    centers[i * 3 + 1] = pos.y;
    centers[i * 3 + 2] = pos.z;
    scales[i] = 22;

    scratchColor.set(iconColor(node));
    colors[i * 3] = scratchColor.r;
    colors[i * 3 + 1] = scratchColor.g;
    colors[i * 3 + 2] = scratchColor.b;

    opacities[i] = 0.97;

    const signal = nodeSignalColor(node);
    states[i * 3] = 0;
    states[i * 3 + 1] = 0;
    states[i * 3 + 2] = signal ? 1 : 0;

    if (signal) {
      scratchColor.set(signal);
      signalColors[i * 3] = scratchColor.r;
      signalColors[i * 3 + 1] = scratchColor.g;
      signalColors[i * 3 + 2] = scratchColor.b;
    }

    glyphIndices[i] = iconKindToIndex.get(nodeIconKind(node)) ?? 0;
  }

  if (count === 0) {
    return {
      glyphIndexAttr: undefined,
      glyphIndices,
      mesh: undefined,
      opacities,
      opacityAttr: undefined,
      scaleAttr: undefined,
      scales,
      stateAttr: undefined,
      states,
    };
  }

  const geometry = new THREE.PlaneGeometry(1, 1);
  const scaleAttr = new THREE.InstancedBufferAttribute(scales, 1);
  scaleAttr.setUsage(THREE.DynamicDrawUsage);
  const opacityAttr = new THREE.InstancedBufferAttribute(opacities, 1);
  opacityAttr.setUsage(THREE.DynamicDrawUsage);
  const stateAttr = new THREE.InstancedBufferAttribute(states, 3);
  stateAttr.setUsage(THREE.DynamicDrawUsage);
  const glyphIndexAttr = new THREE.InstancedBufferAttribute(glyphIndices, 1);
  glyphIndexAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
  geometry.setAttribute('aScale', scaleAttr);
  geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
  geometry.setAttribute('aOpacity', opacityAttr);
  geometry.setAttribute('aState', stateAttr);
  geometry.setAttribute('aSignalColor', new THREE.InstancedBufferAttribute(signalColors, 3));
  geometry.setAttribute('aGlyphIndex', glyphIndexAttr);

  const material = new THREE.ShaderMaterial({
    blending: THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    uniforms: {
      uIconAtlas: { value: getNodeIconAtlas() },
    },
    vertexShader: `
      attribute vec3 aCenter;
      attribute float aScale;
      attribute vec3 aColor;
      attribute float aOpacity;
      attribute vec3 aState;
      attribute vec3 aSignalColor;
      attribute float aGlyphIndex;

      varying vec2 vUv;
      varying vec3 vColor;
      varying float vOpacity;
      varying vec3 vState;
      varying vec3 vSignalColor;
      varying float vGlyphIndex;

      void main() {
        vUv = uv;
        vColor = aColor;
        vOpacity = aOpacity;
        vState = aState;
        vSignalColor = aSignalColor;
        vGlyphIndex = aGlyphIndex;

        vec4 mvCenter = modelViewMatrix * vec4(aCenter, 1.0);
        mvCenter.xy += position.xy * aScale;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: `
      uniform sampler2D uIconAtlas;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vOpacity;
      varying vec3 vState;
      varying vec3 vSignalColor;
      varying float vGlyphIndex;

      float sdRoundedBox(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + r;
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
      }

      void main() {
        if (vOpacity < 0.02) discard;

        vec2 p = vUv * 2.0 - 1.0;
        float selected = vState.x;
        float hovered = vState.y;
        float hasSignal = vState.z;

        // Crisp rounded-square analytical card
        float cardDist = sdRoundedBox(p, vec2(0.72, 0.72), 0.24);
        float cardMask = 1.0 - smoothstep(-0.03, 0.03, cardDist);

        // Focus ring for selected or hovered node (crisp, non-additive)
        float ringMask = 0.0;
        vec3 ringColor = vec3(0.95, 0.98, 1.0);
        if (selected > 0.5 || hovered > 0.5) {
          float outerDist = sdRoundedBox(p, vec2(0.90, 0.90), 0.30);
          float innerDist = sdRoundedBox(p, vec2(0.80, 0.80), 0.26);
          ringMask = (1.0 - smoothstep(-0.03, 0.03, outerDist)) * smoothstep(-0.03, 0.03, innerDist);
          ringColor = selected > 0.5 ? vec3(0.96, 0.98, 1.0) : vColor;
        }

        // Interior dark slate fill + subtle accent top tint + crisp 2px accent border
        float topTint = smoothstep(-0.4, 0.8, p.y);
        vec3 fillCol = mix(vec3(0.045, 0.075, 0.14), mix(vec3(0.07, 0.11, 0.20), vColor, 0.22), topTint);
        float borderBand = smoothstep(-0.12, -0.07, cardDist) * (1.0 - smoothstep(0.0, 0.03, cardDist));
        vec3 borderCol = mix(vColor, vec3(0.98, 0.99, 1.0), selected * 0.45 + hovered * 0.2);
        vec3 col = mix(fillCol, borderCol, borderBand);

        // Vector glyph sampled from shared 4x4 atlas
        if (vGlyphIndex >= 0.0 && cardMask > 0.05) {
          float idx = floor(vGlyphIndex + 0.5);
          float cellCol = mod(idx, 4.0);
          float cellRow = floor(idx / 4.0);
          vec2 localUv = clamp((vUv - 0.16) / 0.68, 0.0, 1.0);
          vec2 atlasUv = vec2((cellCol + localUv.x) / 4.0, (3.0 - cellRow + localUv.y) / 4.0);
          vec4 glyph = texture2D(uIconAtlas, atlasUv);
          float inside = step(0.16, vUv.x) * step(vUv.x, 0.84) * step(0.16, vUv.y) * step(vUv.y, 0.84);
          col = mix(col, vec3(0.95, 0.97, 1.0), glyph.a * inside * 0.96);
        }

        // Crisp top-right status dot (noncompliant, broad target, CA block, exclusion)
        float signalMask = 0.0;
        if (hasSignal > 0.5) {
          float sDist = length(p - vec2(0.56, 0.56));
          float sHalo = 1.0 - smoothstep(0.20, 0.25, sDist);
          float sCore = 1.0 - smoothstep(0.13, 0.18, sDist);
          col = mix(col, vec3(0.03, 0.05, 0.10), sHalo);
          col = mix(col, vSignalColor, sCore);
          signalMask = sHalo;
        }

        float totalAlpha = max(cardMask, max(ringMask * 0.92, signalMask));
        if (totalAlpha < 0.02) discard;

        vec3 finalRgb = mix(col, ringColor, ringMask * (1.0 - cardMask));
        gl_FragColor = vec4(finalRgb, totalAlpha * vOpacity);
      }
    `,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderLayers.nodes;

  return {
    glyphIndexAttr,
    glyphIndices,
    mesh,
    opacities,
    opacityAttr,
    scaleAttr,
    scales,
    stateAttr,
    states,
  };
}

function buildMediaBatch(maxNodes: number) {
  const capacity = Math.max(1, Math.min(maxMediaSlots, maxNodes));
  const centers = new Float32Array(capacity * 3);
  const scales = new Float32Array(capacity);
  const slots = new Float32Array(capacity);
  const opacities = new Float32Array(capacity);

  let canvas: HTMLCanvasElement | undefined;
  let context: CanvasRenderingContext2D | null = null;
  let texture: THREE.CanvasTexture | undefined;

  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = mediaGridSize * mediaCellPx;
    canvas.height = mediaGridSize * mediaCellPx;
    context = canvas.getContext('2d');
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
  }

  const geometry = new THREE.PlaneGeometry(1, 1);
  const centerAttr = new THREE.InstancedBufferAttribute(centers, 3);
  centerAttr.setUsage(THREE.DynamicDrawUsage);
  const scaleAttr = new THREE.InstancedBufferAttribute(scales, 1);
  scaleAttr.setUsage(THREE.DynamicDrawUsage);
  const slotAttr = new THREE.InstancedBufferAttribute(slots, 1);
  slotAttr.setUsage(THREE.DynamicDrawUsage);
  const opacityAttr = new THREE.InstancedBufferAttribute(opacities, 1);
  opacityAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('aCenter', centerAttr);
  geometry.setAttribute('aScale', scaleAttr);
  geometry.setAttribute('aSlot', slotAttr);
  geometry.setAttribute('aOpacity', opacityAttr);

  const material = new THREE.ShaderMaterial({
    blending: THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    uniforms: {
      uMediaAtlas: { value: texture ?? makeFallbackTexture() },
    },
    vertexShader: `
      attribute vec3 aCenter;
      attribute float aScale;
      attribute float aSlot;
      attribute float aOpacity;

      varying vec2 vUv;
      varying float vSlot;
      varying float vOpacity;

      void main() {
        vUv = uv;
        vSlot = aSlot;
        vOpacity = aOpacity;

        vec4 mvCenter = modelViewMatrix * vec4(aCenter, 1.0);
        mvCenter.xy += position.xy * (aScale * 0.78);
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMediaAtlas;
      varying vec2 vUv;
      varying float vSlot;
      varying float vOpacity;

      void main() {
        if (vOpacity < 0.02) discard;
        float idx = floor(vSlot + 0.5);
        float col = mod(idx, 8.0);
        float row = floor(idx / 8.0);
        vec2 atlasUv = vec2((col + vUv.x) / 8.0, (7.0 - row + vUv.y) / 8.0);
        vec4 tex = texture2D(uMediaAtlas, atlasUv);
        if (tex.a < 0.05) discard;
        gl_FragColor = vec4(tex.rgb, tex.a * vOpacity);
      }
    `,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = renderLayers.nodes + 2;

  return {
    centerAttr,
    centers,
    context,
    mesh,
    opacities,
    opacityAttr,
    scaleAttr,
    scales,
    slotAttr,
    slots,
    texture,
  };
}

export function createEdgeCurve(source: THREE.Vector3, target: THREE.Vector3, id: string): THREE.QuadraticBezierCurve3 {
  const distance = source.distanceTo(target);
  const midpoint = new THREE.Vector3().addVectors(source, target).multiplyScalar(0.5);
  const side = new THREE.Vector3(target.z - source.z, 0, source.x - target.x);
  if (side.lengthSq() > 0) {
    side.normalize().multiplyScalar((((stableHash(id) % 200) - 100) / 100) * Math.min(34, distance * 0.075));
  }
  midpoint.y += Math.min(76, Math.max(10, distance * 0.13));
  midpoint.add(side);
  return new THREE.QuadraticBezierCurve3(source.clone(), midpoint, target.clone());
}

function getNodeIconAtlas(): THREE.Texture {
  if (cachedIconAtlas) {
    return cachedIconAtlas;
  }

  if (typeof document === 'undefined') {
    cachedIconAtlas = makeFallbackTexture();
    return cachedIconAtlas;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 1024, 1024);
    for (let i = 0; i < iconKindOrder.length; i += 1) {
      const col = i % 4;
      const row = Math.floor(i / 4);
      ctx.save();
      ctx.translate(col * 256, row * 256);
      drawNodeGlyph(ctx, iconKindOrder[i]);
      ctx.restore();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  cachedIconAtlas = texture;
  return texture;
}

function getEdgeGlyphAtlas(): THREE.Texture {
  if (cachedEdgeGlyphAtlas) {
    return cachedEdgeGlyphAtlas;
  }

  if (typeof document === 'undefined') {
    cachedEdgeGlyphAtlas = makeFallbackTexture();
    return cachedEdgeGlyphAtlas;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 128);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawCell = (cellIndex: number, fn: () => void) => {
      const col = cellIndex % 8;
      const row = Math.floor(cellIndex / 8);
      ctx.save();
      ctx.translate(col * 64, row * 64);
      fn();
      ctx.restore();
    };

    // 0: excludeSlash (⊘)
    drawCell(0, () => {
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(32, 32, 18, 0, Math.PI * 2);
      ctx.moveTo(19, 45);
      ctx.lineTo(45, 19);
      ctx.stroke();
    });

    // 1: blockCross (✕)
    drawCell(1, () => {
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(18, 18);
      ctx.lineTo(46, 46);
      ctx.moveTo(46, 18);
      ctx.lineTo(18, 46);
      ctx.stroke();
    });

    // 2: reportOnlyDiamond (◆ with !)
    drawCell(2, () => {
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(32, 10);
      ctx.lineTo(54, 32);
      ctx.lineTo(32, 54);
      ctx.lineTo(10, 32);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(32, 22);
      ctx.lineTo(32, 35);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(32, 43, 3, 0, Math.PI * 2);
      ctx.fill();
    });

    // 3: grantCheck (✓)
    drawCell(3, () => {
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(16, 33);
      ctx.lineTo(27, 45);
      ctx.lineTo(49, 19);
      ctx.stroke();
    });

    // 4: filterInclude (+)
    drawCell(4, () => {
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(32, 16);
      ctx.lineTo(32, 48);
      ctx.moveTo(16, 32);
      ctx.lineTo(48, 32);
      ctx.stroke();
    });

    // 5: filterExclude (−)
    drawCell(5, () => {
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(16, 32);
      ctx.lineTo(48, 32);
      ctx.stroke();
    });

    // 6: scopeTick (◈)
    drawCell(6, () => {
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(32, 14);
      ctx.lineTo(50, 32);
      ctx.lineTo(32, 50);
      ctx.lineTo(14, 32);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(32, 32, 5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  cachedEdgeGlyphAtlas = texture;
  return texture;
}

function makeFallbackTexture(): THREE.DataTexture {
  const data = new Uint8Array([255, 255, 255, 0]);
  const texture = new THREE.DataTexture(data, 1, 1);
  texture.needsUpdate = true;
  return texture;
}
