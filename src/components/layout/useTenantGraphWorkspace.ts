import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { GraphClient } from '../../graph/client';
import type { ConditionalAccessPolicyGraphFilter } from '../../graph/signInLogs';
import { expandTenantNode } from '../../graph/tenantGraphExpansion';
import { loadTenantOverview, searchTenantObjects } from '../../graph/tenantGraphSources';
import type { SignInEvent } from '../../models/signInLog';
import type { TenantNode, TenantNodeType, TenantRelationshipType } from '../../models/tenantGraph';
import { enabledKeys, nodeExpansionState } from '../../utils/graphUtils';
import type { GraphZoneId } from '../../utils/typePresentation';
import type { GraphLayoutMode } from '../graph/svgGraphModel';
import {
  initialWorkspaceState,
  workspaceReducer,
  type InspectorTab,
  type LeftDrawerTab,
  type QuickLensId,
  type WorkspaceViewMode,
} from './workspaceReducer';
import { selectWorkspaceDerived } from './workspaceSelectors';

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

export function useTenantGraphWorkspace(client: GraphClient) {
  const initialLoadStarted = useRef(false);
  const [state, dispatch] = useReducer(workspaceReducer, undefined, initialWorkspaceState);
  const derived = useMemo(() => selectWorkspaceDerived(state), [state]);
  const searchGate = useMemo(() => createSearchRequestGate(), []);
  const typeFilterRef = useRef(state.typeFilter);
  const searchTermRef = useRef(state.searchTerm);

  useEffect(() => {
    typeFilterRef.current = state.typeFilter;
    searchTermRef.current = state.searchTerm;
  }, [state.searchTerm, state.typeFilter]);

  const loadGraph = useCallback(async () => {
    searchGate.cancel();
    dispatch({ type: 'startOverview' });

    try {
      dispatch({ type: 'overviewLoaded', result: await loadTenantOverview(client) });
    } catch (loadError) {
      dispatch({
        type: 'overviewFailed',
        error: loadError instanceof Error ? loadError.message : 'Unable to load Microsoft Graph data.',
      });
    }
  }, [client, searchGate]);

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

      dispatch({ type: 'startExpand', nodeId: node.id });

      try {
        dispatch({
          type: 'expandLoaded',
          nodeId: node.id,
          depth: targetDepth,
          result: await expandTenantNode(client, node, targetDepth),
        });
      } catch (expandError) {
        dispatch({
          type: 'expandFailed',
          error: expandError instanceof Error ? expandError.message : 'Unable to expand node.',
        });
      }
    },
    [client, state.depth, state.expandedDepthByNode],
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
      const query = (explicitTerm ?? searchTermRef.current).trim();
      if (!query) {
        searchGate.cancel();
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
        dispatch({
          type: 'searchLoaded',
          result,
        });
      } catch (searchError) {
        if (!searchGate.isCurrent(requestId)) {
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
      if (!searchTerm.trim()) {
        searchGate.cancel();
      }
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
      setLayoutMode: (layoutMode: GraphLayoutMode) => dispatch({ type: 'setLayoutMode', layoutMode }),
      setOmniboxOpen: (open: boolean) => dispatch({ type: 'setOmniboxOpen', open }),
      setPathTarget: (targetId?: string) => dispatch({ type: 'setPathTarget', targetId }),
      setSearchTerm,
      setViewMode: (mode: WorkspaceViewMode) => dispatch({ type: 'setViewMode', mode }),
      showMoreGraphObjects: () =>
        dispatch({ type: 'showMoreGraph', total: derived.graphLimitResult.totalNodeCount }),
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
