import {
  replaceSignInEventProjection,
  signInEventNodeId,
  type ConditionalAccessPolicyGraphFilter,
} from '../../graph/signInLogs';
import type { SignInEvent } from '../../models/signInLog';
import type {
  TenantGraph,
  TenantGraphResult,
  TenantNode,
  TenantNodeType,
  TenantRelationshipType,
} from '../../models/tenantGraph';
import { emptyTenantGraph, tenantNodeTypes, tenantRelationshipTypes } from '../../models/tenantGraph';
import {
  defaultRelationshipFilter,
  defaultTypeFilter,
  enabledKeys,
  filterTenantGraph,
  isVirtualTenantGroup,
  mergeTenantGraphs,
  metadataText,
  relationshipLabel,
} from '../../utils/graphUtils';
import { nodeTypesForZone } from '../../utils/graphZones';
import { graphZoneDefinitions, type GraphZoneId } from '../../utils/typePresentation';
import type { GraphLayoutMode } from '../graph/svgGraphModel';

const defaultResultLimit = 30;
const resultLimitStep = 30;
const maxFocusHistory = 30;
const maxLensSeedNodes = 24;

export type InspectorTab = 'overview' | 'relationships' | 'path' | 'signins';
export type LeftDrawerTab = null | 'filters' | 'hygiene';
export type WorkspaceViewMode = 'topology' | 'flow' | 'hygiene';
export type QuickLensId = 'all' | 'blockedCa' | 'broadTargets' | 'noncompliant';

export type FocusHistoryEntry = {
  kind: 'overview' | 'cluster' | 'node' | 'edge';
  id?: string;
  label: string;
};

export type WorkspaceState = {
  activeLens: QuickLensId;
  busyNodeId?: string;
  centralNodeId?: string;
  depth: number;
  error?: string;
  expandedDepthByNode: Record<string, number>;
  focusDepth: number;
  focusHistory: FocusHistoryEntry[];
  focusHistoryIndex: number;
  focusedZoneId?: string;
  graph: TenantGraph;
  inspectorOpen: boolean;
  inspectorTab: InspectorTab;
  lastExpandedNodeId?: string;
  layoutMode: GraphLayoutMode;
  leftDrawerTab: LeftDrawerTab;
  legendOpen: boolean;
  loading: string;
  omniboxOpen: boolean;
  pathTargetId?: string;
  permissionError?: string;
  pinnedPathSourceId?: string;
  relationshipFilter: Record<string, boolean>;
  remoteResults: TenantNode[];
  resultLimit: number;
  searching: boolean;
  searchTerm: string;
  seedNodeIds?: string[];
  seedVersion: number;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  typeFilter: Record<string, boolean>;
  viewMode: WorkspaceViewMode;
  warnings: string[];
};

export type WorkspaceAction =
  | { type: 'applyQuickLens'; lens: QuickLensId }
  | { type: 'centerOnNode'; nodeId: string }
  | { type: 'clearPath' }
  | { type: 'clearSelection' }
  | { type: 'closeInspector' }
  | { type: 'closeLeftDrawer' }
  | { type: 'expandCancelled'; nodeId: string }
  | { type: 'expandFailed'; error: string }
  | { type: 'expandLoaded'; depth: number; keepBusy?: boolean; nodeId: string; result: TenantGraphResult }
  | { type: 'focusPathStep'; nodeId: string }
  | { type: 'jumpHistory'; index: number }
  | { type: 'navigateBack' }
  | { type: 'navigateForward' }
  | { type: 'openInspector'; tab?: InspectorTab }
  | { type: 'overviewFailed'; error: string }
  | { type: 'overviewLoaded'; result: TenantGraphResult }
  | { type: 'pinPath'; sourceId: string; targetId: string; extraNodes?: TenantNode[] }
  | { type: 'projectSignInEvent'; event: SignInEvent; policyFilter: ConditionalAccessPolicyGraphFilter }
  | { type: 'resetFilters' }
  | { type: 'searchCancelled' }
  | { type: 'searchFailed'; error: string }
  | { type: 'searchLoaded'; result: TenantGraphResult }
  | { type: 'selectCluster'; zoneId: string }
  | { type: 'selectEdge'; edgeId: string }
  | { type: 'selectNode'; nodeId: string; node?: TenantNode; openInspector?: boolean; tab?: InspectorTab }
  | { type: 'setDepth'; depth: number }
  | { type: 'setFocusDepth'; focusDepth: number }
  | { type: 'setInspectorTab'; tab: InspectorTab }
  | { type: 'setOmniboxOpen'; open: boolean }
  | { type: 'setPathTarget'; targetId?: string }
  | { type: 'setSearchTerm'; searchTerm: string }
  | { type: 'setViewMode'; mode: WorkspaceViewMode }
  | { type: 'showMoreResults'; total: number }
  | { type: 'startExpand'; nodeId: string }
  | { type: 'startOverview' }
  | { type: 'startSearch' }
  | { type: 'toggleLeftDrawer'; tab: Exclude<LeftDrawerTab, null> }
  | { type: 'toggleLegend' }
  | { type: 'toggleRelationship'; relationshipType: TenantRelationshipType }
  | { type: 'toggleType'; nodeType: TenantNodeType }
  | { type: 'toggleZoneTypes'; zoneId: GraphZoneId };

