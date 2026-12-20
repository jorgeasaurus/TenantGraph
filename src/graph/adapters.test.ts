import { describe, expect, it } from 'vitest';
import { assignmentsToGraph } from './adapters';
import { mergeTenantGraphs } from '../utils/graphUtils';

describe('assignment adapter inclusion, exclusion, and filter-mode semantics', () => {
  it('distinguishes exclusionGroupAssignmentTarget from groupAssignmentTarget', () => {
    const owner = { id: 'compliancePolicy:win-baseline', type: 'compliancePolicy' as const, label: 'Windows Baseline' };
    const graph = assignmentsToGraph(owner, [
      {
        id: 'assign-include',
        intent: 'required',
        target: {
          '@odata.type': '#microsoft.graph.groupAssignmentTarget',
          groupId: 'grp-prod',
        },
      },
      {
        id: 'assign-exclude',
        intent: 'required',
        target: {
          '@odata.type': '#microsoft.graph.exclusionGroupAssignmentTarget',
          groupId: 'grp-breakglass',
        },
      },
    ]);

    const includeEdge = graph.edges.find((e) => e.type === 'target' && e.target === 'group:grp-prod');
    const excludeEdge = graph.edges.find((e) => e.type === 'target' && e.target === 'group:grp-breakglass');

    expect(includeEdge).toMatchObject({
      label: 'Target',
      metadata: { intent: 'required', targetMode: 'include' },
    });
    expect(excludeEdge).toMatchObject({
      label: 'Excludes',
      metadata: { intent: 'required', targetMode: 'exclude' },
    });
  });

  it('preserves distinct include and exclude filter modes on edges sharing one assignmentFilter node', () => {
    const policyA = { id: 'compliancePolicy:a', type: 'compliancePolicy' as const, label: 'Policy A' };
    const policyB = { id: 'compliancePolicy:b', type: 'compliancePolicy' as const, label: 'Policy B' };

    const graphA = assignmentsToGraph(policyA, [
      {
        id: 'a-1',
        intent: 'required',
        target: {
          '@odata.type': '#microsoft.graph.allDevicesAssignmentTarget',
          deviceAndAppManagementAssignmentFilterId: 'filter-shared',
          deviceAndAppManagementAssignmentFilterType: 'include',
        },
      },
    ]);
    const graphB = assignmentsToGraph(policyB, [
      {
        id: 'b-1',
        intent: 'required',
        target: {
          '@odata.type': '#microsoft.graph.allDevicesAssignmentTarget',
          deviceAndAppManagementAssignmentFilterId: 'filter-shared',
          deviceAndAppManagementAssignmentFilterType: 'exclude',
        },
      },
    ]);

    const merged = mergeTenantGraphs(
      {
        nodes: [{ id: 'assignmentFilter:filter-shared', type: 'assignmentFilter', label: 'Shared Filter', metadata: { platform: 'windows10AndLater' } }],
        edges: [],
      },
      graphA,
      graphB,
    );

    const filterEdges = merged.edges.filter((edge) => edge.type === 'filteredBy');
    expect(filterEdges).toHaveLength(2);
    expect(filterEdges.find((e) => e.source.includes('a-1'))).toMatchObject({
      label: 'Included by filter',
      metadata: { filterMode: 'include' },
    });
    expect(filterEdges.find((e) => e.source.includes('b-1'))).toMatchObject({
      label: 'Excluded by filter',
      metadata: { filterMode: 'exclude' },
    });
  });
});
