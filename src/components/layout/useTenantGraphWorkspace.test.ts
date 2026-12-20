import { describe, expect, it } from 'vitest';
import { classifyConditionalAccess } from '../../graph/signInLogs';
import type { SignInEvent } from '../../models/signInLog';
import {
  createSearchRequestGate,
  initialWorkspaceState,
  workspaceReducer,
} from './useTenantGraphWorkspace';
import { selectWorkspaceDerived } from './workspaceSelectors';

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
    state = workspaceReducer(state, { type: 'selectNode', nodeId: 'device:one' });
    state = workspaceReducer(state, { type: 'selectEdge', edgeId: 'user-device' });
    state = workspaceReducer(state, { type: 'setDepth', depth: 3 });
    state = workspaceReducer(state, { type: 'setFocusDepth', focusDepth: 2 });
    state = workspaceReducer(state, { type: 'toggleType', nodeType: 'user' });
    state = workspaceReducer(state, { type: 'toggleRelationship', relationshipType: 'blockedBy' });
    state = workspaceReducer(state, { type: 'showMoreGraph', total: 360 });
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
    expect(state.graphObjectLimit).toBe(180);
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

    state = workspaceReducer(state, { type: 'setLayoutMode', layoutMode: 'causalFlow' });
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
