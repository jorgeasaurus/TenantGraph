import { describe, expect, it, vi } from 'vitest';
import { classifyConditionalAccess } from '../../graph/signInLogs';
import type { SignInEvent } from '../../models/signInLog';
import { isTextEntryTarget } from './omniboxItems';
import {
  createExpansionDeduplicator,
  createSearchRequestGate,
  initialWorkspaceState,
  workspaceReducer,
} from './useTenantGraphWorkspace';
import {
  selectWorkspaceDerived,
  selectWorkspaceGraphDerived,
  selectWorkspaceSearchResults,
} from './workspaceSelectors';

describe('workspace canvas-first defaults and reset', () => {
  it('starts canvas-first with drawers closed and restores overview defaults on reset', () => {
    const initial = initialWorkspaceState();
    expect(initial.inspectorOpen).toBe(false);
    expect(initial.leftDrawerTab).toBeNull();
    expect(initial.omniboxOpen).toBe(false);

    const overview = {
      graph: {
        nodes: [
          { id: 'user:me', type: 'user' as const, label: 'Signed In User' },
          { id: 'device:one', type: 'device' as const, label: 'DEVICE-01' },
        ],
        edges: [{ id: 'user-device', source: 'user:me', target: 'device:one', type: 'primaryUser' as const }],
      },
      warnings: [],
    };
    const searchResult = {
      graph: {
        nodes: [{ id: 'app:portal', type: 'app' as const, label: 'Company Portal' }],
        edges: [],
      },
      warnings: ['search warning'],
      permissionError: 'partial access',
    };

    let state = workspaceReducer(initial, { type: 'overviewLoaded', result: overview });
    expect(state.inspectorOpen).toBe(false);
    expect(state.focusHistory).toHaveLength(1);
    expect(state.focusHistoryIndex).toBe(0);

    state = workspaceReducer(state, { type: 'setSearchTerm', searchTerm: 'portal' });
    state = workspaceReducer(state, { type: 'searchLoaded', result: searchResult });
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'device:one', openInspector: true });
    state = workspaceReducer(state, { type: 'selectEdge', edgeId: 'user-device' });
    state = workspaceReducer(state, { type: 'setDepth', depth: 3 });
    state = workspaceReducer(state, { type: 'setFocusDepth', focusDepth: 2 });
    state = workspaceReducer(state, { type: 'toggleType', nodeType: 'user' });
    state = workspaceReducer(state, { type: 'toggleRelationship', relationshipType: 'blockedBy' });
    state = workspaceReducer(state, { type: 'showMoreResults', total: 60 });

    expect(state.selectedNodeId).toBe('device:one');
    expect(state.inspectorOpen).toBe(true);
    expect(state.searchTerm).toBe('portal');
    expect(state.typeFilter.user).toBe(false);
    expect(state.relationshipFilter.blockedBy).toBe(false);

    state = workspaceReducer(state, { type: 'startOverview' });

    expect(state.graph.nodes).toHaveLength(0);
    expect(state.searchTerm).toBe('');
    expect(state.remoteResults).toEqual([]);
    expect(state.depth).toBe(1);
    expect(state.focusDepth).toBe(0);
    expect(state.typeFilter.user).toBe(true);
    expect(state.relationshipFilter.blockedBy).toBe(true);
    expect(state.selectedNodeId).toBeUndefined();
    expect(state.centralNodeId).toBeUndefined();
    expect(state.selectedEdgeId).toBeUndefined();
    expect(state.inspectorOpen).toBe(false);
    expect(state.resultLimit).toBe(30);
    expect(state.warnings).toEqual([]);
    expect(state.permissionError).toBeUndefined();

    state = workspaceReducer(state, { type: 'overviewLoaded', result: overview });

    expect(state.selectedNodeId).toBe('user:me');
    expect(state.centralNodeId).toBe('user:me');
    expect(state.inspectorOpen).toBe(false);
    expect(state.graph.nodes.map((node) => node.id)).toEqual(['user:me', 'device:one']);
  });
});

