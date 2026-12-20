import * as THREE from 'three';
import type {
  TenantEdge,
  TenantGraph,
  TenantNode,
  TenantNodeType,
  TenantRelationshipType,
} from '../../models/tenantGraph';
import { edgeColors, metadataText, stableHash } from '../../utils/graphUtils';
import { policyNodeTypes } from '../../utils/typePresentation';

export type EdgePattern =
  | 'dotDash'
  | 'dotted'
  | 'doubleRail'
  | 'longDash'
  | 'mediumDash'
  | 'shortDash'
  | 'solid';

export type EdgeGlyph =
  | 'arrow'
  | 'blockCross'
  | 'excludeSlash'
  | 'filterExclude'
  | 'filterInclude'
  | 'grantCheck'
  | 'none'
  | 'openChevron'
  | 'reportOnlyDiamond'
  | 'scopeTick';

export type EdgeArrowStyle = 'doubleChevron' | 'filled' | 'hollow' | 'none' | 'openChevron';

export type EdgeVisual = {
  activeOpacity: number;
  animated?: boolean;
  arrowStyle: EdgeArrowStyle;
  color: string;
  dashSize?: number;
  dimOpacity: number;
  doubleLine?: boolean;
  gapSize?: number;
  glyph: EdgeGlyph;
  opacity: number;
  pattern: EdgePattern;
  semanticKey: string;
  width: number;
};

const graphPolicyNodeTypes = new Set<TenantNodeType>(policyNodeTypes);

export function buildRelationshipDistances(graph: TenantGraph, selectedNodeId: string | undefined): Map<string, number> {
  const distances = new Map<string, number>();
  if (!selectedNodeId || !graph.nodes.some((node) => node.id === selectedNodeId)) {
    return distances;
  }

  distances.set(selectedNodeId, 0);
  let frontier = new Set([selectedNodeId]);

  for (let depth = 1; depth <= 2; depth += 1) {
    const next = new Set<string>();
    for (const edge of graph.edges) {
      if (frontier.has(edge.source) && !distances.has(edge.target)) {
        distances.set(edge.target, depth);
        next.add(edge.target);
      }
      if (frontier.has(edge.target) && !distances.has(edge.source)) {
        distances.set(edge.source, depth);
        next.add(edge.source);
      }
    }
    frontier = next;
  }

  return distances;
}

export function nodeRelevanceOpacity(distance: number | undefined, hasRelationshipFocus: boolean): number {
  if (!hasRelationshipFocus) {
    return 1;
  }

  switch (distance) {
    case 0:
      return 1;
    case 1:
      return 0.95;
    case 2:
      return 0.45;
    default:
      return 0.14;
  }
}

export function nodeDisplayOpacity(relevanceOpacity: number, prominent: boolean): number {
  const maximum = prominent ? 1 : 0.97;
  return Math.min(maximum, relevanceOpacity);
}

export function edgeRelevanceOpacity(
  edge: TenantEdge,
  distances: Map<string, number>,
  hasRelationshipFocus: boolean,
): number {
  if (!hasRelationshipFocus) {
    return 1;
  }

  const sourceDistance = distances.get(edge.source);
  const targetDistance = distances.get(edge.target);
  const maxDistance = Math.max(sourceDistance ?? 99, targetDistance ?? 99);

  if (maxDistance <= 1) {
    return 1;
  }
  if (maxDistance === 2) {
    return 0.42;
  }
  return 0.08;
}

export function labelPriority(
  selected: boolean,
  central: boolean,
  relationshipDistance: number | undefined,
  options?: { degree?: number; inActivePath?: boolean; isBroadTarget?: boolean },
): number {
  if (selected) {
    return 100;
  }
  if (options?.inActivePath) {
    return 95;
  }
  if (relationshipDistance === 0) {
    return 96;
  }
  if (central) {
    return 88;
  }
  if (relationshipDistance === 1) {
    return 76;
  }
  if (options?.isBroadTarget) {
    return 72;
  }
  const degreeBoost = options?.degree ? Math.min(26, options.degree * 2) : 0;
  if (relationshipDistance === 2) {
    return 44 + Math.min(18, degreeBoost);
  }
  return 16 + degreeBoost;
}