export function initialWorkspaceState(): WorkspaceState {
  return {
    activeLens: 'all',
    depth: 1,
    expandedDepthByNode: {},
    focusDepth: 0,
    focusHistory: [],
    focusHistoryIndex: -1,
    graph: emptyTenantGraph,
    inspectorOpen: false,
    inspectorTab: 'overview',
    layoutMode: 'auto',
    leftDrawerTab: null,
    legendOpen: false,
    loading: 'Loading tenant graph…',
    omniboxOpen: false,
    relationshipFilter: defaultRelationshipFilter(),
    remoteResults: [],
    resultLimit: defaultResultLimit,
    searching: false,
    searchTerm: '',
    seedNodeIds: undefined,
    seedVersion: 0,
    typeFilter: defaultTypeFilter(),
    viewMode: 'topology',
    warnings: [],
  };
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'applyQuickLens':
      return applyLensState(state, action.lens);
    case 'centerOnNode':
      return {
        ...state,
        centralNodeId: action.nodeId,
        focusedZoneId: undefined,
        selectedNodeId: action.nodeId,
      };
    case 'clearPath':
      return {
        ...state,
        pinnedPathSourceId: undefined,
        pathTargetId: undefined,
        layoutMode: state.viewMode === 'flow' ? 'causalFlow' : 'auto',
      };
    case 'clearSelection':
      return {
        ...state,
        inspectorOpen: false,
        selectedEdgeId: undefined,
        selectedNodeId: undefined,
      };
    case 'closeInspector':
      return { ...state, inspectorOpen: false, selectedEdgeId: undefined };
    case 'closeLeftDrawer':
      return { ...state, leftDrawerTab: null };
    case 'expandCancelled':
      return state.busyNodeId === action.nodeId ? { ...state, busyNodeId: undefined } : state;
    case 'expandFailed':
      return { ...state, busyNodeId: undefined, error: action.error };
    case 'expandLoaded': {
      const existingDepth = state.expandedDepthByNode[action.nodeId] ?? 0;
      const nextBusyNodeId = action.keepBusy
        ? state.busyNodeId
        : state.busyNodeId === action.nodeId
          ? undefined
          : state.busyNodeId;
      if (existingDepth >= action.depth) {
        return nextBusyNodeId === state.busyNodeId ? state : { ...state, busyNodeId: nextBusyNodeId };
      }
      return {
        ...applyResult(state, action.result),
        busyNodeId: nextBusyNodeId,
        expandedDepthByNode: shouldMarkExpanded(action.result)
          ? {
              ...state.expandedDepthByNode,
              [action.nodeId]: action.depth,
            }
          : state.expandedDepthByNode,
        lastExpandedNodeId: action.nodeId,
      };
    }
    case 'focusPathStep': {
      const node = state.graph.nodes.find((candidate) => candidate.id === action.nodeId);
      const history = pushFocusHistory(state, {
        kind: 'node',
        id: action.nodeId,
        label: node?.label ?? action.nodeId,
      });
      return {
        ...state,
        ...history,
        selectedNodeId: action.nodeId,
        focusedZoneId: undefined,
        selectedEdgeId: undefined,
        inspectorOpen: true,
        inspectorTab: 'path',
      };
    }
    case 'jumpHistory':
      return applyHistoryIndex(state, action.index);
    case 'navigateBack':
      return applyHistoryIndex(state, state.focusHistoryIndex - 1);
    case 'navigateForward':
      return applyHistoryIndex(state, state.focusHistoryIndex + 1);
    case 'openInspector': {
      const hasSelection = Boolean(state.selectedNodeId || state.selectedEdgeId);
      return {
        ...state,
        inspectorOpen: hasSelection,
        inspectorTab: action.tab ?? state.inspectorTab,
      };
    }
    case 'overviewFailed':
      return { ...state, error: action.error, loading: '' };
    case 'overviewLoaded': {
      const firstNode = action.result.graph.nodes[0];
      const initialEntry: FocusHistoryEntry = {
        kind: 'overview',
        id: firstNode?.id,
        label: 'Tenant overview',
      };
      return {
        ...state,
        graph: action.result.graph,
        warnings: action.result.warnings,
        permissionError: action.result.permissionError,
        selectedEdgeId: undefined,
        selectedNodeId: firstNode?.id,
        centralNodeId: firstNode?.id,
        focusedZoneId: undefined,
        focusHistory: [initialEntry],
        focusHistoryIndex: 0,
        inspectorOpen: false,
        loading: '',
        seedNodeIds: undefined,
      };
    }
    case 'pinPath': {
      const graph =
        action.extraNodes && action.extraNodes.length > 0
          ? mergeTenantGraphs(state.graph, { nodes: action.extraNodes, edges: [] })
          : state.graph;
      const sourceNode = graph.nodes.find((candidate) => candidate.id === action.sourceId);
      const history = pushFocusHistory(state, {
        kind: 'node',
        id: action.sourceId,
        label: sourceNode?.label ?? action.sourceId,
      });
      return {
        ...state,
        ...history,
        graph,
        pinnedPathSourceId: action.sourceId,
        pathTargetId: action.targetId,
        selectedNodeId: action.sourceId,
        centralNodeId: action.sourceId,
        focusedZoneId: undefined,
        selectedEdgeId: undefined,
        inspectorOpen: true,
        inspectorTab: 'path',
        viewMode: 'flow',
        layoutMode: 'causalFlow',
        omniboxOpen: false,
      };
    }
    case 'projectSignInEvent': {
      const graph = replaceSignInEventProjection(state.graph, action.event, action.policyFilter);
      const eventNodeId = signInEventNodeId(action.event);
      const selectedNodeId = graph.nodes.some((node) => node.id === eventNodeId)
        ? eventNodeId
        : state.selectedNodeId;
      const eventNode = graph.nodes.find((node) => node.id === selectedNodeId);
      const history = selectedNodeId
        ? pushFocusHistory(state, {
            kind: 'node',
            id: selectedNodeId,
            label: eventNode?.label ?? 'Sign-in event',
          })
        : { focusHistory: state.focusHistory, focusHistoryIndex: state.focusHistoryIndex };
      return {
        ...state,
        ...history,
        centralNodeId: selectedNodeId ?? state.centralNodeId,
        focusedZoneId: undefined,
        graph,
        inspectorOpen: true,
        inspectorTab: 'signins',
        layoutMode: 'causalFlow',
        selectedEdgeId: undefined,
        selectedNodeId,
        viewMode: 'flow',
      };
    }
    case 'resetFilters': {
      const nextTypeFilter = defaultTypeFilter();
      const nextRelationshipFilter = defaultRelationshipFilter();
      const defaultFocus = state.graph.nodes[0]?.id;
      const shouldReseed = state.activeLens !== 'all' || Boolean(state.focusedZoneId) || Boolean(state.seedNodeIds);
      return {
        ...state,
        activeLens: 'all',
        centralNodeId: shouldReseed ? defaultFocus ?? state.centralNodeId : state.centralNodeId,
        focusDepth: 0,
        focusedZoneId: undefined,
        relationshipFilter: nextRelationshipFilter,
        seedNodeIds: undefined,
        seedVersion: shouldReseed ? state.seedVersion + 1 : state.seedVersion,
        typeFilter: nextTypeFilter,
      };
    }
    case 'searchCancelled':
      return state.searching ? { ...state, searching: false } : state;
    case 'searchFailed':
      return { ...state, error: action.error, searching: false };
    case 'searchLoaded':
      return {
        ...state,
        remoteResults: action.result.graph.nodes,
        warnings: [...new Set([...state.warnings, ...action.result.warnings])].slice(-8),
        permissionError: action.result.permissionError ?? state.permissionError,
        searching: false,
      };
    case 'selectCluster': {
      const nodeTypes = nodeTypesForZone(action.zoneId);
      if (nodeTypes.size === 0) {
        return state;
      }
      const zoneLabel = graphZoneDefinitions[action.zoneId as GraphZoneId]?.label ?? action.zoneId;
      const history = pushFocusHistory(state, {
        kind: 'cluster',
        id: action.zoneId,
        label: zoneLabel,
      });
      const nextTypeFilter = Object.fromEntries(tenantNodeTypes.map((type) => [type, nodeTypes.has(type)]));
      const seedNodeIds = computeSeedNodeIds(state.graph, 'all', nextTypeFilter, state.relationshipFilter);
      const topSeed = seedNodeIds[0];

      return {
        ...state,
        ...history,
        activeLens: 'all',
        centralNodeId: topSeed ?? state.centralNodeId,
        focusDepth: 0,
        focusedZoneId: action.zoneId,
        inspectorOpen: false,
        resultLimit: defaultResultLimit,
        seedNodeIds: seedNodeIds.length > 0 ? seedNodeIds : undefined,
        seedVersion: state.seedVersion + 1,
        selectedEdgeId: undefined,
        selectedNodeId: topSeed ?? state.selectedNodeId,
        typeFilter: nextTypeFilter,
      };
    }
    case 'selectEdge': {
      const edge = state.graph.edges.find((candidate) => candidate.id === action.edgeId);
      const history = pushFocusHistory(state, {
        kind: 'edge',
        id: action.edgeId,
        label: edge ? relationshipLabel(edge) : 'Relationship',
      });
      return {
        ...state,
        ...history,
        selectedEdgeId: action.edgeId,
        inspectorOpen: true,
        inspectorTab: 'overview',
      };
    }
    case 'selectNode': {
      const existingNode = state.graph.nodes.find((candidate) => candidate.id === action.nodeId);
      const remoteNode =
        action.node ?? state.remoteResults.find((candidate) => candidate.id === action.nodeId);
      const graph =
        !existingNode && remoteNode
          ? mergeTenantGraphs(state.graph, { nodes: [remoteNode], edges: [] })
          : state.graph;
      const node = existingNode ?? remoteNode;
      const hasExistingCentral = Boolean(
        state.centralNodeId && graph.nodes.some((candidate) => candidate.id === state.centralNodeId),
      );
      const history = pushFocusHistory(state, {
        kind: 'node',
        id: action.nodeId,
        label: node?.label ?? action.nodeId,
      });
      return {
        ...state,
        ...history,
        graph,
        selectedNodeId: action.nodeId,
        centralNodeId: hasExistingCentral ? state.centralNodeId : action.nodeId,
        focusedZoneId: undefined,
        selectedEdgeId: undefined,
        pinnedPathSourceId: undefined,
        pathTargetId: undefined,
        inspectorOpen: action.openInspector ?? state.inspectorOpen,
        inspectorTab: action.tab ?? state.inspectorTab,
        omniboxOpen: false,
      };
    }
    case 'setDepth':
      return { ...state, depth: action.depth };
    case 'setFocusDepth':
      return { ...state, focusDepth: action.focusDepth };
    case 'setInspectorTab':
      return {
        ...state,
        inspectorTab: action.tab,
        inspectorOpen: Boolean(state.selectedNodeId || state.selectedEdgeId),
      };
    case 'setOmniboxOpen':
      return { ...state, omniboxOpen: action.open };
    case 'setPathTarget':
      return {
        ...state,
        pinnedPathSourceId: action.targetId ? state.pinnedPathSourceId ?? state.selectedNodeId : undefined,
        pathTargetId: action.targetId,
        viewMode: action.targetId ? 'flow' : state.viewMode,
        layoutMode: action.targetId ? 'causalFlow' : state.layoutMode,
      };
    case 'setSearchTerm':
      return {
        ...state,
        searchTerm: action.searchTerm,
        remoteResults: [],
        searching: false,
        focusedZoneId: undefined,
        resultLimit: defaultResultLimit,
      };
    case 'setViewMode':
      return {
        ...state,
        viewMode: action.mode,
        layoutMode: action.mode === 'flow' ? 'causalFlow' : 'hopRing',
        leftDrawerTab:
          action.mode === 'hygiene' ? 'hygiene' : state.leftDrawerTab === 'hygiene' ? null : state.leftDrawerTab,
      };
    case 'showMoreResults':
      return { ...state, resultLimit: Math.min(state.resultLimit + resultLimitStep, action.total) };
    case 'startExpand':
      return { ...state, busyNodeId: action.nodeId, error: undefined };
    case 'startOverview':
      return {
        ...initialWorkspaceState(),
        error: undefined,
        loading: 'Loading tenant graph…',
      };
    case 'startSearch':
      return { ...state, error: undefined, searching: true, resultLimit: defaultResultLimit };
    case 'toggleLeftDrawer':
      return {
        ...state,
        leftDrawerTab: state.leftDrawerTab === action.tab ? null : action.tab,
      };
    case 'toggleLegend':
      return { ...state, legendOpen: !state.legendOpen };
    case 'toggleRelationship':
      return {
        ...state,
        activeLens: 'all',
        relationshipFilter: {
          ...state.relationshipFilter,
          [action.relationshipType]: !state.relationshipFilter[action.relationshipType],
        },
        focusedZoneId: undefined,
      };
    case 'toggleType': {
      const nextTypeFilter = {
        ...state.typeFilter,
        [action.nodeType]: !state.typeFilter[action.nodeType],
      };
      return withFilterReseedIfNeeded(
        {
          ...state,
          activeLens: 'all',
          typeFilter: nextTypeFilter,
          focusedZoneId: undefined,
        },
        nextTypeFilter,
        state.relationshipFilter,
      );
    }
    case 'toggleZoneTypes': {
      const zoneTypes = nodeTypesForZone(action.zoneId);
      if (zoneTypes.size === 0) {
        return state;
      }
      const allEnabled = [...zoneTypes].every((type) => Boolean(state.typeFilter[type]));
      const nextTypeFilter = { ...state.typeFilter };
      for (const type of zoneTypes) {
        nextTypeFilter[type] = !allEnabled;
      }
      return withFilterReseedIfNeeded(
        {
          ...state,
          activeLens: 'all',
          typeFilter: nextTypeFilter,
          focusedZoneId: undefined,
        },
        nextTypeFilter,
        state.relationshipFilter,
      );
    }
    default:
      return state;
  }
}

