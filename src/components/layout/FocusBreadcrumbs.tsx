import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react';
import type { FocusHistoryEntry } from './workspaceReducer';

type FocusBreadcrumbsProps = {
  breadcrumbs: FocusHistoryEntry[];
  canGoBack: boolean;
  canGoForward: boolean;
  startIndex: number;
  onJump: (index: number) => void;
  onNavigateBack: () => void;
  onNavigateForward: () => void;
};

export function FocusBreadcrumbs({
  breadcrumbs,
  canGoBack,
  canGoForward,
  startIndex,
  onJump,
  onNavigateBack,
  onNavigateForward,
}: FocusBreadcrumbsProps) {
  return (
    <nav className="focus-breadcrumbs" aria-label="Focus history">
      <div className="history-nav-buttons">
        <button
          type="button"
          className="icon-button"
          aria-label="Navigate back in focus history"
          title="Back (Alt+Left or [)"
          disabled={!canGoBack}
          onClick={onNavigateBack}
        >
          <ArrowLeft size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Navigate forward in focus history"
          title="Forward (Alt+Right or ])"
          disabled={!canGoForward}
          onClick={onNavigateForward}
        >
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
      <ol className="breadcrumb-trail">
        {breadcrumbs.map((entry, offset) => {
          const historyIndex = startIndex + offset;
          const isCurrent = offset === breadcrumbs.length - 1;
          return (
            <li key={`${historyIndex}:${entry.kind}:${entry.id ?? entry.label}`}>
              {offset > 0 && <ChevronRight size={13} className="breadcrumb-sep" aria-hidden="true" />}
              <button
                type="button"
                className={`breadcrumb-chip ${isCurrent ? 'current' : ''}`}
                aria-current={isCurrent ? 'location' : undefined}
                onClick={() => onJump(historyIndex)}
              >
                {entry.label}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