describe('workspace focus history and pinned path', () => {
  it('navigates back and forward through focus history', () => {
    const overview = {
      graph: {
        nodes: [
          { id: 'user:me', type: 'user' as const, label: 'Mark Scout' },
          { id: 'device:one', type: 'device' as const, label: 'MDR-WIN-01' },
          { id: 'app:kier', type: 'app' as const, label: 'Kier Keeper' },
        ],
        edges: [],
      },
      warnings: [],
    };

    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'device:one' });
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'app:kier' });

    expect(state.focusHistory.map((h) => h.label)).toEqual(['Tenant overview', 'MDR-WIN-01', 'Kier Keeper']);
    expect(state.focusHistoryIndex).toBe(2);

    state = workspaceReducer(state, { type: 'navigateBack' });
    expect(state.selectedNodeId).toBe('device:one');
    expect(state.focusHistoryIndex).toBe(1);

    state = workspaceReducer(state, { type: 'navigateBack' });
    expect(state.selectedNodeId).toBe('user:me');
    expect(state.inspectorOpen).toBe(false);
    expect(state.focusHistoryIndex).toBe(0);

    state = workspaceReducer(state, { type: 'navigateForward' });
    expect(state.selectedNodeId).toBe('device:one');
    expect(state.inspectorOpen).toBe(true);
    expect(state.focusHistoryIndex).toBe(1);
  });

  it('preserves pinned path when stepping into an intermediate path node', () => {
    const overview = {
      graph: {
        nodes: [
          { id: 'user:me', type: 'user' as const, label: 'Mark Scout' },
          { id: 'group:mdr', type: 'group' as const, label: 'Macrodata Refinement' },
          { id: 'app:kier', type: 'app' as const, label: 'Kier Keeper' },
        ],
        edges: [],
      },
      warnings: [],
    };

    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });
    state = workspaceReducer(state, { type: 'pinPath', sourceId: 'user:me', targetId: 'app:kier' });
    expect(state.inspectorTab).toBe('path');
    expect(state.pinnedPathSourceId).toBe('user:me');
    expect(state.pathTargetId).toBe('app:kier');

    state = workspaceReducer(state, { type: 'focusPathStep', nodeId: 'group:mdr' });
    expect(state.selectedNodeId).toBe('group:mdr');
    expect(state.pinnedPathSourceId).toBe('user:me');
    expect(state.pathTargetId).toBe('app:kier');
    expect(state.inspectorTab).toBe('path');
  });
});

describe('workspace cluster focus', () => {
  it('stores the focused zone and filters to that zone family', () => {
    const state = workspaceReducer(initialWorkspaceState(), { type: 'selectCluster', zoneId: 'apps' });

    expect(state.focusedZoneId).toBe('apps');
    expect(state.typeFilter.app).toBe(true);
    expect(state.typeFilter.cloudApp).toBe(true);
    expect(state.typeFilter.user).toBe(false);
    expect(state.inspectorOpen).toBe(false);
  });

  it('clears focused zone when the user returns to a node-centered view', () => {
    let state = workspaceReducer(initialWorkspaceState(), { type: 'selectCluster', zoneId: 'apps' });
    state = {
      ...state,
      graph: {
        nodes: [{ id: 'app:portal', type: 'app', label: 'Company Portal' }],
        edges: [],
      },
    };

    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'app:portal' });

    expect(state.focusedZoneId).toBeUndefined();
    expect(state.selectedNodeId).toBe('app:portal');
  });
});

describe('workspace sign-in projection', () => {
  it('selects the clicked failure event and stays in sign-ins tab + flow mode', () => {
    const overview = {
      graph: {
        nodes: [{ id: 'user:jorge-id', type: 'user' as const, label: 'Jorge Suarez', subtitle: 'jorge@example.com' }],
        edges: [],
      },
      warnings: [],
    };
    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });

    state = workspaceReducer(state, {
      type: 'projectSignInEvent',
      event: signInEvent('success-1', 0, 'success'),
      policyFilter: 'all',
    });
    state = workspaceReducer(state, {
      type: 'projectSignInEvent',
      event: signInEvent('failure-1', 53003, 'failure'),
      policyFilter: 'all',
    });

    expect(state.graph.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'signInEvent:success-1', label: 'Success / Azure Portal' }),
        expect.objectContaining({ id: 'signInEvent:failure-1', label: 'Failure / Azure Portal' }),
      ]),
    );
    expect(state.selectedNodeId).toBe('signInEvent:failure-1');
    expect(state.centralNodeId).toBe('signInEvent:failure-1');
    expect(state.inspectorTab).toBe('signins');
    expect(state.viewMode).toBe('flow');
  });
});

