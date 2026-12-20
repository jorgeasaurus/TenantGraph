import { tenantNodeTypes, tenantRelationshipTypes, type TenantGraph, type TenantNode } from '../../models/tenantGraph';
import {
  enabledKeys,
  filterNodesByVisibleTypes,
  filterTenantGraph,
  focusTenantGraph,
  nodeExpansionState,
  searchLocalNodes,
  summarizeNodeImpact,
} from '../../utils/graphUtils';
import {
  analyzeAdminImpact,
  type EvidenceContext,
} from '../../utils/adminInsights';
import {
  explainReadablePath,
  readablePathCandidates as buildReadablePathCandidates,
  summarizeReadableClusters,
  summarizeReadableNode,
} from '../../utils/readableGraph';
import type { WorkspaceState } from './workspaceReducer';

export type WorkspaceGraphDerivedInput = Pick<
  WorkspaceState,
  | 'depth'
  | 'expandedDepthByNode'
  | 'focusDepth'
  | 'focusHistory'
  | 'focusHistoryIndex'
  | 'focusedZoneId'
  | 'graph'
  | 'pathTargetId'
  | 'pinnedPathSourceId'
  | 'relationshipFilter'
  | 'selectedEdgeId'
  | 'selectedNodeId'
  | 'typeFilter'
>;

export function selectWorkspaceGraphDerived(state: WorkspaceGraphDerivedInput) {
  const visibleTypes = enabledKeys(state.typeFilter);
  const visibleRelationships = enabledKeys(state.relationshipFilter);
  const uncappedVisibleGraph = focusTenantGraph(
    filterTenantGraph(state.graph, visibleTypes, visibleRelationships),
    state.selectedNodeId,
    state.focusDepth,
  );
  const selectedNode = state.graph.nodes.find((node) => node.id === state.selectedNodeId);
  const selectedEdge = uncappedVisibleGraph.edges.find((edge) => edge.id === state.selectedEdgeId);
  const pathSourceNode =
    (state.pinnedPathSourceId
      ? state.graph.nodes.find((node) => node.id === state.pinnedPathSourceId)
      : undefined) ?? selectedNode;
  const readablePathTargetCandidates = buildReadablePathCandidates(uncappedVisibleGraph, pathSourceNode);
  const adminImpact = analyzeAdminImpact(state.graph, selectedNode);
  const tenantHygiene = analyzeAdminImpact(state.graph, undefined);
  const resolvedPathTargetId = readablePathTargetCandidates.some((candidate) => candidate.id === state.pathTargetId)
    ? state.pathTargetId
    : readablePathTargetCandidates[0]?.id;
  const readablePath = explainReadablePath(uncappedVisibleGraph, pathSourceNode?.id, resolvedPathTargetId);

  const disabledTypeCount = tenantNodeTypes.filter((type) => !state.typeFilter[type]).length;
  const disabledRelationshipCount = tenantRelationshipTypes.filter((type) => !state.relationshipFilter[type]).length;
  const activeFilterCount =
    disabledTypeCount + disabledRelationshipCount + (state.focusDepth > 0 ? 1 : 0) + (state.focusedZoneId ? 1 : 0);

  const canGoBack = state.focusHistoryIndex > 0;
  const canGoForward = state.focusHistoryIndex >= 0 && state.focusHistoryIndex < state.focusHistory.length - 1;
  const breadcrumbs = state.focusHistory.slice(0, state.focusHistoryIndex + 1).slice(-4);
  const breadcrumbStartIndex = Math.max(0, state.focusHistoryIndex + 1 - breadcrumbs.length);

  const evidenceContext: EvidenceContext = readablePath
    ? {
        tracedPathSummary: readablePath.summary,
        tracedPathSteps: readablePath.steps.map(
          (step) => `${step.from.label} --(${step.relationship.label})--> ${step.to.label}`,
        ),
      }
    : {};

  return {
    activeFilterCount,
    adminImpact,
    breadcrumbs,
    breadcrumbStartIndex,
    canGoBack,
    canGoForward,
    disabledRelationshipCount,
    disabledTypeCount,
    evidenceContext,
    hygieneCounts: {
      critical: tenantHygiene.severityCounts.critical,
      info: tenantHygiene.severityCounts.info,
      total:
        tenantHygiene.severityCounts.critical +
        tenantHygiene.severityCounts.warning +
        tenantHygiene.severityCounts.info,
      warning: tenantHygiene.severityCounts.warning,
    },
    pathSourceNode,
    readableClusterSummaries: summarizeReadableClusters(uncappedVisibleGraph),
    readablePath,
    readablePathTargetCandidates,
    resolvedPathTargetId,
    selectedEdge,
    selectedExpansion: nodeExpansionState(
      selectedNode,
      state.depth,
      selectedNode ? state.expandedDepthByNode[selectedNode.id] ?? 0 : 0,
    ),
    selectedImpact: summarizeNodeImpact(state.graph, selectedNode),
    selectedNode,
    selectedReadableSummary: summarizeReadableNode(state.graph, selectedNode),
    tenantHygiene,
    uncappedVisibleGraph,
    visibleRelationships,
    visibleTypes,
  };
}

export function selectWorkspaceSearchResults(
  graph: TenantGraph,
  searchTerm: string,
  remoteResults: TenantNode[],
  visibleTypes: Set<string>,
  selectedNode: TenantNode | undefined,
): TenantNode[] {
  const localResults = searchLocalNodes(graph, searchTerm).filter((node) => visibleTypes.has(node.type));
  const filteredRemoteResults = filterNodesByVisibleTypes(remoteResults, visibleTypes);
  return prioritizeSearchResults(
    remoteResults.length > 0 ? filteredRemoteResults : localResults,
    searchTerm,
    selectedNode,
    graph,
  );
}

export function selectWorkspaceDerived(state: WorkspaceState) {
  const graphDerived = selectWorkspaceGraphDerived(state);
  const searchResults = selectWorkspaceSearchResults(
    state.graph,
    state.searchTerm,
    state.remoteResults,
    graphDerived.visibleTypes,
    graphDerived.selectedNode,
  );
  return {
    ...graphDerived,
    searchResults,
  };
}

function prioritizeSearchResults(
  nodes: TenantNode[],
  query: string,
  selectedNode: TenantNode | undefined,
  graph: TenantGraph,
): TenantNode[] {
  const normalizedQuery = query.trim().toLowerCase();
  const relatedIds = new Set<string>();

  if (selectedNode) {
    for (const edge of graph.edges) {
      if (edge.source === selectedNode.id) {
        relatedIds.add(edge.target);
      }
      if (edge.target === selectedNode.id) {
        relatedIds.add(edge.source);
      }
    }
  }

  return nodes.toSorted((first, second) => {
    const firstRank = searchResultRank(first, normalizedQuery, selectedNode, relatedIds);
    const secondRank = searchResultRank(second, normalizedQuery, selectedNode, relatedIds);
    return firstRank - secondRank || first.label.localeCompare(second.label);
  });
}

function searchResultRank(
  node: TenantNode,
  normalizedQuery: string,
  selectedNode: TenantNode | undefined,
  relatedIds: Set<string>,
): number {
  let rank = 100;
  const normalizedLabel = node.label.toLowerCase();

  if (normalizedQuery && normalizedLabel === normalizedQuery) {
    rank -= 70;
  } else if (normalizedQuery && normalizedLabel.startsWith(normalizedQuery)) {
    rank -= 48;
  }

  if (selectedNode && node.type === selectedNode.type) {
    rank -= 22;
  }

  if (relatedIds.has(node.id)) {
    rank -= 16;
  }

  return rank;
}
