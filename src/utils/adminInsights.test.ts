import { describe, expect, it } from 'vitest';
import type { TenantGraph } from '../models/tenantGraph';
import {
  analyzeAdminImpact,
  investigationSummaryJson,
  investigationSummaryText,
  recentChangeWindowDays,
} from './adminInsights';

const graph: TenantGraph = {
  nodes: [
    { id: 'user:adele', type: 'user', label: 'Adele Vance' },
    { id: 'device:surface', type: 'device', label: 'SURFACE-01', metadata: { compliance: 'noncompliant' } },
    { id: 'group:all-users', type: 'group', label: 'All users', metadata: { virtual: true } },
    { id: 'app:portal', type: 'app', label: 'Company Portal' },
    { id: 'appAssignment:portal-required', type: 'appAssignment', label: 'required', metadata: { intent: 'required' } },
    {
      id: 'settingsCatalogPolicy:security',
      type: 'settingsCatalogPolicy',
      label: 'Windows security baseline',
      metadata: { modified: new Date().toISOString() },
    },
  ],
  edges: [
    { id: 'user-device', source: 'user:adele', target: 'device:surface', type: 'primaryUser' },
    { id: 'app-assignment', source: 'app:portal', target: 'appAssignment:portal-required', type: 'assignment' },
    { id: 'assignment-target', source: 'appAssignment:portal-required', target: 'group:all-users', type: 'target' },
    { id: 'policy-target', source: 'settingsCatalogPolicy:security', target: 'group:all-users', type: 'assignment' },
  ],
};

