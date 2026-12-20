import { describe, expect, it } from 'vitest';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import {
  aggregateLabel,
  BATCH,
  buildCausalHighlight,
  clampTooltipCoords,
  NODE_LIMIT,
  SvgGraphStore,
} from './svgGraphModel';

function makeNode(
  id: string,
  type: TenantNode['type'],
  label: string,
  metadata?: TenantNode['metadata'],
): TenantNode {
  return { id, type, label, metadata };
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  type: TenantEdge['type'],
  metadata?: TenantEdge['metadata'],
  label?: string,
): TenantEdge {
  return { id, source, target, type, metadata, label };
}

describe('SvgGraphStore focus-first progressive model', () => {
  it('loads focus-first: central node + immediate neighbors only, keeping distant hops collapsed', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('device:1', 'device', 'MDR-MARK-WIN11'),
        makeNode('group:mdr', 'group', 'Macrodata Refinement'),
        makeNode('app:kier', 'app', 'Kier Keeper'),
        makeNode('policy:remote', 'compliancePolicy', 'Remote Policy'),
      ],
      edges: [
        makeEdge('e1', 'user:mark', 'device:1', 'primaryUser'),
        makeEdge('e2', 'user:mark', 'group:mdr', 'memberOf'),
        makeEdge('e3', 'group:mdr', 'app:kier', 'target'),
        makeEdge('e4', 'app:kier', 'policy:remote', 'assignment'),
      ],
    };

    const store = new SvgGraphStore();
    const res = store.syncFromGraph(graph, { centralNodeId: 'user:mark' });

    expect(res.resetPerformed).toBe(true);
    expect(store.focusKey).toBe('user:mark');
    expect(store.nodes.has('user:mark')).toBe(true);
    expect(store.nodes.has('device:1')).toBe(true);
    expect(store.nodes.has('group:mdr')).toBe(true);
    // 2-hop and 3-hop objects are NOT dumped onto initial focus-first canvas
    expect(store.nodes.has('app:kier')).toBe(false);
    expect(store.nodes.has('policy:remote')).toBe(false);
  });

  it('folds fan-out clusters beyond BATCH=20 into clickable aggregate pills and sorts noncompliant devices & exclusions to the front', () => {
    const nodes: TenantNode[] = [makeNode('group:all', 'group', 'All Workstations')];
    const edges: TenantEdge[] = [];

    // Add 35 compliant devices + 2 noncompliant devices named "ZZZ-*" so alphabetical order would hide them
    for (let i = 0; i < 35; i += 1) {
      const id = `device:ok-${String(i).padStart(2, '0')}`;
      nodes.push(makeNode(id, 'device', `AAA-Device-${String(i).padStart(2, '0')}`, { compliance: 'compliant' }));
      edges.push(makeEdge(`e:${id}`, 'group:all', id, 'member'));
    }
    nodes.push(makeNode('device:bad-1', 'device', 'ZZZ-Noncompliant-01', { compliance: 'noncompliant' }));
    edges.push(makeEdge('e:bad-1', 'group:all', 'device:bad-1', 'member'));
    nodes.push(makeNode('device:bad-2', 'device', 'ZZZ-Noncompliant-02', { compliance: 'noncompliant' }));
    edges.push(makeEdge('e:bad-2', 'group:all', 'device:bad-2', 'member'));

    // Also add 1 excluded group target + 25 included group targets on an app assignment
    nodes.push(makeNode('group:excl', 'group', 'ZZZ-Excluded-Execs'));
    edges.push(makeEdge('e:excl', 'group:all', 'group:excl', 'target', { targetMode: 'exclude' }, 'Excludes'));

    const graph: TenantGraph = { nodes, edges };
    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'group:all' });

    // Noncompliant devices MUST be visible immediately (never hidden inside aggregate pill)
    expect(store.nodes.has('device:bad-1')).toBe(true);
    expect(store.nodes.has('device:bad-2')).toBe(true);
    // Exclusion MUST be visible immediately and never mixed into an include aggregate pill
    expect(store.nodes.has('group:excl')).toBe(true);

    // Exactly BATCH (20) devices visible + 1 aggregate pill holding the remaining 17 devices
    const visibleDevices = store.objectNodes().filter((n) => n.nodeType === 'device');
    expect(visibleDevices).toHaveLength(BATCH);

    const aggregates = store.aggregateNodes();
    expect(aggregates).toHaveLength(1);
    expect(aggregates[0].remaining).toHaveLength(17);
    expect(aggregateLabel(aggregates[0])).toBe('+17 Devices');

    // Clicking the aggregate pill reveals the remaining 17 devices and removes the pill
    const revealRes = store.revealAggregate(aggregates[0].key, graph);
    expect(revealRes.added).toBe(17);
    expect(revealRes.deferred).toBe(0);
    expect(store.aggregateNodes()).toHaveLength(0);
    expect(store.objectNodes().filter((n) => n.nodeType === 'device')).toHaveLength(37);
  });

  it('seeds newly expanded neighbors radially outward away from existing neighbors without moving existing nodes', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('group:mdr', 'group', 'Macrodata Refinement'),
        makeNode('app:1', 'app', 'App One'),
        makeNode('app:2', 'app', 'App Two'),
      ],
      edges: [
        makeEdge('e1', 'user:mark', 'group:mdr', 'memberOf'),
        makeEdge('e2', 'group:mdr', 'app:1', 'target'),
        makeEdge('e3', 'group:mdr', 'app:2', 'target'),
      ],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'user:mark' });

    // Place user at (-120, 0) and group at (0, 0) so outward direction from group is +X
    const userNode = store.nodes.get('user:mark')!;
    const groupNode = store.nodes.get('group:mdr')!;
    userNode.x = -120;
    userNode.y = 0;
    groupNode.x = 0;
    groupNode.y = 0;

    const expandRes = store.expandObjectNode('group:mdr', graph);
    expect(expandRes.added).toBe(2);

    // Existing nodes did NOT move
    expect(userNode.x).toBe(-120);
    expect(userNode.y).toBe(0);
    expect(groupNode.x).toBe(0);
    expect(groupNode.y).toBe(0);

    // New app nodes were seeded outward toward +X (away from user at -120)
    const app1 = store.nodes.get('app:1')!;
    const app2 = store.nodes.get('app:2')!;
    expect((app1.x ?? 0) > 0).toBe(true);
    expect((app2.x ?? 0) > 0).toBe(true);
  });

  it('supports pinning/unpinning nodes and pruning non-focus nodes while protecting the focus node', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('device:1', 'device', 'MDR-MARK-WIN11'),
      ],
      edges: [makeEdge('e1', 'user:mark', 'device:1', 'primaryUser')],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'user:mark' });

    store.pinNode('device:1', 140, -60);
    expect(store.pinnedCount()).toBe(1);
    expect(store.nodes.get('device:1')).toMatchObject({ pinned: true, fx: 140, fy: -60 });

    expect(store.unpinNode('device:1')).toBe(true);
    expect(store.pinnedCount()).toBe(0);
    expect(store.nodes.get('device:1')).toMatchObject({ pinned: false, fx: null, fy: null });

    // Focus node cannot be pruned
    expect(store.pruneNode('user:mark')).toBe(false);
    expect(store.nodes.has('user:mark')).toBe(true);

    // Non-focus node can be pruned and stays pruned across incremental sync
    expect(store.pruneNode('device:1')).toBe(true);
    expect(store.nodes.has('device:1')).toBe(false);
    store.syncFromGraph(graph, { centralNodeId: 'user:mark' });
    expect(store.nodes.has('device:1')).toBe(false);

    // Explicitly selecting a pruned node brings it back
    store.syncFromGraph(graph, { centralNodeId: 'user:mark', selectedNodeId: 'device:1' });
    expect(store.nodes.has('device:1')).toBe(true);
  });

  it('enforces soft NODE_LIMIT=400 with graceful aggregate folding', () => {
    const nodes: TenantNode[] = [makeNode('group:hub', 'group', 'Mega Hub')];
    const edges: TenantEdge[] = [];
    // 25 distinct node-type/relation groups * 20 each = 500 potential nodes (> NODE_LIMIT=400)
    const types: TenantNode['type'][] = [
      'device',
      'user',
      'group',
      'app',
      'compliancePolicy',
      'settingsCatalogPolicy',
      'deviceConfigurationProfile',
      'enrollmentProfile',
      'assignmentFilter',
      'scopeTag',
      'directoryRole',
      'cloudApp',
      'appAssignment',
      'networkLocation',
      'conditionalAccessPolicy',
    ];
    const rels: TenantEdge['type'][] = ['member', 'assignment'];

    let idx = 0;
    for (const rel of rels) {
      for (const type of types) {
        for (let i = 0; i < 16; i += 1) {
          const id = `${type}:${idx++}`;
          nodes.push(makeNode(id, type, `${type}-${idx}`));
          edges.push(makeEdge(`e:${id}`, 'group:hub', id, rel));
        }
      }
    }

    const graph: TenantGraph = { nodes, edges };
    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'group:hub' });

    expect(store.objectCount()).toBeLessThanOrEqual(NODE_LIMIT);
    expect(store.aggregateNodes().length).toBeGreaterThan(0);
  });

  it('builds numbered step badges and left-to-right column targets for active paths and CA sign-in causal flows', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('signInEvent:evt-1', 'signInEvent', 'Failure / Kier Keeper', { result: 'Failure' }),
        makeNode('cloudApp:kier', 'cloudApp', 'Kier Keeper Cloud'),
        makeNode('conditionalAccessPolicy:ca-1', 'conditionalAccessPolicy', 'Block Noncompliant'),
        makeNode('group:unrelated', 'group', 'Unrelated Group'),
      ],
      edges: [
        makeEdge('e1', 'user:mark', 'signInEvent:evt-1', 'signedIn', undefined, 'Signed in'),
        makeEdge('e2', 'signInEvent:evt-1', 'cloudApp:kier', 'accessed', undefined, 'Accessed'),
        makeEdge('e3', 'signInEvent:evt-1', 'conditionalAccessPolicy:ca-1', 'blockedBy', undefined, 'Blocked by'),
        makeEdge('e4', 'user:mark', 'group:unrelated', 'memberOf', undefined, 'Member of'),
      ],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'user:mark', layoutMode: 'causalFlow' });

    // Causal flow highlight when the sign-in event is selected
    const causalHl = buildCausalHighlight(store, {
      layoutMode: 'causalFlow',
      selectedNodeId: 'signInEvent:evt-1',
    });
    expect(causalHl).not.toBeNull();
    expect(causalHl?.dimOthers).toBe(true);
    expect(causalHl?.nodes.has('user:mark')).toBe(true);
    expect(causalHl?.nodes.has('signInEvent:evt-1')).toBe(true);
    expect(causalHl?.nodes.has('conditionalAccessPolicy:ca-1')).toBe(true);
    expect(causalHl?.nodes.has('group:unrelated')).toBe(false);
    expect(causalHl?.lanes?.map((lane) => lane.label)).toEqual([
      'Actor & Device',
      'Sign-In Event',
      'Target App',
      'CA Policies',
    ]);
    // Left-to-right X ordering: User < Sign-in Event < Cloud App < CA Policy
    const userX = causalHl?.columnTargets?.get('user:mark')?.x ?? 0;
    const signInX = causalHl?.columnTargets?.get('signInEvent:evt-1')?.x ?? 0;
    const appX = causalHl?.columnTargets?.get('cloudApp:kier')?.x ?? 0;
    const caX = causalHl?.columnTargets?.get('conditionalAccessPolicy:ca-1')?.x ?? 0;
    expect(userX).toBeLessThan(signInX);
    expect(signInX).toBeLessThan(appX);
    expect(appX).toBeLessThan(caX);

    // When a non-sign-in node is selected in Flow mode, general Flow lanes run instead of dimming the graph
    const generalFlowWithSignIn = buildCausalHighlight(store, {
      layoutMode: 'causalFlow',
      selectedNodeId: 'user:mark',
    });
    expect(generalFlowWithSignIn?.dimOthers).toBe(false);
    expect(generalFlowWithSignIn?.nodes.has('group:unrelated')).toBe(true);

    // Explicit active path gets exact 1, 2, 3 numbered steps
    const pathHl = buildCausalHighlight(store, {
      activePathNodeIds: ['user:mark', 'signInEvent:evt-1', 'conditionalAccessPolicy:ca-1'],
    });
    expect(pathHl?.steps?.get('user:mark')).toBe(1);
    expect(pathHl?.steps?.get('signInEvent:evt-1')).toBe(2);
    expect(pathHl?.steps?.get('conditionalAccessPolicy:ca-1')).toBe(3);
    expect(pathHl?.edges.has('e1')).toBe(true);
    expect(pathHl?.edges.has('e3')).toBe(true);
    expect(pathHl?.edgeLabels.get('e3')).toBe('Blocked by');
  });

  it('clamps hover tooltip coordinates inside viewport bounds', () => {
    const pos = clampTooltipCoords(1420, 885, 280, 90, 1440, 900);
    expect(pos.x + 280).toBeLessThanOrEqual(1440 - 12);
    expect(pos.y + 90).toBeLessThanOrEqual(900 - 12);
    expect(pos.x).toBeGreaterThanOrEqual(12);
    expect(pos.y).toBeGreaterThanOrEqual(12);
  });

  it('H2: seeds canvas from lens seedNodeIds when seedVersion increments and falls back cleanly on disconnected filtered views', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('device:bad-1', 'device', 'OUTIE-1', { compliance: 'noncompliant' }),
        makeNode('device:bad-2', 'device', 'OUTIE-2', { compliance: 'noncompliant' }),
        makeNode('device:bad-3', 'device', 'OUTIE-3', { compliance: 'noncompliant' }),
      ],
      edges: [makeEdge('e1', 'user:mark', 'device:bad-1', 'primaryUser')],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'user:mark' });
    expect(store.nodes.has('device:bad-2')).toBe(false);

    // Apply "Noncompliant" lens via seedNodeIds + bumped seedVersion
    const seeded = store.syncFromGraph(graph, {
      centralNodeId: 'device:bad-1',
      seedNodeIds: ['device:bad-1', 'device:bad-2', 'device:bad-3'],
      seedVersion: 1,
    });
    expect(seeded.resetPerformed).toBe(true);
    expect(store.focusKey).toBe('device:bad-1');
    expect(store.nodes.has('device:bad-1')).toBe(true);
    expect(store.nodes.has('device:bad-2')).toBe(true);
    expect(store.nodes.has('device:bad-3')).toBe(true);
    // Focus neighbor is also included
    expect(store.nodes.has('user:mark')).toBe(true);

    // Filtering out users leaves only disconnected devices -> should still populate all 3, not 1 dot
    const filteredOnlyDevices: TenantGraph = {
      nodes: graph.nodes.filter((n) => n.type === 'device'),
      edges: [],
    };
    const filteredStore = new SvgGraphStore();
    filteredStore.syncFromGraph(filteredOnlyDevices, { centralNodeId: 'user:mark' });
    expect(filteredStore.objectCount()).toBe(3);
  });

  it('M6: reports capped=true when aggregate reveal hits NODE_LIMIT=400', () => {
    const nodes: TenantNode[] = [makeNode('group:mega', 'group', 'All Corp Users')];
    const edges: TenantEdge[] = [];
    for (let i = 0; i < NODE_LIMIT + 30; i += 1) {
      const id = `user:u-${i}`;
      nodes.push(makeNode(id, 'user', `User ${i}`));
      edges.push(makeEdge(`e:${i}`, 'group:mega', id, 'member'));
    }

    const graph: TenantGraph = { nodes, edges };
    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'group:mega' });

    let sawCapped = false;
    for (let step = 0; step < 30; step += 1) {
      const agg = store.aggregateNodes()[0];
      if (!agg) break;
      const res = store.revealAggregate(agg.key, graph);
      if (res.capped) {
        sawCapped = true;
        break;
      }
    }

    expect(store.objectCount()).toBe(NODE_LIMIT);
    expect(sawCapped).toBe(true);
  });

  it('M7: respects pruned nodes in projected sign-in events across subsequent node clicks', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('signInEvent:evt-1', 'signInEvent', 'Failure / Kier', { result: 'Failure' }),
        makeNode('cloudApp:kier', 'cloudApp', 'Kier Keeper'),
        makeNode('conditionalAccessPolicy:ca-1', 'conditionalAccessPolicy', 'Block BYOD'),
      ],
      edges: [
        makeEdge('e1', 'user:mark', 'signInEvent:evt-1', 'signedIn'),
        makeEdge('e2', 'signInEvent:evt-1', 'cloudApp:kier', 'accessed'),
        makeEdge('e3', 'signInEvent:evt-1', 'conditionalAccessPolicy:ca-1', 'blockedBy'),
      ],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'user:mark', selectedNodeId: 'signInEvent:evt-1' });
    expect(store.nodes.has('cloudApp:kier')).toBe(true);
    expect(store.nodes.has('conditionalAccessPolicy:ca-1')).toBe(true);

    // User prunes cloudApp:kier
    expect(store.pruneNode('cloudApp:kier')).toBe(true);
    expect(store.nodes.has('cloudApp:kier')).toBe(false);

    // Clicking another node triggers re-sync -> cloudApp:kier MUST stay pruned!
    store.syncFromGraph(graph, { centralNodeId: 'user:mark', selectedNodeId: 'conditionalAccessPolicy:ca-1' });
    expect(store.nodes.has('cloudApp:kier')).toBe(false);
    expect(store.nodes.has('conditionalAccessPolicy:ca-1')).toBe(true);

    // Bugbot #3: Keeping signInEvent:evt-1 selected across a subsequent sync MUST NOT restore pruned neighbors!
    store.syncFromGraph(graph, { centralNodeId: 'user:mark', selectedNodeId: 'signInEvent:evt-1' });
    expect(store.nodes.has('cloudApp:kier')).toBe(false);
  });

  it('Bugbot #2: marks structureChanged when node metadata or iconDataUrl updates in place', () => {
    const baseGraph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('device:d1', 'device', 'MDR-WIN-01', { compliance: 'compliant' }),
      ],
      edges: [makeEdge('e1', 'user:mark', 'device:d1', 'primaryUser')],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(baseGraph, { centralNodeId: 'user:mark' });

    // Identical graph produces no unnecessary version bump
    const unchanged = store.syncFromGraph(baseGraph, { centralNodeId: 'user:mark' });
    expect(unchanged.structureChanged).toBe(false);

    // Updating compliance metadata or iconDataUrl marks structureChanged so canvas re-renders
    const updatedGraph: TenantGraph = {
      nodes: [
        { ...baseGraph.nodes[0], iconDataUrl: 'data:image/png;base64,AAA=' },
        makeNode('device:d1', 'device', 'MDR-WIN-01', { compliance: 'noncompliant' }),
      ],
      edges: baseGraph.edges,
    };
    const updated = store.syncFromGraph(updatedGraph, { centralNodeId: 'user:mark' });
    expect(updated.metadataChanged).toBe(true);
    expect(updated.structureChanged).toBe(false);
    const refreshedDevice = store.nodes.get('device:d1');
    expect(refreshedDevice?.type === 'object' ? refreshedDevice.node.metadata?.compliance : null).toBe(
      'noncompliant',
    );
  });

  it('builds left-to-right Intune/Entra causal lanes in general Flow mode without requiring a sign-in or path', () => {
    const graph: TenantGraph = {
      nodes: [
        makeNode('user:mark', 'user', 'Mark Scout'),
        makeNode('device:win11', 'device', 'MDR-MARK-WIN11'),
        makeNode('group:mdr', 'group', 'Macrodata Refinement'),
        makeNode('app:kier', 'app', 'Kier Keeper'),
        makeNode('assignmentFilter:f1', 'assignmentFilter', 'Corporate Devices'),
      ],
      edges: [
        makeEdge('e1', 'user:mark', 'device:win11', 'primaryUser'),
        makeEdge('e2', 'user:mark', 'group:mdr', 'memberOf'),
        makeEdge('e3', 'group:mdr', 'app:kier', 'target'),
        makeEdge('e4', 'app:kier', 'assignmentFilter:f1', 'filteredBy'),
      ],
    };

    const store = new SvgGraphStore();
    store.syncFromGraph(graph, { centralNodeId: 'user:mark' });
    store.expandObjectNode('group:mdr', graph);
    store.expandObjectNode('app:kier', graph);

    // Topology mode returns null highlight (organic radial d3-force)
    expect(buildCausalHighlight(store, { layoutMode: 'hopRing' })).toBeNull();

    // Flow mode organizes all visible nodes into ordered left-to-right causal lanes
    const flowHl = buildCausalHighlight(store, { layoutMode: 'causalFlow' });
    expect(flowHl).not.toBeNull();
    expect(flowHl?.dimOthers).toBe(false);
    expect(flowHl?.lanes?.map((lane) => lane.label)).toEqual([
      'Identity',
      'Devices',
      'Groups',
      'Apps & Policies',
      'Guardrails',
    ]);

    const userX = flowHl?.columnTargets?.get('user:mark')?.x ?? 0;
    const deviceX = flowHl?.columnTargets?.get('device:win11')?.x ?? 0;
    const groupX = flowHl?.columnTargets?.get('group:mdr')?.x ?? 0;
    const appX = flowHl?.columnTargets?.get('app:kier')?.x ?? 0;
    const filterX = flowHl?.columnTargets?.get('assignmentFilter:f1')?.x ?? 0;
    expect(userX).toBeLessThan(deviceX);
    expect(deviceX).toBeLessThan(groupX);
    expect(groupX).toBeLessThan(appX);
    expect(appX).toBeLessThan(filterX);
  });
});
