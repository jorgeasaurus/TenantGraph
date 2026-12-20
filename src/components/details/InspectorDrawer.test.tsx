import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GraphClient } from '../../graph/client';
import type { TenantNode } from '../../models/tenantGraph';
import { InspectorDrawer } from './InspectorDrawer';
import { entraUrlForNode, intuneUrlForNode } from './inspectorLinks';

const dummyClient: GraphClient = {
  get: async () => ({} as never),
  getPage: async () => ({ value: [] }),
  getPaged: async () => [],
  getDataUrl: async () => '',
};

describe('InspectorDrawer deep links and tabs', () => {
  it('generates distinct Intune and Entra deep links per object type', () => {
    const user: TenantNode = { id: 'user:u-1', type: 'user', label: 'Mark Scout' };
    const device: TenantNode = { id: 'device:d-1', type: 'device', label: 'MDR-WIN-01' };
    const app: TenantNode = { id: 'app:a-1', type: 'app', label: 'Kier Keeper' };
    const caPolicy: TenantNode = {
      id: 'conditionalAccessPolicy:ca-1',
      type: 'conditionalAccessPolicy',
      label: 'Block BYOD',
    };

    expect(entraUrlForNode(user)).toContain('userId/u-1');
    expect(entraUrlForNode(caPolicy)).toContain('policyId/ca-1');
    expect(intuneUrlForNode(device)).toContain('mdmDeviceId/d-1');
    expect(intuneUrlForNode(app)).toContain('appId/a-1');
    expect(intuneUrlForNode(device)).not.toBe(intuneUrlForNode(app));
  });

  it('renders unified 4-tab drawer with severity counts, exclusions, clickable findings, and Markdown/JSON copy', () => {
    const node: TenantNode = { id: 'app:kier', type: 'app', label: 'Kier Keeper', subtitle: 'iOS app' };
    const html = renderToStaticMarkup(
      <InspectorDrawer
        activeTab="overview"
        adminImpact={{
          blastRadius: { users: 5, devices: 3, groups: 1, apps: 1, policies: 2, filters: 1, scopeTags: 1 },
          exclusions: {
            excludedTargets: ['Executive Bypass'],
            filterInclusions: ['Corporate iOS'],
            filterExclusions: [],
          },
          findings: [
            {
              id: 'f1',
              severity: 'warning',
              title: 'All users assignment target',
              detail: 'Broad target review needed.',
              nodeId: 'group:all-users',
            },
          ],
          recentChanges: [],
          severityCounts: { critical: 0, warning: 1, info: 0 },
          summary: 'Kier Keeper touches 5 users.',
        }}
        busy={false}
        client={dummyClient}
        depth={1}
        expansion={{ canExpand: true, label: 'Expand 1-hop' }}
        graph={{ nodes: [node], edges: [] }}
        impactMetrics={[{ label: 'users', value: 5 }]}
        pathCandidates={[]}
        selectedNode={node}
        onClearPath={() => undefined}
        onClose={() => undefined}
        onCopyEvidence={() => undefined}
        onCopyEvidenceJson={() => undefined}
        onCopyText={() => undefined}
        onExpand={() => undefined}
        onFocusPathStep={() => undefined}
        onPathTargetChange={() => undefined}
        onProjectSignInEvent={() => undefined}
        onSelectNode={() => undefined}
        onSetDepth={() => undefined}
        onTabChange={() => undefined}
      />,
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('Overview');
    expect(html).toContain('Links');
    expect(html).toContain('Path');
    expect(html).toContain('Sign-ins');
    expect(html).toContain('scope tags');
    expect(html).toContain('⊘ Excludes Executive Bypass');
    expect(html).toContain('+ Filter include: Corporate iOS');
    expect(html).toContain('admin-finding clickable warning');
    expect(html).toContain('Copy Evidence');
    expect(html).toContain('Copy JSON');
  });
});
