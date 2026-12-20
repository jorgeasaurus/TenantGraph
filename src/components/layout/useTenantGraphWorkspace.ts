import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { GraphClient } from '../../graph/client';
import type { ConditionalAccessPolicyGraphFilter } from '../../graph/signInLogs';
import { expandTenantNode } from '../../graph/tenantGraphExpansion';
import { loadTenantOverview, searchTenantObjects } from '../../graph/tenantGraphSources';
import type { SignInEvent } from '../../models/signInLog';
import type { TenantNode, TenantNodeType, TenantRelationshipType } from '../../models/tenantGraph';
import { enabledKeys, nodeExpansionState } from '../../utils/graphUtils';
import type { GraphZoneId } from '../../utils/typePresentation';
import { shouldTriggerRemoteSearch } from './omniboxItems';
import {
  initialWorkspaceState,
  workspaceReducer,
  type InspectorTab,
  type LeftDrawerTab,
  type QuickLensId,
  type WorkspaceViewMode,
} from './workspaceReducer';
import {
  selectWorkspaceGraphDerived,
  selectWorkspaceSearchResults,
} from './workspaceSelectors';

export { initialWorkspaceState, workspaceReducer } from './workspaceReducer';

export function createSearchRequestGate() {
  let latestRequestId = 0;

  return {
    begin(): number {
      latestRequestId += 1;
      return latestRequestId;
    },
    cancel(): void {
      latestRequestId += 1;
    },
    isCurrent(requestId: number): boolean {
      return requestId === latestRequestId;
    },
  };
}

export type ExpansionTaskContext = {
  isCurrent: () => boolean;
  shouldApplyResult: () => boolean;
  markCompleted: () => void;
};

export function createExpansionDeduplicator() {
  const inFlight = new Map<string, { depth: number; promise: Promise<void>; requestId: number }>();
  const latestRequestByNode = new Map<string, number>();
  const completedDepthByNode = new Map<string, number>();
  let nextRequestId = 0;
  let sessionVersion = 0;

  return {
    clear() {
      inFlight.clear();
      latestRequestByNode.clear();
      completedDepthByNode.clear();
      nextRequestId += 1;
      sessionVersion += 1;
    },
    run(
      nodeId: string,
      depth: number,
      task: (context: ExpansionTaskContext) => Promise<void>,
    ): Promise<void> {
      if ((completedDepthByNode.get(nodeId) ?? 0) >= depth) {
        return Promise.resolve();
      }

      const existing = inFlight.get(nodeId);
      if (existing && existing.depth >= depth) {
        return existing.promise;
      }

      const requestId = ++nextRequestId;
      const capturedSession = sessionVersion;
      latestRequestByNode.set(nodeId, requestId);
      const isSessionCurrent = () => sessionVersion === capturedSession;
      const isCurrent = () => isSessionCurrent() && latestRequestByNode.get(nodeId) === requestId;
      const shouldApplyResult = () =>
        isSessionCurrent() && (completedDepthByNode.get(nodeId) ?? 0) < depth;
      const markCompleted = () => {
        if (!isSessionCurrent()) {
          return;
        }
        completedDepthByNode.set(nodeId, Math.max(completedDepthByNode.get(nodeId) ?? 0, depth));
      };

      const promise = task({ isCurrent, markCompleted, shouldApplyResult }).finally(() => {
        if (inFlight.get(nodeId)?.requestId === requestId) {
          inFlight.delete(nodeId);
        }
      });
      inFlight.set(nodeId, { depth, promise, requestId });
      return promise;
    },
  };
}

