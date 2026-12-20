import type { SimulationNodeDatum } from 'd3-force';
import type {
  TenantEdge,
  TenantGraph,
  TenantNode,
  TenantNodeType,
  TenantRelationshipType,
} from '../../models/tenantGraph';
import { isVirtualTenantGroup, metadataText, relationshipLabel } from '../../utils/graphUtils';
import { nodeColors } from '../../utils/typePresentation';
import { edgeSemanticKey } from './graphVisualPolicy';

function sameMetadataRecord(
  a?: Record<string, string | number | boolean | null | undefined>,
  b?: Record<string, string | number | boolean | null | undefined>,
): boolean {
  if (a === b) {
    return true;
  }
  const aKeys = a ? Object.keys(a) : [];
  const bKeys = b ? Object.keys(b) : [];
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  for (const key of aKeys) {
    if (a?.[key] !== b?.[key]) {
      return false;
    }
  }
  return true;
}

function hasNodeVisualChange(prev: TenantNode, next: TenantNode): boolean {
  if (prev === next) {
    return false;
  }
  return (
    prev.label !== next.label ||
    prev.type !== next.type ||
    prev.subtitle !== next.subtitle ||
    prev.iconDataUrl !== next.iconDataUrl ||
    !sameMetadataRecord(prev.metadata, next.metadata)
  );
}

function hasEdgeVisualChange(prev: TenantEdge, next: TenantEdge): boolean {
  if (prev === next) {
    return false;
  }
  return (
    prev.type !== next.type ||
    prev.label !== next.label ||
    prev.source !== next.source ||
    prev.target !== next.target ||
    !sameMetadataRecord(prev.metadata, next.metadata)
  );
}

/** Neighbours of one node-type + semantic relation beyond this count fold into a clickable aggregate pill. */
export const BATCH = 20;
/** Soft ceiling on canvas object count; expansions defer additional nodes into aggregate pills. */
export const NODE_LIMIT = 400;

export type GraphLayoutMode = 'auto' | 'hopRing' | 'causalFlow';

export type NodeKindLabelMeta = {
  color: string;
  plural: string;
  singular: string;
};

export const NODE_KIND_META: Record<TenantNodeType, NodeKindLabelMeta> = {
  app: { color: nodeColors.app, singular: 'App', plural: 'Apps' },
  appAssignment: { color: nodeColors.appAssignment, singular: 'Assignment', plural: 'Assignments' },
  assignmentFilter: { color: nodeColors.assignmentFilter, singular: 'Filter', plural: 'Filters' },
  cloudApp: { color: nodeColors.cloudApp, singular: 'Cloud App', plural: 'Cloud Apps' },
  compliancePolicy: { color: nodeColors.compliancePolicy, singular: 'Compliance Policy', plural: 'Compliance Policies' },
  conditionalAccessPolicy: { color: nodeColors.conditionalAccessPolicy, singular: 'CA Policy', plural: 'CA Policies' },
  device: { color: nodeColors.device, singular: 'Device', plural: 'Devices' },
  deviceConfigurationProfile: {
    color: nodeColors.deviceConfigurationProfile,
    singular: 'Device Profile',
    plural: 'Device Profiles',
  },
  directoryRole: { color: nodeColors.directoryRole, singular: 'Role', plural: 'Roles' },
  enrollmentProfile: {
    color: nodeColors.enrollmentProfile,
    singular: 'Enrollment Profile',
    plural: 'Enrollment Profiles',
  },
  group: { color: nodeColors.group, singular: 'Group', plural: 'Groups' },
  networkLocation: { color: nodeColors.networkLocation, singular: 'Location', plural: 'Locations' },
  scopeTag: { color: nodeColors.scopeTag, singular: 'Scope Tag', plural: 'Scope Tags' },
  settingsCatalogPolicy: {
    color: nodeColors.settingsCatalogPolicy,
    singular: 'Settings Policy',
    plural: 'Settings Policies',
  },
  signInEvent: { color: nodeColors.signInEvent, singular: 'Sign-in', plural: 'Sign-ins' },
  user: { color: nodeColors.user, singular: 'User', plural: 'Users' },
};

export type PendingNeighbor = {
  edge: TenantEdge;
  node: TenantNode;
};

interface SvgNodeBase extends SimulationNodeDatum {
  key: string;
  nodeType: TenantNodeType;
  pinned: boolean;
}

export interface SvgObjNode extends SvgNodeBase {
  expanded: boolean;
  node: TenantNode;
  type: 'object';
}

export interface SvgAggNode extends SvgNodeBase {
  edgeType: TenantRelationshipType;
  isExclude: boolean;
  parentKey: string;
  relationLabel: string;
  remaining: PendingNeighbor[];
  semanticKey: string;
  type: 'aggregate';
}

export type SvgGNode = SvgObjNode | SvgAggNode;

export interface SvgGEdge {
  a: string;
  aggregate: boolean;
  b: string;
  edge?: TenantEdge;
  edgeType: TenantRelationshipType;
  key: string;
  label: string;
  semanticKey: string;
}

export interface ChangeResult {
  added: number;
  capped: boolean;
  deferred: number;
}

export interface FlowLane {
  bottomY: number;
  count: number;
  id: string;
  label: string;
  topY: number;
  x: number;
}

export interface CanvasHighlight {
  /** Causal / path left-to-right target X/Y coordinates per node key. */
  columnTargets?: ReadonlyMap<string, { x: number; y: number }>;
  /** When false (general Flow mode), keep all visible nodes un-dimmed until a node is selected. */
  dimOthers?: boolean;
  edgeLabels: ReadonlyMap<string, string>;
  edges: ReadonlySet<string>;
  /** Left-to-right column headers & vertical rails rendered in Flow / Path mode. */
  lanes?: readonly FlowLane[];
  nodes: ReadonlySet<string>;
  steps?: ReadonlyMap<string, number>;
}

export type SyncOptions = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  layoutMode?: GraphLayoutMode;
  seedNodeIds?: readonly string[];
  seedVersion?: number;
  selectedEdgeId?: string;
  selectedNodeId?: string;
};

