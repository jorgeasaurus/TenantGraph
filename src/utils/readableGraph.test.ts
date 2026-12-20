import { describe, expect, it } from 'vitest';
import type { TenantEdge, TenantGraph, TenantNode } from '../models/tenantGraph';
import { describeReadableRelationship, explainReadablePath, readablePathCandidates } from './readableGraph';

describe('readable graph semantics & performance', () => {
  it('describes exclusion targets, filter modes, and report-only blocks distinctly', () => {
    const assignment: TenantNode = { id: 'appAssignment:1', type: 'appAssignment', label: 'Required (Exclude)' };
    const group: TenantNode = { id: 'group:1', type: 'group', label: 'Break Glass' };
    const filter: TenantNode = { id: 'assignmentFilter:1', type: 'assignmentFilter', label: 'Personal BYOD' };
    const signIn: TenantNode = { id: 'signInEvent:1', type: 'signInEvent', label: 'Failure / Portal' };
    const ca: TenantNode = { id: 'conditionalAccessPolicy:1', type: 'conditionalAccessPolicy', label: 'Block Legacy' };

    expect(
      describeReadableRelationship(
        { id: 'e1', source: assignment.id, target: group.id, type: 'target', label: 'Excludes', metadata: { targetMode: 'exclude' } },
        assignment,
        group,
      ).sentence,
    ).toBe('Required (Exclude) excludes Break Glass.');

    expect(
      describeReadableRelationship(
        { id: 'e2', source: assignment.id, target: filter.id, type: 'filteredBy', metadata: { filterMode: 'exclude' } },
        assignment,
        filter,
      ).sentence,
    ).toBe('Personal BYOD excludes matching devices from Required (Exclude).');

    expect(
      describeReadableRelationship(
        { id: 'e3', source: signIn.id, target: ca.id, type: 'evaluatedPolicy', metadata: { caOutcome: 'reportOnlyFailure' } },
        signIn,
        ca,
      ).sentence,
    ).toBe('Block Legacy would have blocked Failure / Portal in report-only mode.');
  });

  it('computes readablePathCandidates on a 260-node / 520-edge graph via single BFS in < 50ms', () => {
    const types: TenantNode['type'][] = ['user', 'group', 'device', 'app', 'compliancePolicy'];
    const nodes: TenantNode[] = Array.from({ length: 260 }, (_, index) => ({
      id: `${types[index % types.length]}:${index}`,
      label: `Node ${index}`,
      type: types[index % types.length],
    }));
    const edges: TenantEdge[] = [];
    for (let i = 0; i < 200; i += 1) {
      edges.push({ id: `chain-${i}`, source: nodes[i].id, target: nodes[i + 1].id, type: 'memberOf' });
    }
    for (let i = 0; i < 320; i += 1) {
      edges.push({
        id: `cross-${i}`,
        source: nodes[i % 150].id,
        target: nodes[(i * 7 + 13) % 200].id,
        type: 'assignment',
      });
    }
    const graph: TenantGraph = { nodes, edges };

    // Warm up JIT / Intl.Collator
    readablePathCandidates({ nodes: nodes.slice(0, 4), edges: edges.slice(0, 3) }, nodes[0]);

    let edgeIteratorCalls = 0;
    const instrumentedEdges = new Proxy(edges, {
      get(target, prop, receiver) {
        if (prop === Symbol.iterator) {
          edgeIteratorCalls += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const instrumentedGraph: TenantGraph = { nodes, edges: instrumentedEdges };

    const started = performance.now();
    const candidates = readablePathCandidates(instrumentedGraph, nodes[0]);
    const elapsedMs = performance.now() - started;

    // Single BFS traverses graph.edges exactly once instead of O(V) times
    expect(edgeIteratorCalls).toBe(1);
    expect(elapsedMs).toBeLessThan(50);
    expect(candidates.length).toBe(40);
    for (const candidate of candidates.slice(0, 5)) {
      expect(explainReadablePath(graph, nodes[0].id, candidate.id)).toBeDefined();
    }
    // Nodes 201..259 are disconnected and must not appear
    expect(candidates.some((c) => Number(c.id.split(':')[1]) > 200)).toBe(false);
  });
});
