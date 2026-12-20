import * as THREE from 'three';
import type { TenantGraph, TenantNode } from '../../models/tenantGraph';
import { isVirtualTenantGroup, metadataText, stableHash } from '../../utils/graphUtils';
import { iconColor } from './nodeIcons';

export type GraphLabelData = {
  direct: boolean;
  nodeId: string;
  priority: number;
  relationshipDistance?: number;
  selected: boolean;
};

export type GraphLabelBox = {
  faded: boolean;
  height: number;
  nodeId: string;
  opacity: number;
  width: number;
  x: number;
  y: number;
};

export type LabelPlacementSlot = 'above' | 'below' | 'left' | 'right';

export type PositionedGraphLabel = GraphLabelBox & {
  accentColor: string;
  anchorX: number;
  anchorY: number;
  badge?: string;
  badgeTone?: 'danger' | 'info' | 'success' | 'warning';
  hovered: boolean;
  nodeType: TenantNode['type'];
  priority: number;
  selected: boolean;
  slot: LabelPlacementSlot;
  subtitle?: string;
  text: string;
};

export type GraphLabelTelemetry = {
  fadedLabelCount: number;
  labelBoxes: GraphLabelBox[];
  totalLabelCount: number;
  visibleLabelCount: number;
};

export type ComputeVisibleLabelsOptions = {
  camera: THREE.Camera;
  cameraDistance: number;
  centralNodeId?: string;
  degrees?: ReadonlyMap<string, number>;
  focusedZoneNodeIds?: ReadonlySet<string>;
  graph: TenantGraph;
  hoverNodeId?: string;
  positions: ReadonlyMap<string, THREE.Vector3>;
  relationshipDistances?: ReadonlyMap<string, number>;
  selectedNodeId?: string;
  viewportHeight: number;
  viewportWidth: number;
};

export type ComputedLabelLayout = {
  labels: PositionedGraphLabel[];
  telemetry: GraphLabelTelemetry;
};

const labelCollisionPadding = 4;
const viewportEdgeMargin = 6;

export function computeNodeDegrees(graph: TenantGraph): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const edge of graph.edges) {
    degrees.set(edge.source, (degrees.get(edge.source) ?? 0) + 1);
    degrees.set(edge.target, (degrees.get(edge.target) ?? 0) + 1);
  }
  return degrees;
}