const policyTypes = new Set<TenantNodeType>([
  'compliancePolicy',
  'deviceConfigurationProfile',
  'enrollmentProfile',
  'settingsCatalogPolicy',
]);

/**
 * Priority sort so high-signal security/compliance items are NEVER hidden behind an aggregate pill.
 * Lower score sorts to the front of each batch.
 */
export function neighborPriority(item: PendingNeighbor): number {
  const semantic = edgeSemanticKey(item.edge);
  let score = 0;

  if (semantic === 'blockedBy') {
    score -= 10;
  } else if (semantic === 'target:exclude' || semantic === 'filteredBy:exclude') {
    score -= 8;
  } else if (semantic === 'evaluatedPolicy:reportOnlyFailure') {
    score -= 6;
  }

  if (item.node.type === 'device') {
    const compliance = metadataText(item.node, 'compliance')?.toLowerCase();
    if (compliance === 'noncompliant') {
      score -= 5;
    } else if (compliance === 'ingraceperiod') {
      score -= 2;
    }
  }

  if (item.node.type === 'signInEvent') {
    const result = metadataText(item.node, 'result')?.toLowerCase();
    if (result === 'failure') {
      score -= 4;
    }
  }

  if (isVirtualTenantGroup(item.node)) {
    score -= 1;
  }

  return score;
}

function comparePendingNeighbors(left: PendingNeighbor, right: PendingNeighbor): number {
  return neighborPriority(left) - neighborPriority(right) || left.node.label.localeCompare(right.node.label);
}

/**
 * Aggregate pill display label, e.g. `+18 Devices`, `+12 Policies`, `+4 Groups`.
 */
export function aggregateLabel(agg: Pick<SvgAggNode, 'nodeType' | 'remaining'>): string {
  const count = agg.remaining.length;
  if (policyTypes.has(agg.nodeType)) {
    return `+${count.toLocaleString('en-US')} ${count === 1 ? 'Policy' : 'Policies'}`;
  }
  const meta = NODE_KIND_META[agg.nodeType];
  return `+${count.toLocaleString('en-US')} ${count === 1 ? meta.singular : meta.plural}`;
}

export function truncateLabel(text: string, max = 22): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function clampTooltipCoords(
  clientX: number,
  clientY: number,
  tipWidth: number,
  tipHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const margin = 12;
  const offset = 16;
  let x = clientX + offset;
  let y = clientY + offset;

  if (x + tipWidth + margin > viewportWidth) {
    x = clientX - tipWidth - offset;
  }
  if (y + tipHeight + margin > viewportHeight) {
    y = clientY - tipHeight - offset;
  }

  x = Math.max(margin, Math.min(viewportWidth - tipWidth - margin, x));
  y = Math.max(margin, Math.min(viewportHeight - tipHeight - margin, y));
  return { x: Math.round(x), y: Math.round(y) };
}

export function edgeDisplayLabel(edge: Pick<TenantEdge, 'label' | 'metadata' | 'type'>): string {
  const semantic = edgeSemanticKey(edge);
  if (semantic === 'target:exclude') {
    return 'Excludes';
  }
  if (semantic === 'target:include') {
    return edge.label || 'Targets';
  }
  if (semantic === 'filteredBy:exclude') {
    return 'Filter exclude';
  }
  if (semantic === 'filteredBy:include') {
    return 'Filter include';
  }
  if (semantic === 'blockedBy') {
    return 'Blocked by';
  }
  if (semantic === 'grantedBy') {
    return 'Granted by';
  }
  if (semantic === 'evaluatedPolicy:reportOnlyFailure') {
    return 'Report-only block';
  }
  return relationshipLabel(edge);
}

function aggregateKey(parentKey: string, semanticKey: string, nodeType: TenantNodeType): string {
  return `agg|${parentKey}|${semanticKey}|${nodeType}`;
}

function aggregateEdgeKey(parentKey: string, aggKey: string): string {
  return `agg-edge|${parentKey}|${aggKey}`;
}

/**
 * Mutable focus-first graph store held in a React ref.
 * React re-renders only when structure changes (via version counter); `d3-force` mutates node x/y directly.
 */
export class SvgGraphStore {
  nodes = new Map<string, SvgGNode>();
  edges = new Map<string, SvgGEdge>();
  focusKey: string | null = null;
  prunedKeys = new Set<string>();
  private knownSignInIds = new Set<string>();
  private lastActivePathSig = '';
  private lastSeedVersion = -1;
  private rngState = 1337;

  private nextRandom(): number {
    // Deterministic LCG so seeding is jittered organically without non-deterministic test flakiness.
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0x1_0000_0000;
  }

  reset(focusNode: TenantNode): void {
    this.nodes.clear();
    this.edges.clear();
    this.prunedKeys.clear();
    this.knownSignInIds.clear();
    this.lastActivePathSig = '';
    const obj = this.makeObj(focusNode, 0, 0);
    this.nodes.set(obj.key, obj);
    this.focusKey = obj.key;
  }

  clear(): void {
    this.nodes.clear();
    this.edges.clear();
    this.prunedKeys.clear();
    this.knownSignInIds.clear();
    this.lastActivePathSig = '';
    this.focusKey = null;
  }

