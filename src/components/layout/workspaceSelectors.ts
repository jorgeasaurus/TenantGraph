import { tenantNodeTypes, tenantRelationshipTypes, type TenantGraph, type TenantNode } from '../../models/tenantGraph';
import {
  enabledKeys,
  filterNodesByVisibleTypes,
  filterTenantGraph,
  focusTenantGraph,
  limitTenantGraph,
  nodeExpansionState,
  searchLocalNodes,
  summarizeNodeImpact,
} from '../../utils/graphUtils';
import {
  analyzeAdminImpact,
  investigationSummaryJson,
  investigationSummaryText,
  type EvidenceContext,
} from '../../utils/adminInsights';
import {
  explainReadablePath,
  readablePathCandidates as buildReadablePathCandidates,
  summarizeReadableClusters,
  summarizeReadableNode,
} from '../../utils/readableGraph';
import type { WorkspaceState } from './workspaceReducer';

export function selectWorkspaceDerived(state: WorkspaceState) {
  const visibleTypes = enabledKeys(state.typeFilter);
  const visibleRelationships = enabledKeys(state.relationshipFilter);
  const uncappedVisibleGraph = focusTenantGraph(
    filterTenantGraph(state.graph, visibleTypes, visibleRelationships),
    state.selectedNodeId,
    state.focusDepth,
  );
  const graphLimitResult = limitTenantGraph(uncappedVisibleGraph, state.graphObjectLimit, state.selectedNodeId);
  const visibleGraph = graphLimitResult.graph;
  const selectedNode = state.graph.nodes.find((node) => node.id === state.selectedNodeId);
  const selectedEdge = visibleGraph.edges.find((edge) => edge.id === state.selectedEdgeId);
  const pathSourceNode =
    (state.pinnedPathSourceId
      ? state.graph.nodes.find((node) => node.id === state.pinnedPathSourceId)
      : undefined) ?? selectedNode;
  const readablePathTargetCandidates = buildReadablePathCandidates(visibleGraph, pathSourceNode);
  const adminImpact = analyzeAdminImpact(state.graph, selectedNode);
  const tenantHygiene = analyzeAdminImpact(state.graph, undefined);
  const resolvedPathTargetId = readablePathTargetCandidates.some((candidate) => candidate.id === state.pathTargetId)
    ? state.pathTargetId
    : readablePathTargetCandidates[0]?.id;
  const readablePath = explainReadablePath(visibleGraph, pathSourceNode?.id, resolvedPathTargetId);
  const localResults = searchLocalNodes(state.graph, state.searchTerm).filter((node) => visibleTypes.has(node.type));
  const filteredRemoteResults = filterNodesByVisibleTypes(state.remoteResults, visibleTypes);
  const searchResults = prioritizeSearchResults(
    state.remoteResults.length > 0 ? filteredRemoteResults : localResults,
    state.searchTerm,
    selectedNode,
    state.graph,
  );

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
    graphLimitResult,
    hygieneCounts: {
      critical: tenantHygiene.severityCounts.critical,
      info: tenantHygiene.severityCounts.info,
      total:
        tenantHygiene.severityCounts.critical +
        tenantHygiene.severityCounts.warning +
        tenantHygiene.severityCounts.info,
      warning: tenantHygiene.severityCounts.warning,
    },
    investigationSummary: investigationSummaryText(state.graph, selectedNode, adminImpact, evidenceContext),
    investigationSummaryJson: investigationSummaryJson(state.graph, selectedNode, adminImpact, evidenceContext),
    pathSourceNode,
    readableClusterSummaries: summarizeReadableClusters(visibleGraph),
    readablePath,
    readablePathTargetCandidates,
    resolvedPathTargetId,
    searchResults,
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
    tenantInvestigationSummary: investigationSummaryText(state.graph, undefined, tenantHygiene),
    tenantInvestigationSummaryJson: investigationSummaryJson(state.graph, undefined, tenantHygiene),
    uncappedVisibleGraph,
    visibleGraph,
    visibleRelationships,
    visibleTypes,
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
