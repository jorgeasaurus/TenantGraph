import {
  relationshipTypeLabels,
  tenantRelationshipTypes,
  type TenantNode,
  type TenantRelationshipType,
} from '../../models/tenantGraph';
import { nodeColors } from '../../utils/graphUtils';
import { readableObjectType } from '../../utils/readableGraph';
import { graphZoneDefinitions, sidebarTypeSections, type GraphZoneId } from '../../utils/typePresentation';
import type { QuickLensId, WorkspaceViewMode } from './workspaceReducer';

export function isTextEntryTarget(
  target: {
    closest?: (selector: string) => unknown;
    isContentEditable?: boolean;
    tagName?: string;
  } | null,
): boolean {
  if (!target) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  return Boolean(
    target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'),
  );
}

export function shouldTriggerRemoteSearch(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  return !(
    lower.startsWith('>') ||
    lower.startsWith('#') ||
    lower.startsWith('path:') ||
    lower.startsWith('rel:') ||
    trimmed.includes('->')
  );
}

export function createDebouncedSearchScheduler(delayMs = 180) {
  let lastDispatchedQuery: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return {
    cancel,
    reset() {
      cancel();
      lastDispatchedQuery = null;
    },
    schedule(open: boolean, query: string, run: (trimmed: string) => void) {
      cancel();
      if (!open) {
        lastDispatchedQuery = null;
        return;
      }
      const trimmed = query.trim();
      if (!trimmed) {
        lastDispatchedQuery = null;
        return;
      }
      if (!shouldTriggerRemoteSearch(trimmed) || lastDispatchedQuery === trimmed) {
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        lastDispatchedQuery = trimmed;
        run(trimmed);
      }, delayMs);
    },
    runImmediate(query: string, run: (trimmed: string) => void) {
      cancel();
      const trimmed = query.trim();
      if (!trimmed) {
        return;
      }
      lastDispatchedQuery = trimmed;
      run(trimmed);
    },
  };
}

export type OmniboxItem =
  | {
      id: string;
      kind: 'node';
      label: string;
      subtitle: string;
      badge: string;
      color: string;
      node: TenantNode;
    }
  | {
      id: string;
      kind: 'command';
      label: string;
      subtitle: string;
      shortcut?: string;
      run: () => void;
    }
  | {
      id: string;
      kind: 'path';
      label: string;
      subtitle: string;
      sourceId: string;
      targetId: string;
    }
  | {
      id: string;
      kind: 'filter';
      label: string;
      subtitle: string;
      active: boolean;
      run: () => void;
    };

