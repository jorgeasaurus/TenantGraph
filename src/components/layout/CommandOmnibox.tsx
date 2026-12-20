import {
  Clipboard,
  Command,
  Compass,
  Filter,
  GitBranch,
  Layers,
  Maximize2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TenantNode, TenantRelationshipType } from '../../models/tenantGraph';
import type { GraphZoneId } from '../../utils/typePresentation';
import { buildOmniboxItems, type OmniboxItem } from './omniboxItems';
import type { QuickLensId, WorkspaceViewMode } from './workspaceReducer';

type CommandOmniboxProps = {
  allNodes: TenantNode[];
  depth: number;
  focusDepth: number;
  open: boolean;
  relationshipFilter: Record<string, boolean>;
  results: TenantNode[];
  searchTerm: string;
  searching: boolean;
  selectedNode?: TenantNode;
  typeFilter: Record<string, boolean>;
  viewMode: WorkspaceViewMode;
  onApplyLens: (lens: QuickLensId) => void;
  onClose: () => void;
  onCopyEvidence: () => void;
  onFitGraph: () => void;
  onOpenSignIns: () => void;
  onPinPath: (sourceId: string, targetId: string) => void;
  onResetFilters: () => void;
  onResetGraph: () => void;
  onResetView: () => void;
  onRunSearch: (query?: string) => void;
  onSearchTermChange: (value: string) => void;
  onSelectNode: (nodeId: string, options?: { openInspector?: boolean; expandDepth?: number }) => void;
  onSetDepth: (depth: number) => void;
  onSetFocusDepth: (focusDepth: number) => void;
  onSetViewMode: (mode: WorkspaceViewMode) => void;
  onToggleRelationship: (type: TenantRelationshipType) => void;
  onToggleZoneTypes: (zoneId: GraphZoneId) => void;
};