function applyLensState(state: WorkspaceState, lens: QuickLensId): WorkspaceState {
  if (lens === 'all') {
    const nextTypeFilter = defaultTypeFilter();
    const nextRelFilter = defaultRelationshipFilter();
    const defaultFocus = state.graph.nodes[0]?.id;
    return {
      ...state,
      activeLens: 'all',
      centralNodeId: defaultFocus ?? state.centralNodeId,
      focusedZoneId: undefined,
      typeFilter: nextTypeFilter,
      relationshipFilter: nextRelFilter,
      layoutMode: 'auto',
      viewMode: 'topology',
      omniboxOpen: false,
      seedNodeIds: undefined,
      seedVersion: state.seedVersion + 1,
    };
  }

  let types: Set<TenantNodeType>;
  let rels: Set<TenantRelationshipType>;
  let viewMode: WorkspaceViewMode;
  let layoutMode: GraphLayoutMode;
  let leftDrawerTab: LeftDrawerTab = state.leftDrawerTab;

  if (lens === 'blockedCa') {
    types = new Set<TenantNodeType>([
      'user',
      'device',
      'cloudApp',
      'app',
      'signInEvent',
      'conditionalAccessPolicy',
      'networkLocation',
    ]);
    rels = new Set<TenantRelationshipType>([
      'signedIn',
      'accessed',
      'blockedBy',
      'evaluatedPolicy',
      'grantedBy',
      'primaryUser',
    ]);
    viewMode = 'flow';
    layoutMode = 'causalFlow';
  } else if (lens === 'broadTargets') {
    types = new Set<TenantNodeType>([
      'group',
      'app',
      'appAssignment',
      'compliancePolicy',
      'settingsCatalogPolicy',
      'deviceConfigurationProfile',
      'enrollmentProfile',
      'assignmentFilter',
      'scopeTag',
    ]);
    rels = new Set<TenantRelationshipType>(['assignment', 'target', 'filteredBy', 'scopeTag']);
    viewMode = 'hygiene';
    layoutMode = 'hopRing';
    leftDrawerTab = 'hygiene';
  } else {
    // noncompliant
    types = new Set<TenantNodeType>(['user', 'device', 'compliancePolicy', 'conditionalAccessPolicy', 'group']);
    rels = new Set<TenantRelationshipType>(['primaryUser', 'memberOf', 'assignment', 'target', 'blockedBy']);
    viewMode = 'hygiene';
    layoutMode = 'hopRing';
    leftDrawerTab = 'hygiene';
  }

  const nextTypeFilter = Object.fromEntries(tenantNodeTypes.map((type) => [type, types.has(type)]));
  const nextRelationshipFilter = Object.fromEntries(tenantRelationshipTypes.map((rel) => [rel, rels.has(rel)]));
  const seedNodeIds = computeSeedNodeIds(state.graph, lens, nextTypeFilter, nextRelationshipFilter);
  const topSeed = seedNodeIds[0];

  return {
    ...state,
    activeLens: lens,
    centralNodeId: topSeed ?? state.centralNodeId,
    focusedZoneId: undefined,
    typeFilter: nextTypeFilter,
    relationshipFilter: nextRelationshipFilter,
    viewMode,
    layoutMode,
    leftDrawerTab,
    omniboxOpen: false,
    seedNodeIds: seedNodeIds.length > 0 ? seedNodeIds : undefined,
    seedVersion: state.seedVersion + 1,
    selectedEdgeId: undefined,
    selectedNodeId: topSeed ?? state.selectedNodeId,
  };
}