export function buildOmniboxItems({
  allNodes,
  depth,
  focusDepth,
  query,
  relationshipFilter,
  results,
  selectedNode,
  typeFilter,
  viewMode,
  actions,
}: {
  allNodes: TenantNode[];
  depth: number;
  focusDepth: number;
  query: string;
  relationshipFilter: Record<string, boolean>;
  results: TenantNode[];
  selectedNode?: TenantNode;
  typeFilter: Record<string, boolean>;
  viewMode: WorkspaceViewMode;
  actions: {
    onApplyLens: (lens: QuickLensId) => void;
    onCopyEvidence: () => void;
    onFitGraph: () => void;
    onOpenSignIns: () => void;
    onResetFilters: () => void;
    onResetGraph: () => void;
    onResetView: () => void;
    onSetDepth: (depth: number) => void;
    onSetFocusDepth: (focusDepth: number) => void;
    onSetViewMode: (mode: WorkspaceViewMode) => void;
    onToggleRelationship: (type: TenantRelationshipType) => void;
    onToggleZoneTypes: (zoneId: GraphZoneId) => void;
  };
}): OmniboxItem[] {
  const trimmed = query.trim();
  const lower = trimmed.toLowerCase();

  // 1. Pathfinding intent: `path:` or `A -> B`
  if (lower.startsWith('path:') || lower.includes('->')) {
    const raw = lower.startsWith('path:') ? trimmed.slice(5).trim() : trimmed;
    const [fromRaw, toRaw] = raw.split('->').map((part) => part.trim());
    const items: OmniboxItem[] = [];

    if (toRaw !== undefined) {
      const fromMatches = fromRaw
        ? allNodes.filter((n) => n.label.toLowerCase().includes(fromRaw.toLowerCase())).slice(0, 3)
        : selectedNode
          ? [selectedNode]
          : allNodes.slice(0, 1);
      const toMatches = toRaw
        ? allNodes.filter((n) => n.label.toLowerCase().includes(toRaw.toLowerCase())).slice(0, 8)
        : allNodes.filter((n) => n.id !== fromMatches[0]?.id).slice(0, 8);

      for (const source of fromMatches) {
        for (const target of toMatches) {
          if (source.id === target.id) continue;
          items.push({
            id: `path:${source.id}:${target.id}`,
            kind: 'path',
            label: `${source.label} -> ${target.label}`,
            subtitle: `Trace why ${readableObjectType(target)} applies to ${readableObjectType(source)}`,
            sourceId: source.id,
            targetId: target.id,
          });
        }
      }
      return items.slice(0, 12);
    }

    if (selectedNode) {
      const targetQuery = fromRaw.toLowerCase();
      return allNodes
        .filter(
          (n) =>
            n.id !== selectedNode.id &&
            (!targetQuery ||
              n.label.toLowerCase().includes(targetQuery) ||
              readableObjectType(n).toLowerCase().includes(targetQuery)),
        )
        .slice(0, 12)
        .map((target) => ({
          id: `path:${selectedNode.id}:${target.id}`,
          kind: 'path',
          label: `${selectedNode.label} -> ${target.label}`,
          subtitle: `Trace path to ${readableObjectType(target)}`,
          sourceId: selectedNode.id,
          targetId: target.id,
        }));
    }
  }

  // 2. Quick filters intent: `#` or `rel:`
  if (lower.startsWith('#') || lower.startsWith('rel:')) {
    const filterTerm = lower.replace(/^(#|rel:)/, '').trim();
    const filterItems: OmniboxItem[] = [
      {
        id: 'lens:all',
        kind: 'filter',
        label: 'Reset all filters',
        subtitle: 'Show all object families and relationships',
        active: false,
        run: actions.onResetFilters,
      },
      {
        id: 'lens:blockedCa',
        kind: 'filter',
        label: 'Lens: Blocked Conditional Access',
        subtitle: 'Isolate users, devices, sign-in events, and CA policies',
        active: false,
        run: () => actions.onApplyLens('blockedCa'),
      },
      {
        id: 'lens:broadTargets',
        kind: 'filter',
        label: 'Lens: Broad Assignment Targets',
        subtitle: 'Focus groups, assignments, policies, and guardrails',
        active: false,
        run: () => actions.onApplyLens('broadTargets'),
      },
      {
        id: 'lens:noncompliant',
        kind: 'filter',
        label: 'Lens: Noncompliant Devices & Access',
        subtitle: 'Focus devices, compliance policies, and CA policies',
        active: false,
        run: () => actions.onApplyLens('noncompliant'),
      },
      ...sidebarTypeSections.map((section) => {
        const enabled = section.nodeTypes.some((type) => Boolean(typeFilter[type]));
        return {
          id: `zone:${section.id}`,
          kind: 'filter' as const,
          label: `Family: ${graphZoneDefinitions[section.id].label}`,
          subtitle: enabled ? 'Currently visible — press Enter to hide' : 'Currently hidden — press Enter to show',
          active: enabled,
          run: () => actions.onToggleZoneTypes(section.id),
        };
      }),
      ...tenantRelationshipTypes.map((rel) => {
        const enabled = Boolean(relationshipFilter[rel]);
        return {
          id: `rel:${rel}`,
          kind: 'filter' as const,
          label: `Relationship: ${relationshipTypeLabels[rel]}`,
          subtitle: enabled ? 'Visible — press Enter to hide' : 'Hidden — press Enter to show',
          active: enabled,
          run: () => actions.onToggleRelationship(rel),
        };
      }),
    ];

    return filterItems
      .filter((item) => !filterTerm || item.label.toLowerCase().includes(filterTerm))
      .slice(0, 14);
  }

  // 3. Commands intent: `>` or matched commands
  const commands: OmniboxItem[] = [
    {
      id: 'cmd:mode-topology',
      kind: 'command',
      label: 'Switch to Topology View',
      subtitle: viewMode === 'topology' ? 'Active mode' : 'Full interactive relationship canvas',
      run: () => actions.onSetViewMode('topology'),
    },
    {
      id: 'cmd:mode-flow',
      kind: 'command',
      label: 'Switch to Causal Flow View',
      subtitle: viewMode === 'flow' ? 'Active mode' : 'Inspect CA sign-in and assignment chains',
      run: () => actions.onSetViewMode('flow'),
    },
    {
      id: 'cmd:mode-hygiene',
      kind: 'command',
      label: 'Open Assignment Hygiene Audit',
      subtitle: 'Review broad targets, noncompliant devices, and recent changes',
      run: () => actions.onSetViewMode('hygiene'),
    },
    {
      id: 'cmd:copy-evidence',
      kind: 'command',
      label: 'Copy Investigation Evidence',
      subtitle: 'Copy blast radius, findings, and change signals to clipboard',
      shortcut: 'C',
      run: actions.onCopyEvidence,
    },
    {
      id: 'cmd:open-signins',
      kind: 'command',
      label: 'Investigate Sign-Ins & Conditional Access',
      subtitle: selectedNode ? `Open sign-in logs for ${selectedNode.label}` : 'Open sign-in logs in inspector',
      run: actions.onOpenSignIns,
    },
    {
      id: 'cmd:fit',
      kind: 'command',
      label: 'Fit Graph to Viewport',
      subtitle: 'Center all visible objects in canvas',
      shortcut: 'F',
      run: actions.onFitGraph,
    },
    {
      id: 'cmd:reset-view',
      kind: 'command',
      label: 'Reset Camera View',
      subtitle: 'Return camera to default overview angle',
      shortcut: 'R',
      run: actions.onResetView,
    },
    {
      id: 'cmd:reset-graph',
      kind: 'command',
      label: 'Reset Tenant Graph',
      subtitle: 'Reload overview and restore default filters',
      run: actions.onResetGraph,
    },
    {
      id: 'cmd:focus-cycle',
      kind: 'command',
      label: `Cycle Focus Depth (Current: ${focusDepth === 0 ? 'Off' : `${focusDepth}-Hop`})`,
      subtitle: 'Limit canvas to direct or 2-hop neighborhood around selection',
      run: () => actions.onSetFocusDepth((focusDepth + 1) % 3),
    },
    {
      id: 'cmd:expand-depth',
      kind: 'command',
      label: `Cycle Expansion Depth (Current: ${depth} hop${depth === 1 ? '' : 's'})`,
      subtitle: 'Controls how many hops Expand fetches from Microsoft Graph',
      run: () => actions.onSetDepth((depth % 3) + 1),
    },
    {
      id: 'cmd:lens-blocked',
      kind: 'command',
      label: 'Quick Lens: Blocked Conditional Access',
      subtitle: 'Filter graph to sign-in & CA policy relationships',
      run: () => actions.onApplyLens('blockedCa'),
    },
    {
      id: 'cmd:lens-broad',
      kind: 'command',
      label: 'Quick Lens: Broad Assignment Targets',
      subtitle: 'Highlight tenant-wide targets, assignments, and guardrails',
      run: () => actions.onApplyLens('broadTargets'),
    },
  ];

  if (lower.startsWith('>')) {
    const cmdTerm = lower.slice(1).trim();
    return commands.filter(
      (cmd) =>
        !cmdTerm ||
        cmd.label.toLowerCase().includes(cmdTerm) ||
        cmd.subtitle.toLowerCase().includes(cmdTerm),
    );
  }

  // 4. Default unified view: matched objects first + matching commands/lenses
  const nodeItems: OmniboxItem[] = results.slice(0, trimmed ? 12 : 8).map((node) => ({
    id: `node:${node.id}`,
    kind: 'node',
    label: node.label,
    subtitle: node.subtitle || readableObjectType(node),
    badge: readableObjectType(node),
    color: nodeColors[node.type] ?? '#64748b',
    node,
  }));

  const matchingCommands = trimmed
    ? commands
        .filter((cmd) => cmd.label.toLowerCase().includes(lower) || cmd.subtitle.toLowerCase().includes(lower))
        .slice(0, 4)
    : commands.slice(0, 5);

  return [...nodeItems, ...matchingCommands];
}
