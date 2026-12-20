import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { GraphClient } from '../../graph/client';
import type { ConditionalAccessPolicyGraphFilter } from '../../graph/signInLogs';
import { expandTenantNode } from '../../graph/tenantGraphExpansion';
import { loadTenantOverview, searchTenantObjects } from '../../graph/tenantGraphSources';
import type { SignInEvent } from '../../models/signInLog';
import type { TenantNode, TenantNodeType, TenantRelationshipType } from '../../models/tenantGraph';
import { nodeExpansionState } from '../../utils/graphUtils';
import type { GraphZoneId } from '../../utils/typePresentation';
import type { GraphLayoutMode } from '../graph/graphLayout';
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

export function useTenantGraphWorkspace(client: GraphClient) {
  const initialLoadStarted = useRef(false);
  const [state, dispatch] = useReducer(workspaceReducer, undefined, initialWorkspaceState);
  const derived = useMemo(() => selectWorkspaceDerived(state), [state]);

  const loadGraph = useCallback(async () => {
    dispatch({ type: 'startOverview' });

    try {
      dispatch({ type: 'overviewLoaded', result: await loadTenantOverview(client) });
    } catch (loadError) {
      dispatch({
        type: 'overviewFailed',
        error: loadError instanceof Error ? loadError.message : 'Unable to load Microsoft Graph data.',
      });
    }
  }, [client]);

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
      const node = state.graph.nodes.find((candidate) => candidate.id === nodeId);
      if (!node) {
        return;
      }

      dispatch({
        type: 'selectNode',
        nodeId,
        openInspector: options?.openInspector,
        tab: options?.tab,
      });
      void expandNode(node, options?.expandDepth);
    },
    [expandNode, state.graph.nodes],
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
      const query = (explicitTerm ?? state.searchTerm).trim();
      if (!query) {
        return;
      }

      dispatch({ type: 'startSearch' });

      try {
        dispatch({
          type: 'searchLoaded',
          result: await searchTenantObjects(client, query, [...derived.visibleTypes]),
        });
      } catch (searchError) {
        dispatch({
          type: 'searchFailed',
          error: searchError instanceof Error ? searchError.message : 'Search failed.',
        });
      }
    },
    [client, derived.visibleTypes, state.searchTerm],
  );

  return {
    actions: {
      applyQuickLens: (lens: QuickLensId) => dispatch({ type: 'applyQuickLens', lens }),
      centerOnNode: (nodeId: string) => dispatch({ type: 'centerOnNode', nodeId }),
      clearPath: () => dispatch({ type: 'clearPath' }),
      closeInspector: () => dispatch({ type: 'closeInspector' }),
      closeLeftDrawer: () => dispatch({ type: 'closeLeftDrawer' }),
      expandNode,
      focusPathStep,
      jumpHistory: (index: number) => dispatch({ type: 'jumpHistory', index }),
      loadGraph,
      navigateBack: () => dispatch({ type: 'navigateBack' }),
      navigateForward: () => dispatch({ type: 'navigateForward' }),
      openInspector: (tab?: InspectorTab) => dispatch({ type: 'openInspector', tab }),
      pinPath: (sourceId: string, targetId: string) => dispatch({ type: 'pinPath', sourceId, targetId }),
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
      setSearchTerm: (searchTerm: string) => dispatch({ type: 'setSearchTerm', searchTerm }),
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