export function useTenantGraphWorkspace(client: GraphClient) {
  const initialLoadStarted = useRef(false);
  const [state, dispatch] = useReducer(workspaceReducer, undefined, initialWorkspaceState);
  const graphDerived = useMemo(
    () =>
      selectWorkspaceGraphDerived({
        depth: state.depth,
        expandedDepthByNode: state.expandedDepthByNode,
        focusDepth: state.focusDepth,
        focusHistory: state.focusHistory,
        focusHistoryIndex: state.focusHistoryIndex,
        focusedZoneId: state.focusedZoneId,
        graph: state.graph,
        pathTargetId: state.pathTargetId,
        pinnedPathSourceId: state.pinnedPathSourceId,
        relationshipFilter: state.relationshipFilter,
        selectedEdgeId: state.selectedEdgeId,
        selectedNodeId: state.selectedNodeId,
        typeFilter: state.typeFilter,
      }),
    [
      state.depth,
      state.expandedDepthByNode,
      state.focusDepth,
      state.focusHistory,
      state.focusHistoryIndex,
      state.focusedZoneId,
      state.graph,
      state.pathTargetId,
      state.pinnedPathSourceId,
      state.relationshipFilter,
      state.selectedEdgeId,
      state.selectedNodeId,
      state.typeFilter,
    ],
  );
  const searchResults = useMemo(
    () =>
      selectWorkspaceSearchResults(
        state.graph,
        state.searchTerm,
        state.remoteResults,
        graphDerived.visibleTypes,
        graphDerived.selectedNode,
      ),
    [
      graphDerived.selectedNode,
      graphDerived.visibleTypes,
      state.graph,
      state.remoteResults,
      state.searchTerm,
    ],
  );
  const derived = useMemo(
    () => ({
      ...graphDerived,
      searchResults,
    }),
    [graphDerived, searchResults],
  );
  const searchGate = useMemo(() => createSearchRequestGate(), []);
  const expansionDeduper = useMemo(() => createExpansionDeduplicator(), []);
  const typeFilterRef = useRef(state.typeFilter);
  const searchTermRef = useRef(state.searchTerm);

  useEffect(() => {
    typeFilterRef.current = state.typeFilter;
    searchTermRef.current = state.searchTerm;
  }, [state.searchTerm, state.typeFilter]);

  const loadGraph = useCallback(async () => {
    searchGate.cancel();
    expansionDeduper.clear();
    dispatch({ type: 'startOverview' });

    try {
      dispatch({ type: 'overviewLoaded', result: await loadTenantOverview(client) });
    } catch (loadError) {
      dispatch({
        type: 'overviewFailed',
        error: loadError instanceof Error ? loadError.message : 'Unable to load Microsoft Graph data.',
      });
    }
  }, [client, expansionDeduper, searchGate]);

  useEffect(() => {
    if (initialLoadStarted.current) {
      return;
    }

    initialLoadStarted.current = true;
    void loadGraph();
  }, [loadGraph]);

  const expandNode = useCallback(
    async (node: TenantNode, overrideDepth?: number) => {
      const targetDepth = overrideDepth ?? state.depth;
      const expansion = nodeExpansionState(node, targetDepth, state.expandedDepthByNode[node.id] ?? 0);
      if (!expansion.canExpand) {
        return;
      }

      return expansionDeduper.run(node.id, targetDepth, async ({ isCurrent, markCompleted, shouldApplyResult }) => {
        dispatch({ type: 'startExpand', nodeId: node.id });

        try {
          const result = await expandTenantNode(client, node, targetDepth);
          if (!shouldApplyResult()) {
            if (isCurrent()) {
              dispatch({ type: 'expandCancelled', nodeId: node.id });
            }
            return;
          }
          if (
            result.graph.nodes.length > 0 ||
            result.graph.edges.length > 0 ||
            result.warnings.length === 0
          ) {
            markCompleted();
          }
          // Merge successful results only when no equal-or-deeper expansion has already completed,
          // preserving busyNodeId if a newer deeper request is still in-flight.
          dispatch({
            type: 'expandLoaded',
            nodeId: node.id,
            depth: targetDepth,
            keepBusy: !isCurrent(),
            result,
          });
        } catch (expandError) {
          if (!isCurrent()) {
            return;
          }
          dispatch({
            type: 'expandFailed',
            error: expandError instanceof Error ? expandError.message : 'Unable to expand node.',
          });
        }
      });
    },
    [client, expansionDeduper, state.depth, state.expandedDepthByNode],
  );

  const selectNode = useCallback(
    (nodeId: string, options?: { openInspector?: boolean; tab?: InspectorTab; expandDepth?: number }) => {
      const node =
        state.graph.nodes.find((candidate) => candidate.id === nodeId) ??
        state.remoteResults.find((candidate) => candidate.id === nodeId);
      if (!node) {
        return;
      }

      dispatch({
        type: 'selectNode',
        nodeId,
        node,
        openInspector: options?.openInspector,
        tab: options?.tab,
      });
      void expandNode(node, options?.expandDepth);
    },
    [expandNode, state.graph.nodes, state.remoteResults],
  );

  const pinPath = useCallback(
    (sourceId: string, targetId: string) => {
      const existingIds = new Set(state.graph.nodes.map((candidate) => candidate.id));
      const remoteById = new Map(state.remoteResults.map((candidate) => [candidate.id, candidate]));
      const extraNodes: TenantNode[] = [];
      for (const id of [sourceId, targetId]) {
        if (!existingIds.has(id)) {
          const remote = remoteById.get(id);
          if (remote) {
            extraNodes.push(remote);
          }
        }
      }
      dispatch({ type: 'pinPath', sourceId, targetId, extraNodes });
    },
    [state.graph.nodes, state.remoteResults],
  );

  const focusPathStep = useCallback(
    (nodeId: string) => {
      const node = state.graph.nodes.find((candidate) => candidate.id === nodeId);
      if (!node) {
        return;
      }

      dispatch({ type: 'focusPathStep', nodeId });
    },
    [state.graph.nodes],
  );

  const runSearch = useCallback(
    async (explicitTerm?: string) => {
      const liveTerm = searchTermRef.current.trim();
      const query = (explicitTerm ?? liveTerm).trim();
      if (!shouldTriggerRemoteSearch(query) || (explicitTerm !== undefined && query !== liveTerm)) {
        searchGate.cancel();
        dispatch({ type: 'searchCancelled' });
        return;
      }

      const requestId = searchGate.begin();
      const visibleTypes = [...enabledKeys(typeFilterRef.current)];
      dispatch({ type: 'startSearch' });

      try {
        const result = await searchTenantObjects(client, query, visibleTypes);
        if (!searchGate.isCurrent(requestId)) {
          return;
        }
        if (!shouldTriggerRemoteSearch(searchTermRef.current) || searchTermRef.current.trim() !== query) {
          dispatch({ type: 'searchCancelled' });
          return;
        }
        dispatch({
          type: 'searchLoaded',
          result,
        });
      } catch (searchError) {
        if (!searchGate.isCurrent(requestId)) {
          return;
        }
        if (!shouldTriggerRemoteSearch(searchTermRef.current) || searchTermRef.current.trim() !== query) {
          dispatch({ type: 'searchCancelled' });
          return;
        }
        dispatch({
          type: 'searchFailed',
          error: searchError instanceof Error ? searchError.message : 'Search failed.',
        });
      }
    },
    [client, searchGate],
  );

  const setSearchTerm = useCallback(
    (searchTerm: string) => {
      if (searchTerm.trim() !== searchTermRef.current.trim() || !shouldTriggerRemoteSearch(searchTerm)) {
        searchGate.cancel();
      }
      searchTermRef.current = searchTerm;
      dispatch({ type: 'setSearchTerm', searchTerm });
    },
    [searchGate],
  );

  return {
    actions: {
      applyQuickLens: (lens: QuickLensId) => dispatch({ type: 'applyQuickLens', lens }),
      centerOnNode: (nodeId: string) => dispatch({ type: 'centerOnNode', nodeId }),
      clearPath: () => dispatch({ type: 'clearPath' }),
      clearSelection: () => dispatch({ type: 'clearSelection' }),
      closeInspector: () => dispatch({ type: 'closeInspector' }),
      closeLeftDrawer: () => dispatch({ type: 'closeLeftDrawer' }),
      expandNode,
      focusPathStep,
      jumpHistory: (index: number) => dispatch({ type: 'jumpHistory', index }),
      loadGraph,
      navigateBack: () => dispatch({ type: 'navigateBack' }),
      navigateForward: () => dispatch({ type: 'navigateForward' }),
      openInspector: (tab?: InspectorTab) => dispatch({ type: 'openInspector', tab }),
      pinPath,
      projectSignInEvent: (event: SignInEvent, policyFilter: ConditionalAccessPolicyGraphFilter) =>
        dispatch({ type: 'projectSignInEvent', event, policyFilter }),
      resetFilters: () => dispatch({ type: 'resetFilters' }),
      runSearch,
      selectCluster: (zoneId: string) => dispatch({ type: 'selectCluster', zoneId }),
      selectEdge: (edgeId: string) => dispatch({ type: 'selectEdge', edgeId }),
      selectNode,
      setDepth: (depth: number) => dispatch({ type: 'setDepth', depth }),
      setFocusDepth: (focusDepth: number) => dispatch({ type: 'setFocusDepth', focusDepth }),
      setInspectorTab: (tab: InspectorTab) => dispatch({ type: 'setInspectorTab', tab }),
      setOmniboxOpen: (open: boolean) => dispatch({ type: 'setOmniboxOpen', open }),
      setPathTarget: (targetId?: string) => dispatch({ type: 'setPathTarget', targetId }),
      setSearchTerm,
      setViewMode: (mode: WorkspaceViewMode) => dispatch({ type: 'setViewMode', mode }),
      showMoreResults: () => dispatch({ type: 'showMoreResults', total: derived.searchResults.length }),
      toggleLeftDrawer: (tab: Exclude<LeftDrawerTab, null>) => dispatch({ type: 'toggleLeftDrawer', tab }),
      toggleLegend: () => dispatch({ type: 'toggleLegend' }),
      toggleRelationship: (relationshipType: TenantRelationshipType) =>
        dispatch({ type: 'toggleRelationship', relationshipType }),
      toggleType: (nodeType: TenantNodeType) => dispatch({ type: 'toggleType', nodeType }),
      toggleZoneTypes: (zoneId: GraphZoneId) => dispatch({ type: 'toggleZoneTypes', zoneId }),
    },
    derived,
    state,
  };
}
