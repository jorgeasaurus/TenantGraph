import {
  Building2,
  Filter,
  HelpCircle,
  LogOut,
  PanelRight,
  Search,
  ShieldCheck,
  UserCircle,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { commandShortcutLabel } from '../../utils/platformShortcut';
import { FocusBreadcrumbs } from './FocusBreadcrumbs';
import type { FocusHistoryEntry, LeftDrawerTab, WorkspaceViewMode } from './workspaceReducer';

type ToolbarProps = {
  accountName: string;
  activeFilterCount: number;
  breadcrumbs: FocusHistoryEntry[];
  breadcrumbStartIndex: number;
  canGoBack: boolean;
  canGoForward: boolean;
  hygieneCriticalCount: number;
  hygieneWarningCount: number;
  inspectorOpen: boolean;
  isSampleTenant?: boolean;
  leftDrawerTab: LeftDrawerTab;
  loading: boolean;
  searchTerm: string;
  viewMode: WorkspaceViewMode;
  onJumpHistory: (index: number) => void;
  onNavigateBack: () => void;
  onNavigateForward: () => void;
  onOpenGuide?: () => void;
  onOpenOmnibox: () => void;
  onSetViewMode: (mode: WorkspaceViewMode) => void;
  onSignOut: () => void;
  onToggleInspector: () => void;
  onToggleLeftDrawer: (tab: Exclude<LeftDrawerTab, null>) => void;
};

export function Toolbar({
  accountName,
  activeFilterCount,
  breadcrumbs,
  breadcrumbStartIndex,
  canGoBack,
  canGoForward,
  hygieneCriticalCount,
  hygieneWarningCount,
  inspectorOpen,
  isSampleTenant = false,
  leftDrawerTab,
  loading,
  searchTerm,
  viewMode,
  onJumpHistory,
  onNavigateBack,
  onNavigateForward,
  onOpenGuide,
  onOpenOmnibox,
  onSetViewMode,
  onSignOut,
  onToggleInspector,
  onToggleLeftDrawer,
}: ToolbarProps) {
  const accountMenuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const menu = accountMenuRef.current;
      if (menu?.open && !menu.contains(event.target as Node)) {
        menu.open = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && accountMenuRef.current?.open) {
        accountMenuRef.current.open = false;
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const hygieneAlertCount = hygieneCriticalCount + hygieneWarningCount;
  const shortcutHint = commandShortcutLabel();

  return (
    <header className="toolbar command-bar">
      <div className="command-bar-left">
        <div className="toolbar-brand compact-brand">
          <div className="brand-glyph" aria-hidden="true" />
          <div className="brand-copy">
            <h1>Tenant Graph</h1>
            <span className="brand-account">{accountName}</span>
          </div>
        </div>
        {breadcrumbs.length > 0 && (
          <FocusBreadcrumbs
            breadcrumbs={breadcrumbs}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            startIndex={breadcrumbStartIndex}
            onJump={onJumpHistory}
            onNavigateBack={onNavigateBack}
            onNavigateForward={onNavigateForward}
          />
        )}
      </div>

      <div className="command-bar-center">
        <button
          type="button"
          className="omnibox-trigger"
          data-guide="toolbar-search"
          aria-label="Open command palette and search"
          aria-keyshortcuts="Control+K Meta+K Slash"
          onClick={onOpenOmnibox}
        >
          <Search size={15} aria-hidden="true" />
          <span className="omnibox-trigger-text">
            {searchTerm.trim() ? searchTerm : 'Search objects, paths, commands…'}
          </span>
          {activeFilterCount > 0 && (
            <span className="omnibox-filter-pill">{activeFilterCount} filtered</span>
          )}
          <kbd className="omnibox-kbd">{shortcutHint}</kbd>
        </button>
      </div>

      <div className="command-bar-right">
        <div className="view-mode-group" role="group" aria-label="Workspace view mode">
          <button
            type="button"
            aria-pressed={viewMode === 'topology'}
            className={viewMode === 'topology' ? 'active' : ''}
            onClick={() => onSetViewMode('topology')}
          >
            Topology
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'flow'}
            className={viewMode === 'flow' ? 'active' : ''}
            onClick={() => onSetViewMode('flow')}
          >
            Flow
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'hygiene'}
            className={viewMode === 'hygiene' ? 'active' : ''}
            onClick={() => onSetViewMode('hygiene')}
          >
            Hygiene
          </button>
        </div>

        <button
          type="button"
          className={`bar-pill-button toolbar-filters-btn ${leftDrawerTab === 'filters' ? 'active' : ''}`}
          aria-expanded={leftDrawerTab === 'filters'}
          aria-label="Toggle filters drawer"
          onClick={() => onToggleLeftDrawer('filters')}
        >
          <Filter size={15} aria-hidden="true" />
          <span className="bar-pill-label">Filters</span>
          {activeFilterCount > 0 && <span className="count-badge">{activeFilterCount}</span>}
        </button>

        <button
          type="button"
          className={`bar-pill-button toolbar-hygiene-btn ${leftDrawerTab === 'hygiene' ? 'active' : ''} ${hygieneCriticalCount > 0 ? 'has-critical' : ''}`}
          aria-expanded={leftDrawerTab === 'hygiene'}
          aria-label="Toggle hygiene audit drawer"
          onClick={() => onToggleLeftDrawer('hygiene')}
        >
          <ShieldCheck size={15} aria-hidden="true" />
          <span className="bar-pill-label">Hygiene</span>
          {hygieneAlertCount > 0 && <span className="count-badge warn">{hygieneAlertCount}</span>}
        </button>

        <button
          type="button"
          className={`bar-pill-button toolbar-inspect-btn ${inspectorOpen ? 'active' : ''}`}
          aria-expanded={inspectorOpen}
          aria-label="Toggle inspector drawer"
          title="Toggle inspector"
          onClick={onToggleInspector}
          disabled={loading}
        >
          <PanelRight size={15} aria-hidden="true" />
          <span className="bar-pill-label">Inspect</span>
        </button>

        {onOpenGuide && (
          <button
            data-guide="guide-button"
            type="button"
            className="icon-button toolbar-guide-btn"
            aria-label={isSampleTenant ? 'Open sample tenant tour' : 'Open workspace walkthrough'}
            title={isSampleTenant ? 'Open sample tenant tour' : 'Open workspace walkthrough'}
            onClick={onOpenGuide}
          >
            <HelpCircle size={16} aria-hidden="true" />
          </button>
        )}

        <details className="account-menu" ref={accountMenuRef}>
          <summary data-guide="account-menu" aria-label="Account menu" title={accountName}>
            <UserCircle size={18} aria-hidden="true" />
            <span>{initials(accountName)}</span>
          </summary>
          <div className="account-menu-popover">
            <strong>{accountName}</strong>
            {!isSampleTenant && (
              <>
                <button
                  type="button"
                  onClick={() => window.open('https://myaccount.microsoft.com/', '_blank', 'noopener,noreferrer')}
                >
                  <UserCircle size={15} aria-hidden="true" />
                  Open Profile
                </button>
                <button
                  type="button"
                  onClick={() =>
                    window.open('https://myaccount.microsoft.com/organizations', '_blank', 'noopener,noreferrer')
                  }
                >
                  <Building2 size={15} aria-hidden="true" />
                  Switch Tenant
                </button>
              </>
            )}
            {onOpenGuide && (
              <button
                type="button"
                className="mobile-tour-menu-item"
                onClick={() => {
                  if (accountMenuRef.current) {
                    accountMenuRef.current.open = false;
                  }
                  onOpenGuide();
                }}
              >
                <HelpCircle size={15} aria-hidden="true" />
                {isSampleTenant ? 'Sample Tenant Tour' : 'Workspace Walkthrough'}
              </button>
            )}
            <button type="button" onClick={onSignOut}>
              <LogOut size={15} aria-hidden="true" />
              {isSampleTenant ? 'Exit Sample' : 'Sign Out'}
            </button>
          </div>
        </details>
      </div>
    </header>
  );
}

function initials(name: string): string {
  const parts = name.split(/[.@\s_-]+/).filter(Boolean);
  return `${parts[0]?.[0] ?? 'T'}${parts[1]?.[0] ?? 'G'}`.toUpperCase();
}