  objectNodes(): SvgObjNode[] {
    const out: SvgObjNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.type === 'object') {
        out.push(node);
      }
    }
    return out;
  }

  aggregateNodes(): SvgAggNode[] {
    const out: SvgAggNode[] = [];
    for (const node of this.nodes.values()) {
      if (node.type === 'aggregate') {
        out.push(node);
      }
    }
    return out;
  }

  objectCount(): number {
    let count = 0;
    for (const node of this.nodes.values()) {
      if (node.type === 'object') {
        count += 1;
      }
    }
    return count;
  }

  pinnedCount(): number {
    let count = 0;
    for (const node of this.nodes.values()) {
      if (node.pinned) {
        count += 1;
      }
    }
    return count;
  }

  neighbours(key: string): Set<string> {
    const set = new Set<string>([key]);
    for (const edge of this.edges.values()) {
      if (edge.a === key) {
        set.add(edge.b);
      } else if (edge.b === key) {
        set.add(edge.a);
      }
    }
    return set;
  }

  edgesOf(key: string): SvgGEdge[] {
    const out: SvgGEdge[] = [];
    for (const edge of this.edges.values()) {
      if (edge.a === key || edge.b === key) {
        out.push(edge);
      }
    }
    return out;
  }

  private makeObj(node: TenantNode, x: number, y: number): SvgObjNode {
    return {
      key: node.id,
      type: 'object',
      node,
      nodeType: node.type,
      expanded: false,
      pinned: false,
      x,
      y,
    };
  }

  private addRealEdge(edge: TenantEdge): void {
    if (!this.nodes.has(edge.source) || !this.nodes.has(edge.target)) {
      return;
    }
    const semantic = edgeSemanticKey(edge);
    this.edges.set(edge.id, {
      key: edge.id,
      a: edge.source,
      b: edge.target,
      edge,
      edgeType: edge.type,
      semanticKey: semantic,
      label: edgeDisplayLabel(edge),
      aggregate: false,
    });
  }

  private addAggregateEdge(parentKey: string, agg: SvgAggNode): void {
    const key = aggregateEdgeKey(parentKey, agg.key);
    this.edges.set(key, {
      key,
      a: parentKey,
      b: agg.key,
      edgeType: agg.edgeType,
      semanticKey: agg.semanticKey,
      label: agg.relationLabel,
      aggregate: true,
    });
  }

  /**
   * Seed `count` new nodes radially outward from `parentKey`, fanned away from the centroid
   * of its existing neighbors so the existing graph barely moves.
   */
  private seeder(parentKey: string, count: number): () => { x: number; y: number } {
    const parent = this.nodes.get(parentKey);
    const px = parent?.x ?? 0;
    const py = parent?.y ?? 0;
    let cx = 0;
    let cy = 0;
    let neighborCount = 0;
    for (const nbKey of this.neighbours(parentKey)) {
      if (nbKey === parentKey) {
        continue;
      }
      const nb = this.nodes.get(nbKey);
      if (nb?.x == null || nb.y == null) {
        continue;
      }
      cx += nb.x;
      cy += nb.y;
      neighborCount += 1;
    }

    const outward =
      neighborCount > 0 && (cx / neighborCount - px) ** 2 + (cy / neighborCount - py) ** 2 > 1
        ? Math.atan2(py - cy / neighborCount, px - cx / neighborCount)
        : null;
    const spread = outward == null ? Math.PI * 2 : Math.PI * 0.9;
    const base = outward ?? -Math.PI / 2;
    let index = 0;

    return () => {
      const t =
        count <= 1
          ? 0.5
          : outward == null
            ? index / count
            : (index + 0.5) / count;
      const angle = base - spread / 2 + spread * t + (this.nextRandom() - 0.5) * 0.14;
      const radius = 78 + (index % 3) * 24 + this.nextRandom() * 10;
      index += 1;
      return {
        x: px + Math.cos(angle) * radius,
        y: py + Math.sin(angle) * radius,
      };
    };
  }

  /** Connect any real edges in `graph` whose endpoints are both currently on the canvas. */
  private connectPresentEdges(graph: TenantGraph): boolean {
    let changed = false;
    for (const edge of graph.edges) {
      if (this.nodes.has(edge.source) && this.nodes.has(edge.target)) {
        const existing = this.edges.get(edge.id);
        const nextSemantic = edgeSemanticKey(edge);
        const nextLabel = edgeDisplayLabel(edge);
        if (
          !existing ||
          existing.semanticKey !== nextSemantic ||
          existing.label !== nextLabel ||
          existing.edge !== edge
        ) {
          this.addRealEdge(edge);
          if (!existing || existing.semanticKey !== nextSemantic || existing.label !== nextLabel) {
            changed = true;
          }
        }
      }
    }
    return changed;
  }

  /**
   * Reveal immediate loaded neighbors of `originKey` from `graph`.
   * Clusters sharing `(semanticKey, nodeType)` beyond `BATCH` fold into clickable aggregate pills,
   * sorted by `neighborPriority` so exclusions, CA blocks, and noncompliant devices are always first.
   */
  expandObjectNode(originKey: string, graph: TenantGraph, options?: { ignorePruned?: boolean }): ChangeResult {
    const origin = this.nodes.get(originKey);
    if (!origin || origin.type !== 'object') {
      return { added: 0, deferred: 0, capped: false };
    }
    origin.expanded = true;

    const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
    const groups = new Map<string, PendingNeighbor[]>();
    const seen = new Set<string>();

    for (const edge of graph.edges) {
      if (edge.source !== originKey && edge.target !== originKey) {
        continue;
      }
      const neighborId = edge.source === originKey ? edge.target : edge.source;
      if (neighborId === originKey) {
        continue;
      }
      const neighborNode = nodeById.get(neighborId);
      if (!neighborNode) {
        continue;
      }

      if (this.nodes.has(neighborId)) {
        this.addRealEdge(edge);
        continue;
      }

      if (!options?.ignorePruned && this.prunedKeys.has(neighborId)) {
        continue;
      }

      const semantic = edgeSemanticKey(edge);
      const dedupeKey = `${neighborId}|${semantic}`;
      if (seen.has(dedupeKey)) {
        continue;
      }
      seen.add(dedupeKey);

      // Keep exclusions in their own group so an exclusion never shares an aggregate pill with inclusions.
      const groupKey = `${semantic}|${neighborNode.type}`;
      const bucket = groups.get(groupKey);
      const item: PendingNeighbor = { node: neighborNode, edge };
      if (bucket) {
        bucket.push(item);
      } else {
        groups.set(groupKey, [item]);
      }
    }

    const plan: Array<{
      groupKey: string;
      nodeType: TenantNodeType;
      rest: PendingNeighbor[];
      semanticKey: string;
      take: PendingNeighbor[];
    }> = [];
    let totalToSeed = 0;

    for (const [groupKey, items] of groups) {
      items.sort(comparePendingNeighbors);
      // Merge with any already-existing aggregate for this same parent + groupKey
      const first = items[0];
      const semantic = edgeSemanticKey(first.edge);
      const aggKey = aggregateKey(originKey, semantic, first.node.type);
      const existingAgg = this.nodes.get(aggKey);

      if (existingAgg?.type === 'aggregate') {
        // Already folded: append brand-new unseen items to existing aggregate and re-sort
        const haveIds = new Set(existingAgg.remaining.map((entry) => entry.node.id));
        const fresh = items.filter((entry) => !haveIds.has(entry.node.id));
        if (fresh.length > 0) {
          existingAgg.remaining = [...existingAgg.remaining, ...fresh].sort(comparePendingNeighbors);
        }
        continue;
      }

      const take = items.length > BATCH ? items.slice(0, BATCH) : items;
      const rest = items.slice(take.length);
      plan.push({ groupKey, semanticKey: semantic, nodeType: first.node.type, take, rest });
      totalToSeed += take.length + (rest.length > 0 ? 1 : 0);
    }

    const seed = this.seeder(originKey, totalToSeed);
    const result: ChangeResult = { added: 0, deferred: 0, capped: false };

    for (const { semanticKey, nodeType, take, rest } of plan) {
      const currentObjects = this.objectCount();
      const room = Math.max(0, NODE_LIMIT - currentObjects);
      const accepted = take.slice(0, room);
      if (accepted.length < take.length) {
        result.capped = true;
      }
      const left = [...take.slice(accepted.length), ...rest];

      for (const item of accepted) {
        if (!this.nodes.has(item.node.id)) {
          const pos = seed();
          this.nodes.set(item.node.id, this.makeObj(item.node, pos.x, pos.y));
          result.added += 1;
        }
        this.addRealEdge(item.edge);
      }

      const aggKey = aggregateKey(originKey, semanticKey, nodeType);
      if (left.length > 0) {
        result.deferred += left.length;
        const firstLeft = left[0];
        const pos = seed();
        const aggNode: SvgAggNode = {
          key: aggKey,
          type: 'aggregate',
          nodeType,
          parentKey: originKey,
          edgeType: firstLeft.edge.type,
          semanticKey,
          relationLabel: edgeDisplayLabel(firstLeft.edge),
          isExclude: semanticKey === 'target:exclude' || semanticKey === 'filteredBy:exclude',
          remaining: left,
          pinned: false,
          x: pos.x,
          y: pos.y,
        };
        this.nodes.set(aggKey, aggNode);
        this.addAggregateEdge(originKey, aggNode);
      } else if (this.nodes.has(aggKey)) {
        this.removeNodeInternal(aggKey);
      }
    }

    this.connectPresentEdges(graph);
    this.reconcileAggregates(graph);
    return result;
  }

  /**
   * Click an aggregate pill to reveal the next batch outward from the pill itself.
   */
  revealAggregate(aggKey: string, graph: TenantGraph, count = BATCH): ChangeResult {
    const agg = this.nodes.get(aggKey);
    const result: ChangeResult = { added: 0, deferred: 0, capped: false };
    if (!agg || agg.type !== 'aggregate') {
      return result;
    }

    const room = Math.max(0, NODE_LIMIT - this.objectCount());
    const wanted = Math.min(count, agg.remaining.length);
    const takeCount = Math.min(wanted, room);
    if (takeCount < wanted) {
      result.capped = true;
    }

    const take = agg.remaining.slice(0, takeCount);
    agg.remaining = agg.remaining.slice(takeCount);

    // Seed radially around the aggregate pill itself so new nodes blossom out of where the user clicked.
    const seed = this.seeder(aggKey, take.length);
    for (const item of take) {
      this.prunedKeys.delete(item.node.id);
      if (!this.nodes.has(item.node.id)) {
        const pos = seed();
        this.nodes.set(item.node.id, this.makeObj(item.node, pos.x, pos.y));
        result.added += 1;
      }
      this.addRealEdge(item.edge);
    }

    result.deferred = agg.remaining.length;
    this.connectPresentEdges(graph);
    this.reconcileAggregates(graph);
    return result;
  }

  /** Ensure a specific node is present on the canvas (un-pruning if needed), seeded near an existing neighbor. */
  ensureNode(node: TenantNode, graph: TenantGraph, nearKey?: string | null): boolean {
    this.prunedKeys.delete(node.id);
    if (this.nodes.has(node.id)) {
      return false;
    }

    // Prefer seeding near an already-visible neighbor from graph
    let anchor = nearKey && this.nodes.has(nearKey) ? nearKey : null;
    if (!anchor) {
      for (const edge of graph.edges) {
        if (edge.source === node.id && this.nodes.has(edge.target)) {
          anchor = edge.target;
          break;
        }
        if (edge.target === node.id && this.nodes.has(edge.source)) {
          anchor = edge.source;
          break;
        }
      }
    }
    anchor ??= this.focusKey;

    const pos = anchor ? this.seeder(anchor, 1)() : { x: 0, y: 0 };
    this.nodes.set(node.id, this.makeObj(node, pos.x, pos.y));
    this.connectPresentEdges(graph);
    this.reconcileAggregates(graph);
    return true;
  }

  /**
   * Seed the canvas around a prioritized list of matching nodes (used for quick lenses,
   * type-filtered views, or when the previous focus node is filtered out).
   */
  private seedFromNodeIds(graph: TenantGraph, nodeById: Map<string, TenantNode>, seedIds: string[]): number {
    const uniqueNodes: TenantNode[] = [];
    const seen = new Set<string>();
    for (const id of seedIds) {
      if (seen.has(id)) continue;
      const node = nodeById.get(id);
      if (node) {
        seen.add(id);
        uniqueNodes.push(node);
      }
    }
    if (uniqueNodes.length === 0) {
      return 0;
    }

    const focusNode = uniqueNodes[0];
    this.reset(focusNode);
    let added = 1;

    // Seed up to BATCH matching lens/filter nodes radially around focus
    const extras = uniqueNodes.slice(1, BATCH);
    const seedPos = this.seeder(focusNode.id, extras.length);
    for (const node of extras) {
      if (this.objectCount() >= NODE_LIMIT) {
        break;
      }
      if (!this.nodes.has(node.id)) {
        const pos = seedPos();
        this.nodes.set(node.id, this.makeObj(node, pos.x, pos.y));
        added += 1;
      }
    }

    // Also expand focus node's immediate neighbors so lens matches show their causal edges
    const expandRes = this.expandObjectNode(focusNode.id, graph, { ignorePruned: true });
    added += expandRes.added;
    this.connectPresentEdges(graph);
    this.reconcileAggregates(graph);
    return added;
  }

  /**
   * Synchronize the focus-first progressive store with the latest `TenantGraph` and focus/path/selection props.
   * Returns `{ structureChanged, resetPerformed, addedCount }`.
   */
  syncFromGraph(
    graph: TenantGraph,
    options: SyncOptions,
  ): {
    addedCount: number;
    metadataChanged: boolean;
    resetPerformed: boolean;
    structureChanged: boolean;
  } {
    if (graph.nodes.length === 0) {
      const hadNodes = this.nodes.size > 0;
      this.clear();
      return {
        addedCount: 0,
        metadataChanged: false,
        resetPerformed: hadNodes,
        structureChanged: hadNodes,
      };
    }

    const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
    const edgeById = new Map(graph.edges.map((edge) => [edge.id, edge]));

    const explicitSeedTriggered =
      options.seedVersion !== undefined &&
      options.seedVersion !== this.lastSeedVersion &&
      Boolean(options.seedNodeIds && options.seedNodeIds.length > 0);
    if (options.seedVersion !== undefined) {
      this.lastSeedVersion = options.seedVersion;
    }

    const validSeedIds = (options.seedNodeIds ?? []).filter((id) => nodeById.has(id));

    const desiredFocusKey =
      (explicitSeedTriggered && validSeedIds[0] ? validSeedIds[0] : null) ??
      (options.centralNodeId && nodeById.has(options.centralNodeId) ? options.centralNodeId : null) ??
      (this.focusKey && nodeById.has(this.focusKey) ? this.focusKey : null) ??
      (validSeedIds[0] ?? null) ??
      (options.selectedNodeId && nodeById.has(options.selectedNodeId) ? options.selectedNodeId : null) ??
      graph.nodes[0].id;

    let resetPerformed = false;
    let structureChanged = false;
    let metadataChanged = false;
    let addedCount = 0;

    // 1. Explicit lens/filter seed OR focus changed/filtered out -> focus-first reset
    if (explicitSeedTriggered && validSeedIds.length > 0) {
      addedCount += this.seedFromNodeIds(graph, nodeById, validSeedIds);
      resetPerformed = true;
      structureChanged = true;
    } else if (!this.focusKey || this.focusKey !== desiredFocusKey || !this.nodes.has(desiredFocusKey)) {
      const focusMissingFromGraph = Boolean(
        options.centralNodeId && !nodeById.has(options.centralNodeId),
      );
      if (focusMissingFromGraph && validSeedIds.length > 0) {
        addedCount += this.seedFromNodeIds(graph, nodeById, validSeedIds);
      } else {
        const focusNode = nodeById.get(desiredFocusKey)!;
        this.reset(focusNode);
        const res = this.expandObjectNode(focusNode.id, graph, { ignorePruned: true });
        addedCount += 1 + res.added;
        // If a type filter yields disconnected objects (0 edges on focus), seed up to BATCH matching objects
        if (this.objectCount() === 1 && graph.nodes.length > 1) {
          const fallbackIds = [focusNode.id, ...graph.nodes.map((n) => n.id).filter((id) => id !== focusNode.id)];
          addedCount = this.seedFromNodeIds(graph, nodeById, fallbackIds);
        }
      }
      resetPerformed = true;
      structureChanged = true;
    } else {
      // 2. Prune stale nodes/edges filtered out of `graph` and refresh metadata in place
      for (const [key, gNode] of [...this.nodes.entries()]) {
        if (gNode.type === 'object') {
          const fresh = nodeById.get(key);
          if (!fresh) {
            this.removeNodeInternal(key);
            structureChanged = true;
          } else {
            if (gNode.node.label !== fresh.label || gNode.node.type !== fresh.type) {
              structureChanged = true;
            } else if (hasNodeVisualChange(gNode.node, fresh) || gNode.node.raw !== fresh.raw) {
              metadataChanged = true;
            }
            gNode.node = fresh;
            gNode.nodeType = fresh.type;
          }
        }
      }

      for (const [edgeKey, gEdge] of [...this.edges.entries()]) {
        if (gEdge.aggregate) {
          continue;
        }
        const freshEdge = edgeById.get(edgeKey);
        if (!freshEdge) {
          this.edges.delete(edgeKey);
          structureChanged = true;
        } else if (gEdge.edge && hasEdgeVisualChange(gEdge.edge, freshEdge)) {
          gEdge.edge = freshEdge;
          gEdge.edgeType = freshEdge.type;
          gEdge.label = freshEdge.label ?? relationshipLabel(freshEdge);
          gEdge.semanticKey = edgeSemanticKey(freshEdge);
          metadataChanged = true;
        }
      }

      // Refresh aggregates against current graph (dropping filtered-out nodes)
      for (const agg of [...this.aggregateNodes()]) {
        const filtered = agg.remaining
          .filter((item) => nodeById.has(item.node.id) && edgeById.has(item.edge.id))
          .map((item) => ({ node: nodeById.get(item.node.id)!, edge: edgeById.get(item.edge.id)! }));
        if (filtered.length !== agg.remaining.length) {
          agg.remaining = filtered;
          structureChanged = true;
        }
        if (agg.remaining.length === 0) {
          this.removeNodeInternal(agg.key);
          structureChanged = true;
        }
      }

      // For any already-expanded object nodes, fold in newly arrived graph neighbors radially outward
      for (const obj of this.objectNodes()) {
        if (obj.expanded) {
          const prevEdges = this.edges.size;
          const prevNodes = this.nodes.size;
          const res = this.expandObjectNode(obj.key, graph);
          if (res.added > 0 || this.nodes.size !== prevNodes || this.edges.size !== prevEdges) {
            addedCount += res.added;
            structureChanged = true;
          }
        }
      }
    }

    // 3. Ensure active path nodes are on canvas ONLY when a new path is activated (respects pruning afterwards!)
    const pathSig = (options.activePathNodeIds ?? []).join('|');
    if (pathSig && pathSig !== this.lastActivePathSig) {
      let prevKey: string | null = null;
      for (const id of options.activePathNodeIds ?? []) {
        const node = nodeById.get(id);
        if (node) {
          if (this.ensureNode(node, graph, prevKey)) {
            addedCount += 1;
            structureChanged = true;
          }
          prevKey = id;
        }
      }
    }
    this.lastActivePathSig = pathSig;

    // 4. Ensure NEWLY projected sign-in event subgraphs are on canvas, while respecting subsequent pruning (M7)
    const currentSignInIds = new Set<string>();
    for (const node of graph.nodes) {
      if (node.type !== 'signInEvent') {
        continue;
      }
      currentSignInIds.add(node.id);
      const isNewProjection = !this.knownSignInIds.has(node.id);
      this.knownSignInIds.add(node.id);

      if (!isNewProjection) {
        continue;
      }
      if (this.ensureNode(node, graph)) {
        addedCount += 1;
        structureChanged = true;
      }
      const prevNodes = this.nodes.size;
      const res = this.expandObjectNode(node.id, graph, { ignorePruned: true });
      if (res.added > 0 || this.nodes.size !== prevNodes) {
        addedCount += res.added;
        structureChanged = true;
      }
    }
    for (const id of [...this.knownSignInIds]) {
      if (!currentSignInIds.has(id)) {
        this.knownSignInIds.delete(id);
      }
    }

    // 5. Ensure selected node / selected edge endpoints are on canvas
    if (options.selectedNodeId) {
      const selected = nodeById.get(options.selectedNodeId);
      if (selected) {
        const wasMissing = !this.nodes.has(selected.id);
        if (this.ensureNode(selected, graph)) {
          addedCount += 1;
          structureChanged = true;
        }
        if (wasMissing) {
          const res = this.expandObjectNode(selected.id, graph, { ignorePruned: true });
          if (res.added > 0) {
            addedCount += res.added;
            structureChanged = true;
          }
        }
      }
    }

    if (options.selectedEdgeId) {
      const selectedEdge = edgeById.get(options.selectedEdgeId);
      if (selectedEdge) {
        const source = nodeById.get(selectedEdge.source);
        const target = nodeById.get(selectedEdge.target);
        if (source && this.ensureNode(source, graph)) {
          addedCount += 1;
          structureChanged = true;
        }
        if (target && this.ensureNode(target, graph, source?.id)) {
          addedCount += 1;
          structureChanged = true;
        }
      }
    }

    const beforeEdges = this.edges.size;
    const edgesRefreshed = this.connectPresentEdges(graph);
    this.reconcileAggregates(graph);
    if (edgesRefreshed || this.edges.size !== beforeEdges) {
      structureChanged = true;
    }

    return { addedCount, metadataChanged, resetPerformed, structureChanged };
  }

  /**
   * Prune a non-focus node (and any aggregates hanging off it) from the canvas.
   * Focus node is protected and cannot be pruned.
   */
  pruneNode(key: string): boolean {
    if (key === this.focusKey) {
      return false;
    }
    const existing = this.nodes.get(key);
    if (!existing) {
      return false;
    }
    if (existing.type === 'object') {
      this.prunedKeys.add(key);
    }
    this.removeNodeInternal(key);
    return true;
  }

  pinNode(key: string, x: number, y: number): void {
    const node = this.nodes.get(key);
    if (!node) {
      return;
    }
    node.pinned = true;
    node.fx = x;
    node.fy = y;
  }

  unpinNode(key: string): boolean {
    const node = this.nodes.get(key);
    if (!node || !node.pinned) {
      return false;
    }
    node.pinned = false;
    node.fx = null;
    node.fy = null;
    return true;
  }

  unpinAll(): void {
    for (const node of this.nodes.values()) {
      node.pinned = false;
      node.fx = null;
      node.fy = null;
    }
  }

  /** Re-seed every node radially by BFS depth from the focus node. */
  relayout(): void {
    this.unpinAll();
    const start =
      this.focusKey && this.nodes.has(this.focusKey)
        ? this.focusKey
        : this.nodes.keys().next().value;
    if (!start) {
      return;
    }

    const depth = new Map<string, number>([[start, 0]]);
    const queue = [start];
    const adj = new Map<string, string[]>();
    for (const edge of this.edges.values()) {
      const listA = adj.get(edge.a);
      if (listA) listA.push(edge.b);
      else adj.set(edge.a, [edge.b]);

      const listB = adj.get(edge.b);
      if (listB) listB.push(edge.a);
      else adj.set(edge.b, [edge.a]);
    }

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      const nextDepth = (depth.get(current) ?? 0) + 1;
      for (const nb of adj.get(current) ?? []) {
        if (!depth.has(nb)) {
          depth.set(nb, nextDepth);
          queue.push(nb);
        }
      }
    }

    const rings = new Map<number, string[]>();
    for (const key of this.nodes.keys()) {
      const d = depth.get(key) ?? 99;
      const ring = rings.get(d);
      if (ring) ring.push(key);
      else rings.set(d, [key]);
    }

    for (const [d, keys] of rings) {
      keys.forEach((key, index) => {
        const node = this.nodes.get(key);
        if (!node) {
          return;
        }
        const angle = (index / Math.max(1, keys.length)) * Math.PI * 2 + d * 0.4;
        const radius = d === 0 ? 0 : d * 145;
        node.x = Math.cos(angle) * radius;
        node.y = Math.sin(angle) * radius;
        node.vx = 0;
        node.vy = 0;
      });
    }
  }

  private removeNodeInternal(key: string): void {
    if (!this.nodes.delete(key)) {
      return;
    }
    for (const [edgeKey, edge] of [...this.edges.entries()]) {
      if (edge.a === key || edge.b === key) {
        this.edges.delete(edgeKey);
      }
    }
    for (const node of [...this.nodes.values()]) {
      if (node.type === 'aggregate' && node.parentKey === key) {
        this.removeNodeInternal(node.key);
      }
    }
  }

  /**
   * Neighbors that reached the canvas via another expansion or path no longer belong inside aggregate pills.
   */
  private reconcileAggregates(graph?: TenantGraph): void {
    const validIds = graph ? new Set(graph.nodes.map((node) => node.id)) : null;

    for (const node of [...this.nodes.values()]) {
      if (node.type !== 'aggregate') {
        continue;
      }
      const keep: PendingNeighbor[] = [];
      for (const item of node.remaining) {
        if (validIds && !validIds.has(item.node.id)) {
          continue;
        }
        if (this.nodes.has(item.node.id)) {
          this.addRealEdge(item.edge);
        } else {
          keep.push(item);
        }
      }
      node.remaining = keep;
      if (keep.length === 0) {
        this.removeNodeInternal(node.key);
      }
    }
  }
}

