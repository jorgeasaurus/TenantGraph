import { GitBranch, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react';

export type QuickStartScenarioId = 'broadAssignments' | 'blockedSignIn' | 'tracePolicyPath';

type QuickStartBarProps = {
  visible: boolean;
  onDismiss: () => void;
  onRunScenario: (scenario: QuickStartScenarioId) => void;
};

export function QuickStartBar({ visible, onDismiss, onRunScenario }: QuickStartBarProps) {
  if (!visible) {
    return null;
  }

  return (
    <section className="quick-start-bar" aria-label="Sample quick-start scenarios" data-guide="quick-start">
      <span className="quick-start-label">
        <Sparkles size={14} aria-hidden="true" />
        Try a workflow
      </span>
      <div className="quick-start-pills">
        <button
          type="button"
          className="quick-start-pill"
          onClick={() => onRunScenario('broadAssignments')}
        >
          <ShieldAlert size={14} aria-hidden="true" />
          Audit Broad Assignments
        </button>
        <button
          type="button"
          className="quick-start-pill"
          onClick={() => onRunScenario('blockedSignIn')}
        >
          <ShieldCheck size={14} aria-hidden="true" />
          Investigate Blocked CA Sign-In
        </button>
        <button
          type="button"
          className="quick-start-pill"
          onClick={() => onRunScenario('tracePolicyPath')}
        >
          <GitBranch size={14} aria-hidden="true" />
          Trace Policy Path
        </button>
      </div>
      <button
        type="button"
        className="icon-button quick-start-dismiss"
        aria-label="Dismiss quick-start scenarios"
        title="Dismiss quick-start bar"
        onClick={onDismiss}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </section>
  );
}
