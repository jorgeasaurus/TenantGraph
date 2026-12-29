import { describe, expect, it } from 'vitest';
import { assignmentsToGraph, mobileAppToNode } from './adapters';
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
    expect(merged.nodes.find((n) => n.id === 'assignmentFilter:filter-shared')?.label).toBe('Shared Filter');
  });

  it('preserves real group metadata and exclusion edge semantics during mergeTenantGraphs', () => {
    const owner = { id: 'app:kier', type: 'app' as const, label: 'Kier Keeper' };
    const existingGroup = {
      id: 'group:grp-shared',
      type: 'group' as const,
      label: 'Macrodata Refinement',
      subtitle: 'Security group',
      raw: { id: 'grp-shared', displayName: 'Macrodata Refinement' },
      metadata: { securityEnabled: true },
    };

    const assignmentGraph = assignmentsToGraph(owner, [
      {
        id: 'assign-1',
        intent: 'required',
        target: {
          '@odata.type': '#microsoft.graph.groupAssignmentTarget',
          groupId: 'grp-shared',
        },
      },
      {
        id: 'assign-2',
        intent: 'required',
        target: {
          '@odata.type': '#microsoft.graph.exclusionGroupAssignmentTarget',
          groupId: 'grp-shared',
        },
      },
    ]);

    const merged = mergeTenantGraphs({ nodes: [existingGroup], edges: [] }, assignmentGraph);
    const mergedGroup = merged.nodes.find((node) => node.id === 'group:grp-shared');
    expect(mergedGroup?.label).toBe('Macrodata Refinement');
    expect(mergedGroup?.subtitle).toBe('Security group');
    expect(mergedGroup?.metadata).toMatchObject({ securityEnabled: true });

    // Edge merge preserves exclusion metadata when an incoming partial edge omits metadata,
    // and allows an explicit incoming targetMode: 'include' to update it cleanly
    const preservedPartial = mergeTenantGraphs(
      {
        nodes: [],
        edges: [
          {
            id: 'a->g:target',
            source: 'a',
            target: 'g',
            type: 'target',
            label: 'Excludes',
            metadata: { targetMode: 'exclude', filterMode: 'exclude' },
          },
        ],
      },
      {
        nodes: [],
        edges: [
          {
            id: 'a->g:target',
            source: 'a',
            target: 'g',
            type: 'target',
          },
        ],
      },
    );
    expect(preservedPartial.edges[0]).toMatchObject({
      label: 'Excludes',
      metadata: { targetMode: 'exclude', filterMode: 'exclude' },
    });

    const updatedExplicitInclude = mergeTenantGraphs(preservedPartial, {
      nodes: [],
      edges: [
        {
          id: 'a->g:target',
          source: 'a',
          target: 'g',
          type: 'target',
          label: 'Target',
          metadata: { targetMode: 'include' },
        },
      ],
    });
    expect(updatedExplicitInclude.edges[0]).toMatchObject({
      label: 'Target',
      metadata: { targetMode: 'include', filterMode: 'exclude' },
    });
  });
});

describe('mobileAppToNode raster MIME allowlist', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'IMAGE/PNG'])(
    'accepts allowed raster MIME type %s',
    (mimeType) => {
      const node = mobileAppToNode({
        id: 'app-raster',
        displayName: 'Raster App',
        largeIcon: {
          type: mimeType,
          value: 'aWNvbg==',
        },
      });

      expect(node.iconDataUrl).toBe(`data:${mimeType.toLowerCase()};base64,aWNvbg==`);
    },
  );

  it.each([
    'image/svg+xml',
    'image/svg+xml;charset=utf-8',
    'image/png;charset=utf-8',
    'image/x-icon',
    'text/html',
    'application/octet-stream',
  ])('rejects disallowed or parameterized MIME type %s', (mimeType) => {
    const node = mobileAppToNode({
      id: 'app-blocked',
      displayName: 'Blocked Icon App',
      largeIcon: {
        type: mimeType,
        value: 'aWNvbg==',
      },
    });

    expect(node.iconDataUrl).toBeUndefined();
  });
});