describe('workspace anchor & layout mode stability', () => {
  it('keeps the hop-ring anchor stable when selecting other nodes and updates it only on centerOnNode', () => {
    const overview = {
      graph: {
        nodes: [
          { id: 'user:me', type: 'user' as const, label: 'Mark Scout' },
          { id: 'device:one', type: 'device' as const, label: 'MDR-MARK-WIN11' },
        ],
        edges: [{ id: 'e1', source: 'user:me', target: 'device:one', type: 'primaryUser' as const }],
      },
      warnings: [],
    };
    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });

    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'device:one' });
    expect(state.selectedNodeId).toBe('device:one');
    expect(state.centralNodeId).toBe('user:me');

    state = workspaceReducer(state, { type: 'centerOnNode', nodeId: 'device:one' });
    expect(state.centralNodeId).toBe('device:one');

    state = workspaceReducer(state, { type: 'setViewMode', mode: 'flow' });
    expect(state.layoutMode).toBe('causalFlow');
  });
});

describe('workspace search isolation, request gating, and selection guards (C1, H3, #9, #10)', () => {
  it('H3: keeps debounced remote search results out of state.graph until the user selects a hit', () => {
    const overview = {
      graph: {
        nodes: [{ id: 'user:me', type: 'user' as const, label: 'Mark Scout' }],
        edges: [],
      },
      warnings: [],
    };
    const remoteNode = { id: 'app:remote-only', type: 'app' as const, label: 'Remote Prefix Hit' };
    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });

    state = workspaceReducer(state, { type: 'setSearchTerm', searchTerm: 'rem' });
    state = workspaceReducer(state, {
      type: 'searchLoaded',
      result: { graph: { nodes: [remoteNode], edges: [] }, warnings: [] },
    });

    // Graph MUST NOT be mutated on searchLoaded
    expect(state.graph.nodes.map((n) => n.id)).toEqual(['user:me']);
    expect(state.remoteResults.map((n) => n.id)).toEqual(['app:remote-only']);

    // Selecting the remote node merges ONLY that selected node into state.graph
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'app:remote-only', node: remoteNode });
    expect(state.graph.nodes.map((n) => n.id)).toEqual(['user:me', 'app:remote-only']);
    expect(state.selectedNodeId).toBe('app:remote-only');
  });

  it('C1: search request gate drops stale out-of-order responses', () => {
    const gate = createSearchRequestGate();
    const first = gate.begin();
    const second = gate.begin();
    expect(gate.isCurrent(first)).toBe(false);
    expect(gate.isCurrent(second)).toBe(true);

    gate.cancel();
    expect(gate.isCurrent(second)).toBe(false);
  });

  it('#10 & #9: keeps inspector closed when nothing is selected and defers evidence serialization', () => {
    const initial = initialWorkspaceState();
    const opened = workspaceReducer(initial, { type: 'openInspector', tab: 'overview' });
    expect(opened.inspectorOpen).toBe(false);

    const derived = selectWorkspaceDerived(initial);
    expect('investigationSummary' in derived).toBe(false);
    expect('investigationSummaryJson' in derived).toBe(false);
  });
});

