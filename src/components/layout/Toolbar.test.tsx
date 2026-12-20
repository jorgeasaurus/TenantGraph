import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { sampleGuideSteps } from '../demo/sampleGuideSteps';
import { defaultRelationshipFilter, defaultTypeFilter } from '../../utils/graphUtils';
import { commandShortcutLabel } from '../../utils/platformShortcut';
import { LeftDrawer } from './LeftDrawer';
import { Toolbar } from './Toolbar';

const noop = () => undefined;

describe('Toolbar command bar', () => {
  it('renders h1 heading, omnibox trigger, breadcrumbs, and live tenant account links', () => {
    const html = renderToStaticMarkup(
      <Toolbar
        accountName="Adele Vance"
        activeFilterCount={2}
        breadcrumbs={[
          { kind: 'overview', label: 'Tenant overview' },
          { kind: 'node', id: 'user:adele', label: 'Adele Vance' },
        ]}
        breadcrumbStartIndex={0}
        canGoBack
        canGoForward={false}
        hygieneCriticalCount={1}
        hygieneWarningCount={2}
        inspectorOpen={false}
        leftDrawerTab={null}
        loading={false}
        searchTerm=""
        viewMode="topology"
        onJumpHistory={noop}
        onNavigateBack={noop}
        onNavigateForward={noop}
        onOpenOmnibox={noop}
        onSetViewMode={noop}
        onSignOut={noop}
        onToggleInspector={noop}
        onToggleLeftDrawer={noop}
      />,
    );

    expect(html).toContain('<h1>Tenant Graph</h1>');
    expect(html).toContain('Open command palette and search');
    expect(html).toContain('2 filtered');
    expect(html).toContain('Adele Vance');
    expect(html).toContain('Open Profile');
    expect(html).toContain('Switch Tenant');
    expect(html).toContain('Sign Out');
    expect(html).not.toContain('Exit Sample');
  });

  it('hides live tenant account links in sample mode', () => {
    const html = renderToStaticMarkup(
      <Toolbar
        accountName="Sample tenant / Lumon"
        activeFilterCount={0}
        breadcrumbs={[{ kind: 'overview', label: 'Tenant overview' }]}
        breadcrumbStartIndex={0}
        canGoBack={false}
        canGoForward={false}
        hygieneCriticalCount={0}
        hygieneWarningCount={0}
        inspectorOpen={false}
        isSampleTenant
        leftDrawerTab={null}
        loading={false}
        searchTerm=""
        viewMode="topology"
        onJumpHistory={noop}
        onNavigateBack={noop}
        onNavigateForward={noop}
        onOpenGuide={noop}
        onOpenOmnibox={noop}
        onSetViewMode={noop}
        onSignOut={noop}
        onToggleInspector={noop}
        onToggleLeftDrawer={noop}
      />,
    );

    expect(html).not.toContain('Open Profile');
    expect(html).not.toContain('Switch Tenant');
    expect(html).toContain('Exit Sample');
    expect(html).toContain('Open sample tenant tour');
    expect(html).toContain('toolbar-hygiene-btn');
  });

  it('aligns LeftDrawer hygiene tab count with severity counts and renders Show all toggle when >8 findings', () => {
    const findings = Array.from({ length: 12 }, (_, index) => ({
      id: `f-${index}`,
      severity: 'warning' as const,
      title: `Signal ${index}`,
      detail: 'Needs review',
      nodeId: `group:g-${index}`,
    }));

    const html = renderToStaticMarkup(
      <LeftDrawer
        activeLens="all"
        activeTab="hygiene"
        clusterSummaries={[]}
        depth={1}
        focusDepth={0}
        relationshipFilter={defaultRelationshipFilter()}
        tenantHygiene={{
          blastRadius: { users: 1, devices: 1, groups: 12, apps: 0, policies: 0, filters: 0, scopeTags: 0 },
          exclusions: { excludedTargets: [], filterInclusions: [], filterExclusions: [] },
          findings,
          recentChanges: [],
          severityCounts: { critical: 0, warning: 12, info: 0 },
          summary: '12 review signals found.',
        }}
        typeFilter={defaultTypeFilter()}
        viewMode="hygiene"
        warnings={[]}
        onApplyLens={noop}
        onClose={noop}
        onCopyTenantEvidence={noop}
        onResetFilters={noop}
        onSelectCluster={noop}
        onSelectFindingNode={noop}
        onSetDepth={noop}
        onSetFocusDepth={noop}
        onSetViewMode={noop}
        onSwitchTab={noop}
        onToggleRelationship={noop}
        onToggleType={noop}
      />,
    );

    expect(html).toContain('Hygiene (12)');
    expect(html).toContain('Showing 8 of 12');
    expect(html).toContain('Show all 12');
    expect(html).toContain('mobile-view-mode-card');
  });

  it('uses updated Vantage SVG canvas copy in sample guide and returns a valid platform shortcut hint', () => {
    const orientation = sampleGuideSteps.find((step) => step.id === 'orientation');
    expect(orientation?.body).not.toContain('Drag to rotate');
    expect(orientation?.body).toContain('+N');
    expect(orientation?.body).toContain('pin');
    expect(['⌘K', 'Ctrl+K']).toContain(commandShortcutLabel());
  });
});