export function edgeSemanticKey(edgeOrType: Pick<TenantEdge, 'label' | 'metadata' | 'type'> | TenantRelationshipType): string {
  if (typeof edgeOrType === 'string') {
    if (edgeOrType === 'target') {
      return 'target:include';
    }
    if (edgeOrType === 'filteredBy') {
      return 'filteredBy:include';
    }
    if (edgeOrType === 'evaluatedPolicy') {
      return 'evaluatedPolicy:notApplied';
    }
    return edgeOrType;
  }

  const type = edgeOrType.type;
  if (type === 'target') {
    const mode = String(edgeOrType.metadata?.targetMode ?? '').toLowerCase();
    const label = (edgeOrType.label ?? '').toLowerCase();
    return mode === 'exclude' || label.includes('exclude') ? 'target:exclude' : 'target:include';
  }

  if (type === 'filteredBy') {
    const mode = String(edgeOrType.metadata?.filterMode ?? '').toLowerCase();
    const label = (edgeOrType.label ?? '').toLowerCase();
    return mode === 'exclude' || label.includes('exclude') ? 'filteredBy:exclude' : 'filteredBy:include';
  }

  if (type === 'evaluatedPolicy') {
    const outcome = String(edgeOrType.metadata?.caOutcome ?? '').toLowerCase();
    const result = String(edgeOrType.metadata?.caResult ?? '').toLowerCase();
    const label = (edgeOrType.label ?? '').toLowerCase();
    if (
      outcome === 'reportonlyfailure' ||
      result.includes('reportonlyfailure') ||
      result.includes('reportonlyinterrupted') ||
      label.includes('block')
    ) {
      return 'evaluatedPolicy:reportOnlyFailure';
    }
    return 'evaluatedPolicy:notApplied';
  }

  return type;
}

