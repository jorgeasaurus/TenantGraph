import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import {
  layoutGraph,
  MAX_INCREMENTAL_EXISTING_DISPLACEMENT,
  MIN_NODE_SPACING,
  resolveLayoutMode,
} from './graphLayout';

describe('Prototype A layout modes & invariants', () => {
  it('enforces minimum node separation and finite coordinates across a 260-node / 520-edge stress graph in hop-ring and causal-flow modes', () => {
    const stressGraph = makeStressGraph(260, 520);

    for (const mode of ['hopRing', 'causalFlow'] as const) {
      const layout = layoutGraph(stressGraph, {
        centralNodeId: 'user:0',
        layoutMode: mode,
      });

      expect(layout.positions.size).toBe(stressGraph.nodes.length);

      const coords = [...layout.positions.values()];
      for (const pos of coords) {
        expect(Number.isFinite(pos.x)).toBe(true);
        expect(Number.isFinite(pos.y)).toBe(true);
        expect(Number.isFinite(pos.z)).toBe(true);
      }

      let minPairDistance = Number.POSITIVE_INFINITY;
      for (let i = 0; i < coords.length; i += 1) {
        for (let j = i + 1; j < coords.length; j += 1) {
          const dist = Math.hypot(coords[i].x - coords[j].x, coords[i].y - coords[j].y);
          if (dist < minPairDistance) {
            minPairDistance = dist;
          }
        }
      }

      expect(minPairDistance).toBeGreaterThanOrEqual(MIN_NODE_SPACING - 2);
    }
  });

  it('maintains strict radial hop-ring monotonicity around the focused anchor', () => {
    const nodes: TenantNode[] = [
      { id: 'user:root', type: 'user', label: 'Mark Scout' },
      ...Array.from({ length: 6 }, (_, i) => ({ id: `group:${i}`, type: 'group' as const, label: `Group ${i}` })),
      ...Array.from({ length: 14 }, (_, i) => ({ id: `app:${i}`, type: 'app' as const, label: `App ${i}` })),
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `policy:${i}`,
        type: 'compliancePolicy' as const,
        label: `Policy ${i}`,
      })),
    ];
    const edges: TenantEdge[] = [
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `e-h1-${i}`,
        source: 'user:root',
        target: `group:${i}`,
        type: 'memberOf' as const,
      })),
      ...Array.from({ length: 14 }, (_, i) => ({
        id: `e-h2-${i}`,
        source: `group:${i % 6}`,
        target: `app:${i}`,
        type: 'assignment' as const,
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `e-h3-${i}`,
        source: `app:${i}`,
        target: `policy:${i}`,
        type: 'target' as const,
      })),
    ];

    const layout = layoutGraph({ nodes, edges }, { centralNodeId: 'user:root', layoutMode: 'hopRing' });

    const rootPos = layout.positions.get('user:root')!;
    expect(Math.hypot(rootPos.x, rootPos.y)).toBeCloseTo(0, 5);

    const hop1Max = maxRadiusForIds(
      layout.positions,
      Array.from({ length: 6 }, (_, i) => `group:${i}`),
    );
    const hop2Min = minRadiusForIds(
      layout.positions,
      Array.from({ length: 14 }, (_, i) => `app:${i}`),
    );
    const hop2Max = maxRadiusForIds(
      layout.positions,
      Array.from({ length: 14 }, (_, i) => `app:${i}`),
    );
    const hop3Min = minRadiusForIds(
      layout.positions,
      Array.from({ length: 10 }, (_, i) => `policy:${i}`),
    );

    expect(hop1Max).toBeLessThan(hop2Min);
    expect(hop2Max).toBeLessThan(hop3Min);
    expect(layout.ringGuides.map((g) => g.hop)).toEqual([1, 2, 3]);
  });

  it('preserves mental-map stability during incremental expansion with bounded displacement', () => {
    const baseGraph = makeStressGraph(80, 110);
    const initial = layoutGraph(baseGraph, { centralNodeId: 'user:0', layoutMode: 'hopRing' });

    const addedNodes: TenantNode[] = Array.from({ length: 30 }, (_, i) => ({
      id: `expanded-app:${i}`,
      type: 'app',
      label: `Expanded App ${i}`,
    }));
    const addedEdges: TenantEdge[] = addedNodes.map((node, i) => ({
      id: `expand-edge:${i}`,
      source: 'group:1',
      target: node.id,
      type: 'assignment',
    }));

    const expandedGraph: TenantGraph = {
      nodes: [...baseGraph.nodes, ...addedNodes],
      edges: [...baseGraph.edges, ...addedEdges],
    };

    const next = layoutGraph(expandedGraph, {
      centralNodeId: 'user:0',
      expandedFromNodeId: 'group:1',
      layoutMode: 'hopRing',
      previousAnchorNodeId: initial.anchorNodeId,
      previousMode: initial.mode,
      previousPositions: initial.positions,
    });

    expect(next.stability.preservedFromPrevious).toBe(true);
    expect(next.stability.medianExistingDisplacement).toBe(0);
    expect(next.stability.maxExistingDisplacement).toBeLessThanOrEqual(MAX_INCREMENTAL_EXISTING_DISPLACEMENT);

    let unmovedCount = 0;
    for (const node of baseGraph.nodes) {
      const prev = initial.positions.get(node.id)!;
      const curr = next.positions.get(node.id)!;
      if (Math.hypot(curr.x - prev.x, curr.y - prev.y) < 1) {
        unmovedCount += 1;
      }
    }
    expect(unmovedCount / baseGraph.nodes.length).toBeGreaterThanOrEqual(0.95);
  });

  it('auto-activates left-to-right causal flow for Conditional Access sign-in investigation', () => {
    const graph: TenantGraph = {
      nodes: [
        { id: 'user:mark', type: 'user', label: 'Mark Scout' },
        { id: 'networkLocation:kier', type: 'networkLocation', label: 'Kier, US' },
        { id: 'signInEvent:blocked-1', type: 'signInEvent', label: 'Failure / Macrodata Refiner' },
        { id: 'device:iphone', type: 'device', label: 'MARK-OUTIE-iPhone' },
        { id: 'cloudApp:mdr', type: 'cloudApp', label: 'Macrodata Refiner' },
        { id: 'conditionalAccessPolicy:block', type: 'conditionalAccessPolicy', label: 'Block outie BYOD' },
        { id: 'conditionalAccessPolicy:eval', type: 'conditionalAccessPolicy', label: 'Require compliant device' },
      ],
      edges: [
        { id: 'e1', source: 'user:mark', target: 'signInEvent:blocked-1', type: 'signedIn' },
        { id: 'e2', source: 'networkLocation:kier', target: 'signInEvent:blocked-1', type: 'signedIn' },
        { id: 'e3', source: 'user:mark', target: 'device:iphone', type: 'primaryUser' },
        { id: 'e4', source: 'signInEvent:blocked-1', target: 'cloudApp:mdr', type: 'accessed' },
        { id: 'e5', source: 'signInEvent:blocked-1', target: 'conditionalAccessPolicy:block', type: 'blockedBy' },
        { id: 'e6', source: 'signInEvent:blocked-1', target: 'conditionalAccessPolicy:eval', type: 'evaluatedPolicy' },
      ],
    };

    expect(
      resolveLayoutMode(graph, {
        centralNodeId: 'signInEvent:blocked-1',
        layoutMode: 'auto',
        selectedNodeId: 'signInEvent:blocked-1',
      }),
    ).toBe('causalFlow');

    const layout = layoutGraph(graph, {
      centralNodeId: 'signInEvent:blocked-1',
      layoutMode: 'auto',
      selectedNodeId: 'signInEvent:blocked-1',
    });

    const userX = layout.positions.get('user:mark')!.x;
    const locX = layout.positions.get('networkLocation:kier')!.x;
    const eventX = layout.positions.get('signInEvent:blocked-1')!.x;
    const deviceX = layout.positions.get('device:iphone')!.x;
    const appX = layout.positions.get('cloudApp:mdr')!.x;
    const blockPos = layout.positions.get('conditionalAccessPolicy:block')!;
    const evalPos = layout.positions.get('conditionalAccessPolicy:eval')!;

    expect(userX).toBeLessThan(eventX);
    expect(locX).toBeLessThan(eventX);
    expect(eventX).toBeLessThan(deviceX);
    expect(eventX).toBeLessThan(appX);
    expect(appX).toBeLessThan(blockPos.x);
    expect(blockPos.y).toBeGreaterThan(evalPos.y);
    expect(layout.laneGuides).toHaveLength(4);
  });

  it('auto-activates strict left-to-right causal flow for PathFinder traces', () => {
    const graph: TenantGraph = {
      nodes: [
        { id: 'user:mark', type: 'user', label: 'Mark Scout' },
        { id: 'group:mdr', type: 'group', label: 'Macrodata Refinement' },
        { id: 'appAssignment:1', type: 'appAssignment', label: 'Required' },
        { id: 'app:refiner', type: 'app', label: 'Macrodata Refiner' },
        { id: 'device:win11', type: 'device', label: 'MDR-MARK-WIN11' },
      ],
      edges: [
        { id: 'e1', source: 'user:mark', target: 'group:mdr', type: 'memberOf' },
        { id: 'e2', source: 'appAssignment:1', target: 'group:mdr', type: 'target' },
        { id: 'e3', source: 'app:refiner', target: 'appAssignment:1', type: 'assignment' },
        { id: 'e4', source: 'user:mark', target: 'device:win11', type: 'primaryUser' },
      ],
    };

    const path = ['user:mark', 'group:mdr', 'appAssignment:1', 'app:refiner'];
    const layout = layoutGraph(graph, {
      activePathNodeIds: path,
      centralNodeId: 'user:mark',
      layoutMode: 'auto',
      selectedNodeId: 'user:mark',
    });

    expect(layout.mode).toBe('causalFlow');
    for (let i = 0; i < path.length - 1; i += 1) {
      const current = layout.positions.get(path[i])!;
      const next = layout.positions.get(path[i + 1])!;
      expect(current.x).toBeLessThan(next.x);
      expect(current.y).toBeCloseTo(0, 5);
    }
  });

  it('produces identical coordinates regardless of node and edge input order', () => {
    const graph = makeStressGraph(90, 150);
    const reversed: TenantGraph = {
      nodes: [...graph.nodes].reverse(),
      edges: [...graph.edges].reverse(),
    };

    const first = layoutGraph(graph, { centralNodeId: 'user:0', layoutMode: 'hopRing' });
    const second = layoutGraph(reversed, { centralNodeId: 'user:0', layoutMode: 'hopRing' });

    for (const node of graph.nodes) {
      const a = first.positions.get(node.id)!;
      const b = second.positions.get(node.id)!;
      expect(a.x).toBeCloseTo(b.x, 5);
      expect(a.y).toBeCloseTo(b.y, 5);
    }
  });
});

