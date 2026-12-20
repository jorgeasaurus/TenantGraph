import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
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
  });
});
