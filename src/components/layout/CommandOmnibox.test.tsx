import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TenantNode } from '../../models/tenantGraph';
import { defaultRelationshipFilter, defaultTypeFilter } from '../../utils/graphUtils';
import { CommandOmnibox } from './CommandOmnibox';
import {
  buildOmniboxItems,
  createDebouncedSearchScheduler,
  shouldTriggerRemoteSearch,
} from './omniboxItems';

afterEach(() => {
  vi.useRealTimers();
});

const sampleNodes: TenantNode[] = [
  { id: 'user:mark', type: 'user', label: 'Mark Scout', subtitle: 'mark.scout@lumon.example' },
  { id: 'group:mdr', type: 'group', label: 'Macrodata Refinement' },
  { id: 'app:kier', type: 'app', label: 'Kier Keeper' },
];

const noopActions = {
  onApplyLens: vi.fn(),
  onCopyEvidence: vi.fn(),
  onFitGraph: vi.fn(),
  onOpenSignIns: vi.fn(),
  onResetFilters: vi.fn(),
  onResetGraph: vi.fn(),
  onResetView: vi.fn(),
  onSetDepth: vi.fn(),
  onSetFocusDepth: vi.fn(),
  onSetViewMode: vi.fn(),
  onToggleRelationship: vi.fn(),
  onToggleZoneTypes: vi.fn(),
};

describe('CommandOmnibox item builder', () => {
  it('routes > prefix exclusively to commands', () => {
    const items = buildOmniboxItems({
      allNodes: sampleNodes,
      depth: 1,
      focusDepth: 0,
      query: '> copy',
      relationshipFilter: defaultRelationshipFilter(),
      results: sampleNodes,
      selectedNode: sampleNodes[0],
      typeFilter: defaultTypeFilter(),
      viewMode: 'topology',
      actions: noopActions,
    });

    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === 'command')).toBe(true);
    expect(items.some((item) => item.label === 'Copy Investigation Evidence')).toBe(true);
  });

  it('routes path: and A -> B syntax to pathfinding items', () => {
    const items = buildOmniboxItems({
      allNodes: sampleNodes,
      depth: 1,
      focusDepth: 0,
      query: 'Mark -> Kier',
      relationshipFilter: defaultRelationshipFilter(),
      results: sampleNodes,
      selectedNode: sampleNodes[0],
      typeFilter: defaultTypeFilter(),
      viewMode: 'topology',
      actions: noopActions,
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'path',
      sourceId: 'user:mark',
      targetId: 'app:kier',
    });
  });

  it('routes # prefix to quick lenses and family filters', () => {
    const items = buildOmniboxItems({
      allNodes: sampleNodes,
      depth: 1,
      focusDepth: 0,
      query: '#blocked',
      relationshipFilter: defaultRelationshipFilter(),
      results: sampleNodes,
      selectedNode: sampleNodes[0],
      typeFilter: defaultTypeFilter(),
      viewMode: 'topology',
      actions: noopActions,
    });

    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === 'filter')).toBe(true);
    expect(items.some((item) => item.label.includes('Blocked Conditional Access'))).toBe(true);
  });

  it('renders accessible dialog + combobox + listbox markup when open', () => {
    const html = renderToStaticMarkup(
      <CommandOmnibox
        allNodes={sampleNodes}
        depth={1}
        focusDepth={0}
        open
        relationshipFilter={defaultRelationshipFilter()}
        results={sampleNodes}
        searchTerm="Kier"
        searching={false}
        selectedNode={sampleNodes[0]}
        typeFilter={defaultTypeFilter()}
        viewMode="topology"
        onApplyLens={() => undefined}
        onClose={() => undefined}
        onCopyEvidence={() => undefined}
        onFitGraph={() => undefined}
        onOpenSignIns={() => undefined}
        onPinPath={() => undefined}
        onResetFilters={() => undefined}
        onResetGraph={() => undefined}
        onResetView={() => undefined}
        onRunSearch={() => undefined}
        onSearchTermChange={() => undefined}
        onSelectNode={() => undefined}
        onSetDepth={() => undefined}
        onSetFocusDepth={() => undefined}
        onSetViewMode={() => undefined}
        onToggleRelationship={() => undefined}
        onToggleZoneTypes={() => undefined}
      />,
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('role="listbox"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('Kier Keeper');
  });

  it('C1: debounced search fires once per unique query and does not loop on parent re-renders', () => {
    vi.useFakeTimers();
    const onRunSearch = vi.fn();
    const scheduler = createDebouncedSearchScheduler(180);

    scheduler.schedule(true, 'mark', onRunSearch);
    vi.advanceTimersByTime(180);
    expect(onRunSearch).toHaveBeenCalledTimes(1);
    expect(onRunSearch).toHaveBeenCalledWith('mark');

    // Simulating repeated parent re-renders with identical query must NOT re-fire search
    scheduler.schedule(true, 'mark', onRunSearch);
    scheduler.schedule(true, '  mark  ', onRunSearch);
    vi.advanceTimersByTime(1000);
    expect(onRunSearch).toHaveBeenCalledTimes(1);

    // Command/filter/path prefixes do not trigger remote Graph search
    expect(shouldTriggerRemoteSearch('> copy')).toBe(false);
    expect(shouldTriggerRemoteSearch('#blocked')).toBe(false);
    expect(shouldTriggerRemoteSearch('path: kier')).toBe(false);
    expect(shouldTriggerRemoteSearch('Mark -> Kier')).toBe(false);
    scheduler.schedule(true, '> copy', onRunSearch);
    vi.advanceTimersByTime(500);
    expect(onRunSearch).toHaveBeenCalledTimes(1);

    // Closing and reopening allows the same query to run fresh once
    scheduler.schedule(false, 'mark', onRunSearch);
    scheduler.schedule(true, 'mark', onRunSearch);
    vi.advanceTimersByTime(180);
    expect(onRunSearch).toHaveBeenCalledTimes(2);
  });
});