describe('admin insights', () => {
  it('summarizes tenant hygiene, severity counts, and broad assignment findings', () => {
    const analysis = analyzeAdminImpact(graph, undefined);

    expect(analysis.blastRadius).toMatchObject({
      apps: 1,
      devices: 1,
      groups: 1,
      policies: 1,
      users: 1,
    });
    expect(analysis.severityCounts.critical).toBe(1);
    expect(analysis.severityCounts.warning).toBeGreaterThanOrEqual(2);
    expect(analysis.findings.map((finding) => finding.title)).toEqual(
      expect.arrayContaining([
        'SURFACE-01 is noncompliant',
        'All users assignment target',
        'required assignment needs review',
      ]),
    );
    expect(analysis.recentChanges[0]?.title).toBe('Windows security baseline changed recently');
  });

  it('enforces the unified 30-day recent change window', () => {
    expect(recentChangeWindowDays).toBe(30);
    const dayMs = 86_400_000;
    const withinWindow = new Date(Date.now() - 15 * dayMs).toISOString();
    const outsideWindow = new Date(Date.now() - 45 * dayMs).toISOString();
    const futureDate = new Date(Date.now() + 5 * dayMs).toISOString();

    const analysis = analyzeAdminImpact(
      {
        nodes: [
          {
            id: 'compliancePolicy:fresh',
            type: 'compliancePolicy',
            label: 'Fresh Policy',
            metadata: { modified: withinWindow },
          },
          {
            id: 'compliancePolicy:older',
            type: 'compliancePolicy',
            label: 'Older 45d Policy',
            metadata: { modified: outsideWindow },
          },
          {
            id: 'compliancePolicy:future',
            type: 'compliancePolicy',
            label: 'Future Policy',
            metadata: { modified: futureDate },
          },
        ],
        edges: [],
      },
      undefined,
    );

    expect(analysis.recentChanges.map((item) => item.title)).toContain('Fresh Policy changed recently');
    expect(analysis.recentChanges.map((item) => item.title)).not.toContain('Older 45d Policy changed recently');
    expect(analysis.recentChanges.map((item) => item.title)).not.toContain('Future Policy changed recently');
  });

  it('scopes blast radius to the selected object neighborhood', () => {
    const selected = graph.nodes.find((node) => node.id === 'app:portal');
    const analysis = analyzeAdminImpact(graph, selected);

    expect(analysis.summary).toContain('Company Portal currently touches');
    expect(analysis.blastRadius).toMatchObject({
      apps: 1,
      groups: 1,
      policies: 1,
      users: 0,
    });
    expect(analysis.findings.map((finding) => finding.title)).toContain('required assignment needs review');
  });

  it('does not let out-of-neighborhood nodes affect selected object findings', () => {
    const selected = graph.nodes.find((node) => node.id === 'app:portal');
    const analysis = analyzeAdminImpact(
      {
        nodes: [
          ...graph.nodes,
          { id: 'app:boundary', type: 'app', label: 'Boundary app' },
          { id: 'group:outside', type: 'group', label: 'All outside users', metadata: { virtual: true } },
        ],
        edges: [
          ...graph.edges,
          { id: 'group-boundary', source: 'group:all-users', target: 'app:boundary', type: 'assignment' },
          { id: 'boundary-outside', source: 'app:boundary', target: 'group:outside', type: 'assignment' },
        ],
      },
      selected,
    );

    expect(analysis.blastRadius.apps).toBe(2);
    expect(analysis.blastRadius.groups).toBe(1);
    expect(analysis.findings.map((finding) => finding.title)).not.toContain('All outside users assignment target');
  });

  it('exports structured Markdown ticket evidence and JSON evidence with exclusions, path, and CA metadata', () => {
    const graphWithExclusions: TenantGraph = {
      nodes: [
        ...graph.nodes,
        { id: 'group:execs', type: 'group', label: 'Executive Bypass' },
        { id: 'assignmentFilter:corp', type: 'assignmentFilter', label: 'Corporate Windows' },
      ],
      edges: [
        ...graph.edges,
        Object.assign(
          {
            id: 'assignment-exclude',
            source: 'appAssignment:portal-required',
            target: 'group:execs',
            type: 'target' as const,
            label: 'Excludes',
          },
          { metadata: { targetMode: 'exclude' } },
        ),
        Object.assign(
          {
            id: 'assignment-filter',
            source: 'appAssignment:portal-required',
            target: 'assignmentFilter:corp',
            type: 'filteredBy' as const,
          },
          { metadata: { filterMode: 'include' } },
        ),
      ],
    };

    const selected = graphWithExclusions.nodes.find((node) => node.id === 'app:portal');
    const analysis = analyzeAdminImpact(graphWithExclusions, selected);
    const context = {
      generatedAt: '2026-12-20T00:00:00.000Z',
      tracedPathSummary: 'Company Portal connects to All users in 2 hops.',
      tracedPathSteps: ['Company Portal --(Assignment)--> required', 'required --(Target)--> All users'],
      signInVerdict: 'Failure / CA blocked',
      correlationId: 'corr-1234',
    };

    const markdown = investigationSummaryText(graphWithExclusions, selected, analysis, context);
    expect(markdown).toContain('# Tenant Graph investigation: Company Portal (app)');
    expect(markdown).toContain('Blast radius: 0 users, 0 devices, 1 groups, 1 apps, 1 policies');
    expect(markdown).toContain('| Users | Devices | Groups | Apps | Policies | Filters | Scope Tags |');
    expect(markdown).toContain('Excluded targets: Executive Bypass');
    expect(markdown).toContain('Filter include rules: Corporate Windows');
    expect(markdown).toContain('Correlation ID: `corr-1234`');
    expect(markdown).toContain('## Traced Path');
    expect(markdown).toContain('[warning] required assignment needs review');

    const parsed = JSON.parse(investigationSummaryJson(graphWithExclusions, selected, analysis, context));
    expect(parsed.schemaVersion).toBe('1.0');
    expect(parsed.recentChangeWindowDays).toBe(30);
    expect(parsed.subject).toMatchObject({ id: 'app:portal', type: 'app', label: 'Company Portal' });
    expect(parsed.exclusions.excludedTargets).toContain('Executive Bypass');
    expect(parsed.exclusions.filterInclusions).toContain('Corporate Windows');
    expect(parsed.correlationId).toBe('corr-1234');
    expect(parsed.tracedPath.steps).toHaveLength(2);
  });

  it('excludes excluded targets and their downstream members from blast radius while reporting them separately', () => {
    const exclusionGraph: TenantGraph = {
      nodes: [
        { id: 'app:kier', type: 'app', label: 'Kier Keeper' },
        { id: 'appAssignment:a1', type: 'appAssignment', label: 'required (Exclude)', metadata: { intent: 'required', targetMode: 'exclude' } },
        { id: 'group:bypass', type: 'group', label: 'Emergency Bypass' },
        { id: 'user:breakglass', type: 'user', label: 'Break Glass Admin' },
        { id: 'appAssignment:a2', type: 'appAssignment', label: 'required', metadata: { intent: 'required', targetMode: 'include' } },
        { id: 'group:mdr', type: 'group', label: 'Macrodata Refinement' },
        { id: 'user:mark', type: 'user', label: 'Mark Scout' },
      ],
      edges: [
        { id: 'e1', source: 'app:kier', target: 'appAssignment:a1', type: 'assignment', metadata: { targetMode: 'exclude' } },
        { id: 'e2', source: 'appAssignment:a1', target: 'group:bypass', type: 'target', label: 'Excludes', metadata: { targetMode: 'exclude' } },
        { id: 'e3', source: 'group:bypass', target: 'user:breakglass', type: 'member' },
        { id: 'e4', source: 'app:kier', target: 'appAssignment:a2', type: 'assignment', metadata: { targetMode: 'include' } },
        { id: 'e5', source: 'appAssignment:a2', target: 'group:mdr', type: 'target', label: 'Target', metadata: { targetMode: 'include' } },
        { id: 'e6', source: 'group:mdr', target: 'user:mark', type: 'member' },
      ],
    };

    const selected = exclusionGraph.nodes.find((node) => node.id === 'app:kier');
    const analysis = analyzeAdminImpact(exclusionGraph, selected);

    expect(analysis.blastRadius.groups).toBe(1);
    expect(analysis.blastRadius.users).toBe(1);
    expect(analysis.exclusions.excludedTargets).toEqual(['Emergency Bypass']);
    expect(analysis.summary).toContain('1 excluded target reported separately');
  });

  it('escapes tenant-controlled Markdown characters and extracts correlationId from sign-in nodes', () => {
    const signInNode = {
      id: 'signInEvent:evt-1',
      type: 'signInEvent' as const,
      label: 'Failure | [Evil](https://bad)\n# Injected `code`',
      raw: { correlationId: 'raw-corr-999' },
      metadata: {
        result: 'Failure',
        ca: 'CA blocked',
      },
    };
    const maliciousGraph: TenantGraph = {
      nodes: [
        signInNode,
        { id: 'group:evil', type: 'group', label: 'Bypass | *Ops* _Team_' },
      ],
      edges: [
        {
          id: 'evt-excl',
          source: 'signInEvent:evt-1',
          target: 'group:evil',
          type: 'target',
          label: 'Excludes',
          metadata: { targetMode: 'exclude' },
        },
      ],
    };

    const analysis = analyzeAdminImpact(maliciousGraph, signInNode);
    const markdown = investigationSummaryText(maliciousGraph, signInNode, analysis, {
      generatedAt: '2026-12-20T00:00:00.000Z',
    });

    expect(markdown).not.toContain('\n# Injected');
    expect(markdown).toContain('\\| \\[Evil\\](https://bad) \\# Injected \\`code\\`');
    expect(markdown).toContain('Excluded targets: Bypass \\| \\*Ops\\* \\_Team\\_');
    expect(markdown).toContain('Correlation ID: `raw-corr-999`');

    const parsed = JSON.parse(investigationSummaryJson(maliciousGraph, signInNode, analysis));
    expect(parsed.correlationId).toBe('raw-corr-999');
  });

  it('keeps severity counts aligned with the full findings list (no silent truncation)', () => {
    const manyNoncompliant: TenantGraph = {
      nodes: Array.from({ length: 12 }, (_, index) => ({
        id: `device:d-${index}`,
        type: 'device' as const,
        label: `DEVICE-${index}`,
        metadata: { compliance: 'noncompliant' },
      })),
      edges: [],
    };

    const analysis = analyzeAdminImpact(manyNoncompliant, undefined);
    const totalFromCounts =
      analysis.severityCounts.critical +
      analysis.severityCounts.warning +
      analysis.severityCounts.info;

    expect(analysis.findings).toHaveLength(12);
    expect(analysis.severityCounts.critical).toBe(12);
    expect(totalFromCounts).toBe(analysis.findings.length);
  });
});