export function CommandOmnibox({
  allNodes,
  depth,
  focusDepth,
  open,
  relationshipFilter,
  results,
  searchTerm,
  searching,
  selectedNode,
  typeFilter,
  viewMode,
  onApplyLens,
  onClose,
  onCopyEvidence,
  onFitGraph,
  onOpenSignIns,
  onPinPath,
  onResetFilters,
  onResetGraph,
  onResetView,
  onRunSearch,
  onSearchTermChange,
  onSelectNode,
  onSetDepth,
  onSetFocusDepth,
  onSetViewMode,
  onToggleRelationship,
  onToggleZoneTypes,
}: CommandOmniboxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(
    () =>
      buildOmniboxItems({
        allNodes,
        depth,
        focusDepth,
        query: searchTerm,
        relationshipFilter,
        results,
        selectedNode,
        typeFilter,
        viewMode,
        actions: {
          onApplyLens,
          onCopyEvidence,
          onFitGraph,
          onOpenSignIns,
          onResetFilters,
          onResetGraph,
          onResetView,
          onSetDepth,
          onSetFocusDepth,
          onSetViewMode,
          onToggleRelationship,
          onToggleZoneTypes,
        },
      }),
    [
      allNodes,
      depth,
      focusDepth,
      onApplyLens,
      onCopyEvidence,
      onFitGraph,
      onOpenSignIns,
      onResetFilters,
      onResetGraph,
      onResetView,
      onSetDepth,
      onSetFocusDepth,
      onSetViewMode,
      onToggleRelationship,
      onToggleZoneTypes,
      relationshipFilter,
      results,
      searchTerm,
      selectedNode,
      typeFilter,
      viewMode,
    ],
  );

  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;

  useEffect(() => {
    if (!open) {
      return;
    }
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Debounced remote Graph search for plain object queries
  useEffect(() => {
    if (!open) {
      return;
    }
    const trimmed = searchTerm.trim();
    if (!trimmed || trimmed.startsWith('>') || trimmed.startsWith('#') || trimmed.startsWith('path:') || trimmed.includes('->')) {
      return;
    }
    const timer = window.setTimeout(() => {
      onRunSearch(trimmed);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, onRunSearch, searchTerm]);

  if (!open) {
    return null;
  }

  const activateItem = (item: OmniboxItem | undefined, event?: { shiftKey?: boolean; altKey?: boolean }) => {
    if (!item) {
      return;
    }

    if (item.kind === 'node') {
      if (event?.altKey && selectedNode && selectedNode.id !== item.node.id) {
        onPinPath(selectedNode.id, item.node.id);
      } else {
        onSelectNode(item.node.id, {
          openInspector: true,
          expandDepth: event?.shiftKey ? Math.max(2, depth) : undefined,
        });
      }
      onClose();
      return;
    }

    if (item.kind === 'path') {
      onPinPath(item.sourceId, item.targetId);
      onClose();
      return;
    }

    item.run();
    if (item.kind === 'command') {
      onClose();
    }
  };

  const activeItemId = clampedIndex >= 0 ? `omnibox-option-${clampedIndex}` : undefined;

  return (
    <div
      className="omnibox-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="omnibox-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette and tenant search"
        data-guide="toolbar-search"
      >
        <div className="omnibox-input-row">
          <Search size={17} className="omnibox-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="omnibox-listbox"
            aria-expanded={true}
            aria-activedescendant={activeItemId}
            aria-label="Search tenant objects or type a command"
            placeholder="Search objects, > commands, path: target, or # filters…"
            value={searchTerm}
            onChange={(event) => {
              onSearchTermChange(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((current) => (items.length > 0 ? (current + 1) % items.length : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((current) => (items.length > 0 ? (current - 1 + items.length) % items.length : 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (items[clampedIndex]) {
                  activateItem(items[clampedIndex], { shiftKey: event.shiftKey, altKey: event.altKey });
                } else if (searchTerm.trim()) {
                  onRunSearch(searchTerm.trim());
                }
              }
            }}
          />
          {searchTerm && (
            <button
              type="button"
              className="icon-button"
              aria-label="Clear search query"
              onClick={() => {
                onSearchTermChange('');
                inputRef.current?.focus();
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="icon-button" aria-label="Close command palette" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="omnibox-prefix-bar" aria-label="Quick omnibox modes">
          <button type="button" onClick={() => onSearchTermChange('')}>
            <Search size={13} aria-hidden="true" />
            Objects
          </button>
          <button type="button" onClick={() => onSearchTermChange('path: ')}>
            <GitBranch size={13} aria-hidden="true" />
            Path
          </button>
          <button type="button" onClick={() => onSearchTermChange('#')}>
            <Filter size={13} aria-hidden="true" />
            Filters
          </button>
          <button type="button" onClick={() => onSearchTermChange('>')}>
            <Command size={13} aria-hidden="true" />
            Commands
          </button>
        </div>

        <div className="omnibox-results" id="omnibox-listbox" role="listbox" aria-label="Search results and commands">
          {searching && <p className="omnibox-status">Searching Microsoft Graph…</p>}
          {items.length === 0 && !searching && (
            <p className="omnibox-status">No matches. Try an object name, `&gt;` for commands, `path:` for paths, or `#` for filters.</p>
          )}
          {items.map((item, index) => {
            const isActive = index === clampedIndex;
            return (
              <button
                key={item.id}
                id={`omnibox-option-${index}`}
                role="option"
                aria-selected={isActive}
                type="button"
                className={`omnibox-option ${isActive ? 'active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={(event) => activateItem(item, { shiftKey: event.shiftKey, altKey: event.altKey })}
              >
                <span className="omnibox-option-icon" aria-hidden="true">
                  {item.kind === 'node' && (
                    <span className="node-dot" style={{ background: item.color, color: item.color }} />
                  )}
                  {item.kind === 'path' && <GitBranch size={15} />}
                  {item.kind === 'filter' && <Layers size={15} />}
                  {item.kind === 'command' && commandIcon(item.id)}
                </span>
                <span className="omnibox-option-text">
                  <strong>{item.label}</strong>
                  <small>{item.subtitle}</small>
                </span>
                {item.kind === 'node' && <span className="omnibox-badge">{item.badge}</span>}
                {item.kind === 'command' && item.shortcut && <kbd className="omnibox-kbd">{item.shortcut}</kbd>}
                {item.kind === 'filter' && (
                  <span className={`omnibox-badge ${item.active ? 'active' : ''}`}>
                    {item.active ? 'On' : 'Apply'}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="omnibox-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>Enter</kbd> select</span>
          <span><kbd>Shift+Enter</kbd> expand 2-hop</span>
          <span><kbd>Esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}

function commandIcon(id: string) {
  if (id.includes('copy')) return <Clipboard size={15} />;
  if (id.includes('fit')) return <Maximize2 size={15} />;
  if (id.includes('reset-view')) return <RotateCcw size={15} />;
  if (id.includes('reset-graph')) return <RefreshCw size={15} />;
  if (id.includes('hygiene') || id.includes('broad')) return <ShieldAlert size={15} />;
  if (id.includes('signins') || id.includes('blocked')) return <ShieldCheck size={15} />;
  return <Compass size={15} />;
}