function withFilterReseedIfNeeded(
  state: WorkspaceState,
  typeFilter: Record<string, boolean>,
  relationshipFilter: Record<string, boolean>,
): WorkspaceState {
  const focusNode = state.graph.nodes.find((node) => node.id === state.centralNodeId);
  if (focusNode && typeFilter[focusNode.type]) {
    return state;
  }

  const seedNodeIds = computeSeedNodeIds(state.graph, 'all', typeFilter, relationshipFilter);
  const topSeed = seedNodeIds[0];
  return {
    ...state,
    centralNodeId: topSeed,
    selectedNodeId: topSeed,
    selectedEdgeId: undefined,
    seedNodeIds: seedNodeIds.length > 0 ? seedNodeIds : undefined,
    seedVersion: state.seedVersion + 1,
  };
}

export function computeSeedNodeIds(
  graph: TenantGraph,
  lens: QuickLensId,
  typeFilter: Record<string, boolean>,
  relationshipFilter: Record<string, boolean>,
): string[] {
  const filtered = filterTenantGraph(graph, enabledKeys(typeFilter), enabledKeys(relationshipFilter));
  if (filtered.nodes.length === 0) {
    return [];
  }

  const degree = new Map<string, number>();
  const incidentBlocked = new Set<string>();
  const incidentExclusion = new Set<string>();
  for (const edge of filtered.edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    if (edge.type === 'blockedBy') {
      incidentBlocked.add(edge.source);
      incidentBlocked.add(edge.target);
    }
    if (edge.metadata?.targetMode === 'exclude') {
      incidentExclusion.add(edge.source);
      incidentExclusion.add(edge.target);
    }
  }

  const scoreNode = (node: TenantNode): number => {
    const deg = degree.get(node.id) ?? 0;
    let score = Math.min(deg, 20);

    if (lens === 'broadTargets') {
      if (isVirtualTenantGroup(node)) score += 100;
      else if (node.type === 'appAssignment') score += 65;
      else if (node.type === 'assignmentFilter') score += 55;
      else if (node.type === 'app' || node.type === 'compliancePolicy' || node.type === 'settingsCatalogPolicy') score += 45;
      else if (node.type === 'group') score += 30;
      if (incidentExclusion.has(node.id)) score += 25;
    } else if (lens === 'blockedCa') {
      if (node.type === 'signInEvent') score += 110;
      else if (node.type === 'conditionalAccessPolicy') score += 95;
      else if (incidentBlocked.has(node.id)) score += 85;
      else if (node.type === 'device' && metadataText(node, 'compliance')?.toLowerCase() === 'noncompliant') score += 60;
      else if (node.type === 'user') score += 40;
      else if (node.type === 'cloudApp' || node.type === 'app') score += 35;
    } else if (lens === 'noncompliant') {
      if (node.type === 'device' && metadataText(node, 'compliance')?.toLowerCase() === 'noncompliant') score += 120;
      else if (node.type === 'compliancePolicy') score += 70;
      else if (node.type === 'conditionalAccessPolicy') score += 60;
      else if (node.type === 'user') score += 35;
      else if (node.type === 'device') score += 20;
    }

    return score;
  };

  return filtered.nodes
    .toSorted((a, b) => scoreNode(b) - scoreNode(a) || a.label.localeCompare(b.label))
    .slice(0, maxLensSeedNodes)
    .map((node) => node.id);
}