function makeStressGraph(nodeCount: number, edgeCount: number): TenantGraph {
  const nodes: TenantNode[] = [
    { id: 'user:0', type: 'user', label: 'Primary Admin' },
    { id: 'group:all-users', type: 'group', label: 'All users', metadata: { virtual: true } },
    { id: 'group:all-devices', type: 'group', label: 'All devices', metadata: { virtual: true } },
  ];

  const types: TenantNode['type'][] = [
    'user',
    'group',
    'device',
    'app',
    'appAssignment',
    'compliancePolicy',
    'settingsCatalogPolicy',
    'assignmentFilter',
  ];

  for (let i = 3; i < nodeCount; i += 1) {
    const type = types[i % types.length];
    nodes.push({ id: `${type}:${i}`, type, label: `${type} ${i}` });
  }

  const edges: TenantEdge[] = [];
  const seen = new Set<string>();
  const addEdge = (source: string, target: string, type: TenantEdge['type']) => {
    const id = `${source}->${target}:${type}`;
    if (source === target || seen.has(id)) return;
    seen.add(id);
    edges.push({ id, source, target, type });
  };

  for (let i = 1; i < Math.min(nodeCount, 24); i += 1) {
    addEdge('user:0', nodes[i].id, 'memberOf');
  }
  for (let i = 3; i < nodeCount && edges.length < edgeCount; i += 1) {
    addEdge(nodes[i % 18].id, nodes[i].id, 'assignment');
    if (i % 5 === 0) {
      addEdge('group:all-users', nodes[i].id, 'target');
    }
    if (i % 7 === 0) {
      addEdge('group:all-devices', nodes[i].id, 'target');
    }
  }

  let cursor = 1;
  while (edges.length < edgeCount) {
    const source = nodes[cursor % nodeCount].id;
    const target = nodes[(cursor * 13 + 7) % nodeCount].id;
    addEdge(source, target, 'target');
    cursor += 1;
  }

  return { nodes, edges };
}

function minRadiusForIds(positions: ReadonlyMap<string, THREE.Vector3>, ids: string[]): number {
  return Math.min(...ids.map((id) => {
    const p = positions.get(id)!;
    return Math.hypot(p.x, p.y);
  }));
}

function maxRadiusForIds(positions: ReadonlyMap<string, THREE.Vector3>, ids: string[]): number {
  return Math.max(...ids.map((id) => {
    const p = positions.get(id)!;
    return Math.hypot(p.x, p.y);
  }));
}