export function edgeVisual(
  edgeOrType: Pick<TenantEdge, 'label' | 'metadata' | 'type'> | TenantRelationshipType,
): EdgeVisual {
  const semanticKey = edgeSemanticKey(edgeOrType);
  const type: TenantRelationshipType = typeof edgeOrType === 'string' ? edgeOrType : edgeOrType.type;

  switch (semanticKey) {
    case 'target:include':
      return {
        activeOpacity: 1,
        arrowStyle: 'filled',
        color: '#fb923c',
        dimOpacity: 0.08,
        glyph: 'arrow',
        opacity: 0.78,
        pattern: 'solid',
        semanticKey,
        width: 2.0,
      };
    case 'target:exclude':
      return {
        activeOpacity: 1,
        arrowStyle: 'hollow',
        color: '#f43f5e',
        dashSize: 5.5,
        dimOpacity: 0.1,
        gapSize: 3.8,
        glyph: 'excludeSlash',
        opacity: 0.88,
        pattern: 'shortDash',
        semanticKey,
        width: 2.2,
      };
    case 'filteredBy:include':
      return {
        activeOpacity: 0.98,
        arrowStyle: 'filled',
        color: '#e879f9',
        dashSize: 1.4,
        dimOpacity: 0.07,
        gapSize: 4.4,
        glyph: 'filterInclude',
        opacity: 0.74,
        pattern: 'dotDash',
        semanticKey,
        width: 1.75,
      };
    case 'filteredBy:exclude':
      return {
        activeOpacity: 0.98,
        arrowStyle: 'hollow',
        color: '#f472b6',
        dashSize: 1.8,
        dimOpacity: 0.08,
        gapSize: 4.0,
        glyph: 'filterExclude',
        opacity: 0.82,
        pattern: 'dotted',
        semanticKey,
        width: 1.75,
      };
    case 'blockedBy':
      return {
        activeOpacity: 1,
        arrowStyle: 'doubleChevron',
        color: '#ef4444',
        dimOpacity: 0.12,
        glyph: 'blockCross',
        opacity: 0.94,
        pattern: 'solid',
        semanticKey,
        width: 3.0,
      };
    case 'evaluatedPolicy:reportOnlyFailure':
      return {
        activeOpacity: 1,
        arrowStyle: 'openChevron',
        color: '#f59e0b',
        dashSize: 7.5,
        dimOpacity: 0.09,
        gapSize: 4.0,
        glyph: 'reportOnlyDiamond',
        opacity: 0.86,
        pattern: 'shortDash',
        semanticKey,
        width: 2.4,
      };
    case 'evaluatedPolicy:notApplied':
      return {
        activeOpacity: 0.85,
        arrowStyle: 'hollow',
        color: '#94a3b8',
        dashSize: 1.5,
        dimOpacity: 0.06,
        gapSize: 5.0,
        glyph: 'none',
        opacity: 0.56,
        pattern: 'dotted',
        semanticKey,
        width: 1.25,
      };
    case 'grantedBy':
      return {
        activeOpacity: 1,
        arrowStyle: 'filled',
        color: '#10b981',
        dimOpacity: 0.09,
        glyph: 'grantCheck',
        opacity: 0.88,
        pattern: 'solid',
        semanticKey,
        width: 2.4,
      };
    case 'assignment':
      return {
        activeOpacity: 1,
        arrowStyle: 'filled',
        color: '#f97316',
        dimOpacity: 0.08,
        glyph: 'none',
        opacity: 0.74,
        pattern: 'solid',
        semanticKey,
        width: 1.85,
      };
    case 'primaryUser':
      return {
        activeOpacity: 0.98,
        arrowStyle: 'filled',
        color: '#fbbf24',
        dimOpacity: 0.08,
        doubleLine: true,
        glyph: 'none',
        opacity: 0.72,
        pattern: 'doubleRail',
        semanticKey,
        width: 1.4,
      };
    case 'member':
    case 'memberOf':
      return {
        activeOpacity: 0.94,
        arrowStyle: 'openChevron',
        color: '#34d399',
        dashSize: 8.4,
        dimOpacity: 0.07,
        gapSize: 5.8,
        glyph: 'openChevron',
        opacity: 0.62,
        pattern: 'mediumDash',
        semanticKey,
        width: 1.5,
      };
    case 'detectedApp':
      return {
        activeOpacity: 0.9,
        animated: true,
        arrowStyle: 'openChevron',
        color: '#fb7185',
        dashSize: 1.6,
        dimOpacity: 0.06,
        gapSize: 5.4,
        glyph: 'none',
        opacity: 0.54,
        pattern: 'dotted',
        semanticKey,
        width: 1.35,
      };
    case 'scopeTag':
      return {
        activeOpacity: 0.9,
        arrowStyle: 'none',
        color: '#fde047',
        dashSize: 12.0,
        dimOpacity: 0.06,
        gapSize: 6.0,
        glyph: 'scopeTick',
        opacity: 0.42,
        pattern: 'longDash',
        semanticKey,
        width: 1.25,
      };
    case 'signedIn':
      return {
        activeOpacity: 0.96,
        arrowStyle: 'openChevron',
        color: '#38bdf8',
        dimOpacity: 0.08,
        glyph: 'none',
        opacity: 0.8,
        pattern: 'solid',
        semanticKey,
        width: 2.1,
      };
    case 'accessed':
      return {
        activeOpacity: 0.96,
        arrowStyle: 'filled',
        color: '#60a5fa',
        dashSize: 10.0,
        dimOpacity: 0.08,
        gapSize: 4.5,
        glyph: 'arrow',
        opacity: 0.82,
        pattern: 'longDash',
        semanticKey,
        width: 2.1,
      };
    default:
      return {
        activeOpacity: 0.86,
        arrowStyle: 'filled',
        color: edgeColors[type] ?? '#64748b',
        dimOpacity: 0.06,
        glyph: 'none',
        opacity: 0.52,
        pattern: 'solid',
        semanticKey,
        width: 1.5,
      };
  }
}