function pushFocusHistory(
  state: WorkspaceState,
  entry: FocusHistoryEntry,
): Pick<WorkspaceState, 'focusHistory' | 'focusHistoryIndex'> {
  const current = state.focusHistory[state.focusHistoryIndex];
  if (current && current.kind === entry.kind && current.id === entry.id) {
    return {
      focusHistory: state.focusHistory,
      focusHistoryIndex: state.focusHistoryIndex,
    };
  }

  const trimmed = state.focusHistory.slice(0, state.focusHistoryIndex + 1);
  const next = [...trimmed, entry].slice(-maxFocusHistory);
  return {
    focusHistory: next,
    focusHistoryIndex: next.length - 1,
  };
}

function applyHistoryIndex(state: WorkspaceState, targetIndex: number): WorkspaceState {
  if (targetIndex < 0 || targetIndex >= state.focusHistory.length || targetIndex === state.focusHistoryIndex) {
    return state;
  }

  const entry = state.focusHistory[targetIndex];
  if (!entry) {
    return state;
  }

  if (entry.kind === 'overview') {
    return {
      ...state,
      focusHistoryIndex: targetIndex,
      focusedZoneId: undefined,
      selectedNodeId: entry.id ?? state.graph.nodes[0]?.id,
      centralNodeId: entry.id ?? state.graph.nodes[0]?.id,
      selectedEdgeId: undefined,
      typeFilter: defaultTypeFilter(),
      relationshipFilter: defaultRelationshipFilter(),
      activeLens: 'all',
      viewMode: 'topology',
      layoutMode: 'auto',
      inspectorOpen: false,
      seedNodeIds: undefined,
      seedVersion: state.seedVersion + 1,
    };
  }

  if (entry.kind === 'cluster' && entry.id) {
    const nodeTypes = nodeTypesForZone(entry.id);
    const nextTypeFilter =
      nodeTypes.size > 0
        ? Object.fromEntries(tenantNodeTypes.map((type) => [type, nodeTypes.has(type)]))
        : state.typeFilter;
    const seedNodeIds = computeSeedNodeIds(state.graph, 'all', nextTypeFilter, state.relationshipFilter);
    return {
      ...state,
      focusHistoryIndex: targetIndex,
      focusedZoneId: entry.id,
      centralNodeId: seedNodeIds[0] ?? state.centralNodeId,
      selectedNodeId: seedNodeIds[0] ?? state.selectedNodeId,
      selectedEdgeId: undefined,
      inspectorOpen: false,
      typeFilter: nextTypeFilter,
      seedNodeIds: seedNodeIds.length > 0 ? seedNodeIds : undefined,
      seedVersion: state.seedVersion + 1,
    };
  }

  if (entry.kind === 'edge' && entry.id) {
    return {
      ...state,
      focusHistoryIndex: targetIndex,
      selectedEdgeId: entry.id,
      inspectorOpen: true,
      inspectorTab: 'overview',
    };
  }

  return {
    ...state,
    focusHistoryIndex: targetIndex,
    focusedZoneId: undefined,
    selectedNodeId: entry.id ?? state.selectedNodeId,
    selectedEdgeId: undefined,
    inspectorOpen: true,
  };
}

function applyResult(state: WorkspaceState, result: TenantGraphResult): WorkspaceState {
  return {
    ...state,
    graph: mergeTenantGraphs(state.graph, result.graph),
    warnings: [...new Set([...state.warnings, ...result.warnings])].slice(-8),
    permissionError: result.permissionError,
  };
}

function shouldMarkExpanded(result: TenantGraphResult): boolean {
  return result.graph.nodes.length > 0 || result.graph.edges.length > 0 || result.warnings.length === 0;
}