/**
 * Compute Path / Causal Flow highlight overlay (with numbered step badges `1, 2, 3…`,
 * directional edge labels, and left-to-right column targets).
 */
export function buildCausalHighlight(
  store: SvgGraphStore,
  options: {
    activePathNodeIds?: readonly string[];
    layoutMode?: GraphLayoutMode;
    selectedNodeId?: string;
  },
): CanvasHighlight | null {
  const pathIds = options.activePathNodeIds?.filter((id) => store.nodes.has(id)) ?? [];

  // 1. Explicit active path (always gets numbered step badges & left-to-right chain guidance)
  if (pathIds.length >= 2) {
    const nodes = new Set<string>(pathIds);
    const steps = new Map<string, number>();
    const edges = new Set<string>();
    const edgeLabels = new Map<string, string>();
    const columnTargets = new Map<string, { x: number; y: number }>();

    const spacing = 220;
    const offset = ((pathIds.length - 1) * spacing) / 2;
    const lanes: FlowLane[] = [];

    pathIds.forEach((id, index) => {
      const x = index * spacing - offset;
      steps.set(id, index + 1);
      columnTargets.set(id, { x, y: 0 });
      const laneLabel =
        index === 0 ? 'Start' : index === pathIds.length - 1 ? 'Target' : `Step ${index + 1}`;
      lanes.push({
        id: `path-step-${index + 1}`,
        label: laneLabel,
        count: 1,
        x,
        topY: -64,
        bottomY: 64,
      });
    });

    for (let i = 0; i < pathIds.length - 1; i += 1) {
      const fromId = pathIds[i];
      const toId = pathIds[i + 1];
      for (const edge of store.edges.values()) {
        if (
          !edge.aggregate &&
          ((edge.a === fromId && edge.b === toId) || (edge.a === toId && edge.b === fromId))
        ) {
          edges.add(edge.key);
          edgeLabels.set(edge.key, edge.label);
        }
      }
    }

    if (lanes.length > 0) {
      const sharedTopY = Math.min(...lanes.map((lane) => lane.topY));
      const sharedBottomY = Math.max(...lanes.map((lane) => lane.bottomY));
      for (const lane of lanes) {
        lane.topY = sharedTopY;
        lane.bottomY = sharedBottomY;
      }
    }

    return { nodes, edges, steps, edgeLabels, columnTargets, lanes, dimOthers: true };
  }

  // 2. Causal Flow mode or active sign-in event subgraph: build clean left-to-right CA causal chain!
  const signInNodes = store.objectNodes().filter((obj) => obj.nodeType === 'signInEvent');
  if (signInNodes.length > 0 && (options.layoutMode === 'causalFlow' || signInNodes.some((n) => n.key === options.selectedNodeId))) {
    const primarySignIn =
      signInNodes.find((n) => n.key === options.selectedNodeId) ??
      signInNodes.find((n) =>
        store.edgesOf(n.key).some((e) => e.edgeType === 'blockedBy'),
      ) ??
      signInNodes[0];

    const nodes = new Set<string>([primarySignIn.key]);
    const edges = new Set<string>();
    const edgeLabels = new Map<string, string>();
    const steps = new Map<string, number>();
    const columnTargets = new Map<string, { x: number; y: number }>();
    const lanes: FlowLane[] = [];

    const actors: string[] = [];
    const resources: string[] = [];
    const policies: string[] = [];

    for (const edge of store.edgesOf(primarySignIn.key)) {
      if (edge.aggregate) {
        continue;
      }
      const otherKey = edge.a === primarySignIn.key ? edge.b : edge.a;
      const other = store.nodes.get(otherKey);
      if (!other || other.type !== 'object') {
        continue;
      }
      nodes.add(otherKey);
      edges.add(edge.key);
      edgeLabels.set(edge.key, edge.label);

      if (other.nodeType === 'conditionalAccessPolicy') {
        policies.push(otherKey);
      } else if (other.nodeType === 'cloudApp' || other.nodeType === 'app') {
        resources.push(otherKey);
      } else {
        actors.push(otherKey);
      }
    }

    // Left-to-right columns: Actors (1) -> Sign-in Event (2) -> Cloud App (3) -> CA Policy (4)
    const placeColumn = (keys: string[], x: number, stepNum: number, laneId: string, laneLabel: string) => {
      const gap = 104;
      const startY = -((keys.length - 1) * gap) / 2;
      keys.forEach((key, idx) => {
        columnTargets.set(key, { x, y: startY + idx * gap });
        steps.set(key, stepNum);
      });
      const halfSpan = Math.max(64, ((keys.length - 1) * gap) / 2 + 44);
      lanes.push({
        id: laneId,
        label: laneLabel,
        count: keys.length,
        x,
        topY: -halfSpan,
        bottomY: halfSpan,
      });
    };

    // Sort actors so User is top, then Device, then Location
    actors.sort((a, b) => {
      const rank = (k: string) => {
        const t = store.nodes.get(k)?.nodeType;
        return t === 'user' ? 0 : t === 'device' ? 1 : 2;
      };
      return rank(a) - rank(b);
    });
    // Sort policies so blockedBy comes first
    policies.sort((a, b) => {
      const isBlocked = (k: string) =>
        store.edgesOf(k).some((e) => e.edgeType === 'blockedBy') ? 0 : 1;
      return isBlocked(a) - isBlocked(b);
    });

    if (actors.length > 0) {
      placeColumn(actors, -300, 1, 'ca-actors', 'Actor & Origin');
    }
    columnTargets.set(primarySignIn.key, { x: -105, y: 0 });
    steps.set(primarySignIn.key, actors.length > 0 ? 2 : 1);
    lanes.push({
      id: 'ca-signin',
      label: 'Sign-In Event',
      count: 1,
      x: -105,
      topY: -72,
      bottomY: 72,
    });

    const signInStep = steps.get(primarySignIn.key) ?? 1;
    if (resources.length > 0) {
      placeColumn(resources, 100, signInStep + 1, 'ca-resources', 'Device & App');
    }
    if (policies.length > 0) {
      placeColumn(
        policies,
        resources.length > 0 ? 320 : 140,
        signInStep + (resources.length > 0 ? 2 : 1),
        'ca-policies',
        'CA Policies',
      );
    }

    if (lanes.length > 0) {
      const sharedTopY = Math.min(...lanes.map((lane) => lane.topY));
      const sharedBottomY = Math.max(...lanes.map((lane) => lane.bottomY));
      for (const lane of lanes) {
        lane.topY = sharedTopY;
        lane.bottomY = sharedBottomY;
      }
    }

    return { nodes, edges, steps, edgeLabels, columnTargets, lanes, dimOthers: true };
  }

  // 3. General Flow mode: organize all visible canvas nodes into left-to-right Intune/Entra causal lanes
  if (options.layoutMode === 'causalFlow' && store.nodes.size > 0) {
    const laneDefs: ReadonlyArray<{
      id: string;
      label: string;
      types: ReadonlySet<TenantNodeType>;
    }> = [
      {
        id: 'flow-identity',
        label: 'Identity',
        types: new Set<TenantNodeType>(['user', 'directoryRole', 'networkLocation', 'signInEvent']),
      },
      {
        id: 'flow-devices',
        label: 'Devices',
        types: new Set<TenantNodeType>(['device']),
      },
      {
        id: 'flow-groups',
        label: 'Groups',
        types: new Set<TenantNodeType>(['group']),
      },
      {
        id: 'flow-workloads',
        label: 'Apps & Policies',
        types: new Set<TenantNodeType>([
          'app',
          'cloudApp',
          'appAssignment',
          'compliancePolicy',
          'settingsCatalogPolicy',
          'deviceConfigurationProfile',
          'enrollmentProfile',
          'conditionalAccessPolicy',
        ]),
      },
      {
        id: 'flow-guardrails',
        label: 'Guardrails',
        types: new Set<TenantNodeType>(['assignmentFilter', 'scopeTag']),
      },
    ];

    const buckets = new Map<string, { label: string; nodes: SvgGNode[] }>();
    for (const def of laneDefs) {
      buckets.set(def.id, { label: def.label, nodes: [] });
    }

    for (const node of store.nodes.values()) {
      const def = laneDefs.find((candidate) => candidate.types.has(node.nodeType)) ?? laneDefs[3];
      buckets.get(def.id)!.nodes.push(node);
    }

    const activeBuckets = laneDefs
      .map((def) => ({ id: def.id, ...buckets.get(def.id)! }))
      .filter((bucket) => bucket.nodes.length > 0);

    if (activeBuckets.length === 0) {
      return null;
    }

    const nodes = new Set<string>(store.nodes.keys());
    const edges = new Set<string>(store.edges.keys());
    const edgeLabels = new Map<string, string>();
    const columnTargets = new Map<string, { x: number; y: number }>();
    const lanes: FlowLane[] = [];

    const laneSpacing = activeBuckets.length >= 4 ? 250 : 275;
    const xOffset = ((activeBuckets.length - 1) * laneSpacing) / 2;

    activeBuckets.forEach((bucket, laneIndex) => {
      const x = laneIndex * laneSpacing - xOffset;
      const sorted = [...bucket.nodes].sort((a, b) => {
        if (a.key === store.focusKey) return -1;
        if (b.key === store.focusKey) return 1;
        if (a.type !== b.type) return a.type === 'object' ? -1 : 1;
        const aLabel = a.type === 'object' ? a.node.label : aggregateLabel(a);
        const bLabel = b.type === 'object' ? b.node.label : aggregateLabel(b);
        return aLabel.localeCompare(bLabel);
      });

      const gap = sorted.length > 10 ? 64 : sorted.length > 6 ? 76 : 92;
      const startY = -((sorted.length - 1) * gap) / 2;
      sorted.forEach((node, idx) => {
        columnTargets.set(node.key, { x, y: startY + idx * gap });
      });

      const halfSpan = Math.max(76, ((sorted.length - 1) * gap) / 2 + 44);
      lanes.push({
        id: bucket.id,
        label: bucket.label,
        count: sorted.length,
        x,
        topY: -halfSpan,
        bottomY: halfSpan,
      });
    });

    if (lanes.length > 0) {
      const sharedTopY = Math.min(...lanes.map((lane) => lane.topY));
      const sharedBottomY = Math.max(...lanes.map((lane) => lane.bottomY));
      for (const lane of lanes) {
        lane.topY = sharedTopY;
        lane.bottomY = sharedBottomY;
      }
    }

    return {
      nodes,
      edges,
      edgeLabels,
      columnTargets,
      lanes,
      dimOthers: false,
    };
  }

  return null;
}