export function directionEndpoints(
  edge: TenantEdge,
  source: THREE.Vector3,
  target: THREE.Vector3,
  sourceNode?: TenantNode,
  targetNode?: TenantNode,
): { source: THREE.Vector3; target: THREE.Vector3 } | undefined {
  if (edge.type === 'scopeTag') {
    return undefined;
  }

  if (edge.type === 'primaryUser') {
    if (sourceNode?.type === 'user' && targetNode?.type === 'device') {
      return { source, target };
    }
    if (sourceNode?.type === 'device' && targetNode?.type === 'user') {
      return { source: target, target: source };
    }
    return { source, target };
  }

  if (sourceNode?.type === 'group' && targetNode?.type === 'app') {
    return { source, target };
  }
  if (sourceNode?.type === 'app' && targetNode?.type === 'group') {
    return { source: target, target: source };
  }

  if (isPolicyType(sourceNode?.type) && targetNode?.type === 'appAssignment') {
    return { source, target };
  }
  if (sourceNode?.type === 'appAssignment' && isPolicyType(targetNode?.type)) {
    return { source: target, target: source };
  }

  if (
    [
      'accessed',
      'assignment',
      'blockedBy',
      'detectedApp',
      'evaluatedPolicy',
      'filteredBy',
      'grantedBy',
      'member',
      'memberOf',
      'signedIn',
      'target',
    ].includes(edge.type)
  ) {
    return { source, target };
  }

  return undefined;
}

export function edgeOffsetVector(source: THREE.Vector3, target: THREE.Vector3, amount: number): THREE.Vector3 {
  const offset = new THREE.Vector3(-(target.y - source.y), target.x - source.x, 0);
  if (offset.lengthSq() === 0) {
    return new THREE.Vector3(0, amount, 0);
  }
  return offset.normalize().multiplyScalar(amount);
}

export function edgeLabelPosition(source: THREE.Vector3, target: THREE.Vector3, id: string): THREE.Vector3 {
  const midpoint = new THREE.Vector3().addVectors(source, target).multiplyScalar(0.5);
  const offset = edgeOffsetVector(source, target, 10 + (stableHash(id) % 8));
  midpoint.add(offset);
  midpoint.z += 2;
  return midpoint;
}

export function nodeSignalColor(node: TenantNode): string | undefined {
  const label = node.label.toLowerCase();
  const compliance = metadataText(node, 'compliance')?.toLowerCase();
  const intent = metadataText(node, 'intent')?.toLowerCase();
  const targetMode = metadataText(node, 'targetMode')?.toLowerCase();

  if (targetMode === 'exclude') {
    return '#f43f5e';
  }
  if (node.type === 'signInEvent') {
    const result = metadataText(node, 'result')?.toLowerCase();
    const ca = metadataText(node, 'ca')?.toLowerCase();
    if (result === 'failure' || ca?.includes('block')) {
      return '#ef4444';
    }
    if (ca?.includes('report-only')) {
      return '#f59e0b';
    }
    if (result === 'success') {
      return '#10b981';
    }
  }
  if (node.type === 'conditionalAccessPolicy') {
    const outcome = metadataText(node, 'caOutcome')?.toLowerCase();
    const result = (metadataText(node, 'result') ?? node.subtitle ?? '').toLowerCase();
    if (outcome === 'blocked' || result === 'failure') {
      return '#ef4444';
    }
    if (outcome === 'reportonlyfailure' || result.includes('reportonlyfailure') || result.includes('reportonlyinterrupted')) {
      return '#f59e0b';
    }
    if (outcome === 'granted' || result === 'success') {
      return '#10b981';
    }
  }
  if (label === 'all users' || label === 'all devices' || node.metadata?.virtual === true) {
    return '#fbbf24';
  }
  if (node.type === 'directoryRole') {
    return '#f59e0b';
  }
  if (node.type === 'assignmentFilter' || node.type === 'scopeTag') {
    return '#e879f9';
  }
  if (compliance?.includes('noncompliant')) {
    return '#ef4444';
  }
  if (intent?.includes('required') || intent?.includes('uninstall')) {
    return '#fbbf24';
  }

  return undefined;
}

function isPolicyType(type: TenantNodeType | undefined): boolean {
  return Boolean(type && graphPolicyNodeTypes.has(type));
}