export function computeVisibleLabels(
  options: ComputeVisibleLabelsOptions,
  scratchVector = new THREE.Vector3(),
): ComputedLabelLayout {
  const {
    camera,
    cameraDistance,
    centralNodeId,
    focusedZoneNodeIds,
    graph,
    hoverNodeId,
    positions,
    relationshipDistances,
    selectedNodeId,
    viewportHeight,
    viewportWidth,
  } = options;

  if (graph.nodes.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return {
      labels: [],
      telemetry: {
        fadedLabelCount: 0,
        labelBoxes: [],
        totalLabelCount: graph.nodes.length,
        visibleLabelCount: 0,
      },
    };
  }

  const degrees = options.degrees ?? computeNodeDegrees(graph);
  const hasZoneFocus = Boolean(focusedZoneNodeIds && focusedZoneNodeIds.size > 0);
  const hasRelationshipFocus = Boolean(selectedNodeId && relationshipDistances && relationshipDistances.size > 0);
  const maxVisibleLabels = adaptiveLabelBudget(viewportWidth, viewportHeight, cameraDistance);
  const showDetailSubtitles = cameraDistance < 190;

  type Candidate = {
    accentColor: string;
    anchorX: number;
    anchorY: number;
    badge?: string;
    badgeTone?: 'danger' | 'info' | 'success' | 'warning';
    height: number;
    hovered: boolean;
    node: TenantNode;
    opacity: number;
    priority: number;
    radiusPx: number;
    selected: boolean;
    subtitle?: string;
    text: string;
    width: number;
  };

  const candidates: Candidate[] = [];
  const halfHeight = viewportHeight / 2;
  const fovRad =
    camera instanceof THREE.PerspectiveCamera
      ? THREE.MathUtils.degToRad(camera.fov || 48)
      : Math.PI / 4;
  const focalPx = halfHeight / Math.tan(fovRad / 2);

  for (const node of graph.nodes) {
    const position = positions.get(node.id);
    if (!position) {
      continue;
    }

    const projected = scratchVector.copy(position).project(camera);
    // Strict frustum culling: off-screen or behind-camera nodes never consume budget
    if (projected.z < -1 || projected.z > 1) {
      continue;
    }

    const anchorX = ((projected.x + 1) / 2) * viewportWidth;
    const anchorY = ((-projected.y + 1) / 2) * viewportHeight;
    if (
      anchorX < -24 ||
      anchorX > viewportWidth + 24 ||
      anchorY < -24 ||
      anchorY > viewportHeight + 24
    ) {
      continue;
    }

    const selected = node.id === selectedNodeId;
    const hovered = node.id === hoverNodeId;
    const central = node.id === centralNodeId;
    const distance = relationshipDistances?.get(node.id);
    const inFocusedZone = !hasZoneFocus || Boolean(focusedZoneNodeIds?.has(node.id));
    const degree = degrees.get(node.id) ?? 0;
    const statusBadge = labelStatusBadge(node);
    const priority = computeLabelPriority({
      central,
      degree,
      distance,
      hovered,
      inFocusedZone,
      node,
      selected,
      statusBadge,
    });

    const text = shortenLabel(node.label, selected || hovered ? 30 : 22);
    const subtitle =
      (selected || hovered || (showDetailSubtitles && distance === 1)) && node.subtitle
        ? shortenLabel(node.subtitle, 26)
        : undefined;
    const badgeText = statusBadge?.label;
    const width = estimateLabelWidth(text, badgeText, subtitle, selected || hovered);
    const height = subtitle ? 34 : selected || hovered ? 24 : 21;

    const worldToCamDist = Math.max(12, camera.position.distanceTo(position));
    const worldRadius = selected ? 17 : central ? 15 : 11;
    const radiusPx =
      camera instanceof THREE.PerspectiveCamera
        ? clamp((worldRadius * focalPx) / worldToCamDist, 7, 26)
        : clamp(worldRadius * (camera instanceof THREE.OrthographicCamera ? camera.zoom : 1), 7, 26);

    const dimmed =
      !selected &&
      !hovered &&
      ((hasRelationshipFocus && (distance === undefined || distance > 2)) || !inFocusedZone);

    candidates.push({
      accentColor: iconColor(node),
      anchorX,
      anchorY,
      badge: badgeText,
      badgeTone: statusBadge?.tone,
      height,
      hovered,
      node,
      opacity: selected || hovered ? 1 : dimmed ? 0.65 : 0.94,
      priority,
      radiusPx,
      selected,
      subtitle,
      text,
      width,
    });
  }

  candidates.sort(
    (first, second) =>
      second.priority - first.priority ||
      first.node.id.localeCompare(second.node.id),
  );

  const acceptedBoxes: Array<{ height: number; width: number; x: number; y: number }> = [];
  const acceptedLabels: PositionedGraphLabel[] = [];
  const labelBoxes: GraphLabelBox[] = [];

  for (const candidate of candidates) {
    const pinned = candidate.selected || candidate.hovered;
    if (!pinned && acceptedLabels.length >= maxVisibleLabels) {
      break;
    }

    const placement = findNonOverlappingSlot(
      candidate.anchorX,
      candidate.anchorY,
      candidate.radiusPx,
      candidate.width,
      candidate.height,
      viewportWidth,
      viewportHeight,
      acceptedBoxes,
    );

    if (!placement) {
      continue;
    }

    const paddedBox = {
      height: placement.height + labelCollisionPadding,
      width: placement.width + labelCollisionPadding,
      x: placement.x - labelCollisionPadding / 2,
      y: placement.y - labelCollisionPadding / 2,
    };
    acceptedBoxes.push(paddedBox);

    const exactBox: GraphLabelBox = {
      faded: false,
      height: placement.height,
      nodeId: candidate.node.id,
      opacity: candidate.opacity,
      width: placement.width,
      x: Math.round(placement.x * 10) / 10,
      y: Math.round(placement.y * 10) / 10,
    };
    labelBoxes.push(exactBox);

    acceptedLabels.push({
      ...exactBox,
      accentColor: candidate.accentColor,
      anchorX: candidate.anchorX,
      anchorY: candidate.anchorY,
      badge: candidate.badge,
      badgeTone: candidate.badgeTone,
      hovered: candidate.hovered,
      nodeType: candidate.node.type,
      priority: candidate.priority,
      selected: candidate.selected,
      slot: placement.slot,
      subtitle: candidate.subtitle,
      text: candidate.text,
    });
  }

  return {
    labels: acceptedLabels,
    telemetry: {
      fadedLabelCount: 0,
      labelBoxes,
      totalLabelCount: graph.nodes.length,
      visibleLabelCount: acceptedLabels.length,
    },
  };
}

export function adaptiveLabelBudget(
  viewportWidth: number,
  viewportHeight: number,
  cameraDistance: number,
): number {
  const area = Math.max(1, viewportWidth * viewportHeight);
  const baseBudget = clamp(Math.floor(area / 14500), 12, 64);
  if (cameraDistance < 160) {
    return clamp(Math.round(baseBudget * 1.5), 18, 84);
  }
  if (cameraDistance < 280) {
    return clamp(Math.round(baseBudget * 1.2), 14, 72);
  }
  return baseBudget;
}