describe('Claude Fable re-review fixes (H1, H2, M2, M9, M12)', () => {
  it('H1: shortcut guard blocks text-entry targets only and allows buttons / SVG nodes', () => {
    expect(isTextEntryTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isTextEntryTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTextEntryTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTextEntryTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTextEntryTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTextEntryTarget({ tagName: 'g' })).toBe(false);
    expect(isTextEntryTarget(null)).toBe(false);
  });

  it('H2: quick lenses and focus-excluding filters compute seedNodeIds and bump seedVersion', () => {
    const overview = {
      graph: {
        nodes: [
          { id: 'user:mark', type: 'user' as const, label: 'Mark Scout' },
          { id: 'device:bad', type: 'device' as const, label: 'BAD-IPHONE', metadata: { compliance: 'noncompliant' } },
          { id: 'group:all-users', type: 'group' as const, label: 'All users', metadata: { virtual: true } },
          { id: 'app:kier', type: 'app' as const, label: 'Kier Keeper' },
          { id: 'compliancePolicy:comp-1', type: 'compliancePolicy' as const, label: 'iOS Compliance' },
        ],
        edges: [
          { id: 'e1', source: 'user:mark', target: 'device:bad', type: 'primaryUser' as const },
          { id: 'e2', source: 'app:kier', target: 'group:all-users', type: 'target' as const },
        ],
      },
      warnings: [],
    };
    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });
    expect(state.centralNodeId).toBe('user:mark');
    expect(state.seedVersion).toBe(0);

    // Broad Targets lens seeds All users & Kier Keeper and focuses top match
    state = workspaceReducer(state, { type: 'applyQuickLens', lens: 'broadTargets' });
    expect(state.seedVersion).toBe(1);
    expect(state.seedNodeIds?.[0]).toBe('group:all-users');
    expect(state.centralNodeId).toBe('group:all-users');

    // Noncompliant lens seeds noncompliant device first
    state = workspaceReducer(state, { type: 'applyQuickLens', lens: 'noncompliant' });
    expect(state.seedVersion).toBe(2);
    expect(state.seedNodeIds?.[0]).toBe('device:bad');
    expect(state.centralNodeId).toBe('device:bad');

    // Toggling off the current focus node's type reseeds cleanly
    state = workspaceReducer(state, { type: 'toggleType', nodeType: 'device' });
    expect(state.seedVersion).toBe(3);
    expect(state.centralNodeId).not.toBe('device:bad');
    expect(state.seedNodeIds?.length).toBeGreaterThan(0);
  });

  it('M2: selectNode preserves inspectorOpen when openInspector is undefined', () => {
    const overview = {
      graph: {
        nodes: [
          { id: 'user:me', type: 'user' as const, label: 'Mark Scout' },
          { id: 'device:one', type: 'device' as const, label: 'MDR-WIN-01' },
        ],
        edges: [],
      },
      warnings: [],
    };
    let state = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });
    expect(state.inspectorOpen).toBe(false);

    // Selecting with openInspector omitted keeps inspector closed
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'device:one' });
    expect(state.inspectorOpen).toBe(false);

    // Opening inspector explicitly, then selecting with openInspector omitted keeps it open
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'user:me', openInspector: true });
    expect(state.inspectorOpen).toBe(true);
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'device:one' });
    expect(state.inspectorOpen).toBe(true);

    // Explicit false closes inspector
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'user:me', openInspector: false });
    expect(state.inspectorOpen).toBe(false);
  });

  it('M9: expansion deduplicator coalesces concurrent expand calls for the same node & depth', async () => {
    const deduper = createExpansionDeduplicator();
    let resolveTask!: () => void;
    const task = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveTask = resolve;
        }),
    );

    const p1 = deduper.run('user:mark', 1, task);
    const p2 = deduper.run('user:mark', 1, task);
    expect(p1).toBe(p2);
    expect(task).toHaveBeenCalledTimes(1);

    resolveTask();
    await p1;

    // After completion, a subsequent call runs again cleanly
    await deduper.run('user:mark', 1, () => Promise.resolve());
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('M12: split graph selector stays independent of searchTerm changes while search selector updates', () => {
    const overview = {
      graph: {
        nodes: [
          { id: 'user:mark', type: 'user' as const, label: 'Mark Scout' },
          { id: 'app:kier', type: 'app' as const, label: 'Kier Keeper' },
        ],
        edges: [],
      },
      warnings: [],
    };
    const baseState = workspaceReducer(initialWorkspaceState(), { type: 'overviewLoaded', result: overview });
    const typedState = workspaceReducer(baseState, { type: 'setSearchTerm', searchTerm: 'kier' });

    // Graph inputs are completely unchanged by setSearchTerm
    expect(typedState.graph).toBe(baseState.graph);
    expect(typedState.typeFilter).toBe(baseState.typeFilter);
    expect(typedState.relationshipFilter).toBe(baseState.relationshipFilter);
    expect(typedState.selectedNodeId).toBe(baseState.selectedNodeId);

    const graphDerived = selectWorkspaceGraphDerived(baseState);
    const matches = selectWorkspaceSearchResults(
      typedState.graph,
      typedState.searchTerm,
      typedState.remoteResults,
      graphDerived.visibleTypes,
      graphDerived.selectedNode,
    );
    expect(matches.map((node) => node.id)).toEqual(['app:kier']);
  });

  it('Bugbot #4: allows shallower merge before deeper completes, but drops late shallow payload after deeper finishes', async () => {
    const deduper = createExpansionDeduplicator();
    let resolveShallow!: () => void;
    let resolveDeep!: () => void;
    let shallowApplied = false;
    let deepApplied = false;

    const pShallow = deduper.run('user:mark', 1, async ({ markCompleted, shouldApplyResult }) => {
      await new Promise<void>((resolve) => {
        resolveShallow = resolve;
      });
      if (shouldApplyResult()) {
        markCompleted();
        shallowApplied = true;
      }
    });

    const pDeep = deduper.run('user:mark', 2, async ({ markCompleted, shouldApplyResult }) => {
      await new Promise<void>((resolve) => {
        resolveDeep = resolve;
      });
      if (shouldApplyResult()) {
        markCompleted();
        deepApplied = true;
      }
    });

    // Deep completes FIRST -> late shallow MUST be rejected
    resolveDeep();
    await pDeep;
    resolveShallow();
    await pShallow;

    expect(deepApplied).toBe(true);
    expect(shallowApplied).toBe(false);

    // Conversely, if shallow finishes BEFORE deep completes, shallow IS allowed while preserving busyNodeId
    const deduper2 = createExpansionDeduplicator();
    let resolveShallow2!: () => void;
    let resolveDeep2!: () => void;
    let shallow2Applied = false;
    let shallow2KeepBusy = false;

    const pShallow2 = deduper2.run('user:helly', 1, async ({ isCurrent, markCompleted, shouldApplyResult }) => {
      await new Promise<void>((resolve) => {
        resolveShallow2 = resolve;
      });
      if (shouldApplyResult()) {
        markCompleted();
        shallow2Applied = true;
        shallow2KeepBusy = !isCurrent();
      }
    });

    const pDeep2 = deduper2.run('user:helly', 2, async () => {
      await new Promise<void>((resolve) => {
        resolveDeep2 = resolve;
      });
    });

    resolveShallow2();
    await pShallow2;
    resolveDeep2();
    await pDeep2;

    expect(shallow2Applied).toBe(true);
    expect(shallow2KeepBusy).toBe(true);

    // Reducer also ignores a late shallow payload once depth 2 is already loaded
    let state = workspaceReducer(initialWorkspaceState(), { type: 'startExpand', nodeId: 'user:mark' });
    state = workspaceReducer(state, {
      type: 'expandLoaded',
      nodeId: 'user:mark',
      depth: 2,
      result: {
        graph: { nodes: [{ id: 'user:mark', type: 'user', label: 'Mark Fresh' }], edges: [] },
        warnings: [],
      },
    });
    expect(state.busyNodeId).toBeUndefined();
    expect(state.expandedDepthByNode['user:mark']).toBe(2);

    state = workspaceReducer(state, {
      type: 'expandLoaded',
      nodeId: 'user:mark',
      depth: 1,
      keepBusy: true,
      result: {
        graph: { nodes: [{ id: 'user:mark', type: 'user', label: 'Mark Stale' }], edges: [] },
        warnings: ['stale warning'],
        permissionError: 'stale error',
      },
    });
    expect(state.expandedDepthByNode['user:mark']).toBe(2);
    expect(state.graph.nodes[0]?.label).toBe('Mark Fresh');
    expect(state.permissionError).toBeUndefined();

    // Repeated call at or below already-completed depth short-circuits without running task
    const repeatedTask = vi.fn(() => Promise.resolve());
    await deduper.run('user:mark', 2, repeatedTask);
    await deduper.run('user:mark', 1, repeatedTask);
    expect(repeatedTask).not.toHaveBeenCalled();

    // expandCancelled clears busyNodeId for the matching node without touching others
    const busyState = workspaceReducer(initialWorkspaceState(), { type: 'startExpand', nodeId: 'user:mark' });
    expect(workspaceReducer(busyState, { type: 'expandCancelled', nodeId: 'user:other' }).busyNodeId).toBe(
      'user:mark',
    );
    expect(workspaceReducer(busyState, { type: 'expandCancelled', nodeId: 'user:mark' }).busyNodeId).toBeUndefined();
  });

  it('Bugbot #1: changing or cancelling search clears searching state immediately so it never gets stuck', () => {
    let state = workspaceReducer(initialWorkspaceState(), { type: 'setSearchTerm', searchTerm: 'mark' });
    state = workspaceReducer(state, { type: 'startSearch' });
    expect(state.searching).toBe(true);

    state = workspaceReducer(state, { type: 'searchCancelled' });
    expect(state.searching).toBe(false);

    state = workspaceReducer(state, { type: 'startSearch' });
    state = workspaceReducer(state, { type: 'setSearchTerm', searchTerm: 'helly' });
    expect(state.searching).toBe(false);
    expect(state.remoteResults).toEqual([]);
  });
});

function signInEvent(id: string, errorCode: number, conditionalAccessStatus: string): SignInEvent {
  return {
    appDisplayName: 'Azure Portal',
    ca: classifyConditionalAccess(conditionalAccessStatus, undefined),
    conditionalAccessStatus,
    createdDateTime: '2026-06-21T12:00:00Z',
    id,
    resourceDisplayName: 'Azure Portal',
    riskEventTypes: [],
    status: { errorCode },
    userDisplayName: 'Jorge Suarez',
    userId: 'jorge-id',
    userPrincipalName: 'jorge@example.com',
  };
}