export function boxesOverlap(
  first: { height: number; width: number; x: number; y: number },
  second: { height: number; width: number; x: number; y: number },
): boolean {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  );
}

function findNonOverlappingSlot(
  anchorX: number,
  anchorY: number,
  radiusPx: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  acceptedBoxes: ReadonlyArray<{ height: number; width: number; x: number; y: number }>,
): { height: number; slot: LabelPlacementSlot; width: number; x: number; y: number } | undefined {
  const gap = 5;
  const slots: Array<{ slot: LabelPlacementSlot; x: number; y: number }> = [
    { slot: 'below', x: anchorX - width / 2, y: anchorY + radiusPx + gap },
    { slot: 'above', x: anchorX - width / 2, y: anchorY - radiusPx - gap - height },
    { slot: 'right', x: anchorX + radiusPx + gap + 2, y: anchorY - height / 2 },
    { slot: 'left', x: anchorX - radiusPx - gap - 2 - width, y: anchorY - height / 2 },
  ];

  for (const candidate of slots) {
    const x = clamp(candidate.x, viewportEdgeMargin, Math.max(viewportEdgeMargin, viewportWidth - width - viewportEdgeMargin));
    const y = clamp(candidate.y, viewportEdgeMargin, Math.max(viewportEdgeMargin, viewportHeight - height - viewportEdgeMargin));
    const box = { height, width, x, y };
    if (!acceptedBoxes.some((existing) => boxesOverlap(existing, box))) {
      return { ...box, slot: candidate.slot };
    }
  }

  return undefined;
}

function computeLabelPriority(input: {
  central: boolean;
  degree: number;
  distance?: number;
  hovered: boolean;
  inFocusedZone: boolean;
  node: TenantNode;
  selected: boolean;
  statusBadge?: { label: string; tone: 'danger' | 'info' | 'success' | 'warning' };
}): number {
  if (input.selected) {
    return 1000;
  }
  if (input.hovered) {
    return 950;
  }

  let score = 120;

  if (input.central) {
    score = Math.max(score, 840);
  }
  if (input.distance === 1) {
    score = Math.max(score, 780);
  } else if (input.distance === 2) {
    score = Math.max(score, 360);
  }

  if (input.node.type === 'signInEvent' || input.node.type === 'conditionalAccessPolicy') {
    score = Math.max(score, 820);
  }
  if (input.statusBadge?.tone === 'danger') {
    score = Math.max(score, 760);
  } else if (input.statusBadge?.tone === 'warning' || isVirtualTenantGroup(input.node)) {
    score = Math.max(score, 710);
  }

  // High-degree hubs receive strong overview visibility so dense tenants stay legible
  const hubScore = 380 + Math.min(280, input.degree * 16);
  if (input.degree >= 2) {
    score = Math.max(score, hubScore);
  }

  if (!input.inFocusedZone) {
    score -= 300;
  }

  return score + (stableHash(input.node.id) % 17);
}

function labelStatusBadge(
  node: TenantNode,
): { label: string; tone: 'danger' | 'info' | 'success' | 'warning' } | undefined {
  const compliance = metadataText(node, 'compliance')?.toLowerCase();
  if (compliance?.includes('noncompliant')) {
    return { label: 'Noncompliant', tone: 'danger' };
  }

  if (metadataText(node, 'targetMode')?.toLowerCase() === 'exclude') {
    return { label: 'Exclude', tone: 'danger' };
  }

  if (node.type === 'signInEvent') {
    const result = metadataText(node, 'result')?.toLowerCase();
    if (result === 'failure') {
      return { label: 'Blocked', tone: 'danger' };
    }
    if (result === 'success') {
      return { label: 'Allowed', tone: 'success' };
    }
  }

  if (node.type === 'conditionalAccessPolicy') {
    const outcome = metadataText(node, 'caOutcome')?.toLowerCase();
    if (outcome === 'blocked') {
      return { label: 'Block', tone: 'danger' };
    }
    if (outcome === 'reportonlyfailure') {
      return { label: 'Report-only', tone: 'warning' };
    }
  }

  if (isVirtualTenantGroup(node)) {
    return { label: 'Broad', tone: 'warning' };
  }

  return undefined;
}

function estimateLabelWidth(
  text: string,
  badge: string | undefined,
  subtitle: string | undefined,
  prominent: boolean,
): number {
  const charWidth = prominent ? 6.9 : 6.4;
  const badgeWidth = badge ? Math.ceil(badge.length * 5.6) + 16 : 0;
  const titleWidth = Math.ceil(text.length * charWidth) + 20 + badgeWidth;
  const subtitleWidth = subtitle ? Math.ceil(subtitle.length * 5.6) + 20 : 0;
  return clamp(Math.max(titleWidth, subtitleWidth), 56, prominent ? 216 : 178);
}

function shortenLabel(value: string, maxChars: number): string {
  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
