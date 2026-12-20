import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { sampleGuideSteps, type SampleGuideStep } from './sampleGuideSteps';

type TargetRect = {
  height: number;
  left: number;
  top: number;
  width: number;
};

type SampleTenantGuideProps = {
  open: boolean;
  onClose: () => void;
  onStepChange?: (stepId: SampleGuideStep['id']) => void;
};

const guideFocusableSelector =
  'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SampleTenantGuide({ open, onClose, onStepChange }: SampleTenantGuideProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect>();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | SVGElement | null>(null);
  const handleClose = useEffectEvent(onClose);
  const notifyStepChange = useEffectEvent((stepId: SampleGuideStep['id']) => {
    onStepChange?.(stepId);
  });
  const step = sampleGuideSteps[stepIndex];

  useEffect(() => {
    if (!open) {
      if (previousFocusRef.current?.isConnected && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
      previousFocusRef.current = null;
      return undefined;
    }

    const active = document.activeElement;
    previousFocusRef.current =
      (active instanceof HTMLElement || active instanceof SVGElement) &&
      typeof active.focus === 'function'
        ? active
        : null;
    setStepIndex(0);
    if (sampleGuideSteps[0]) {
      notifyStepChange(sampleGuideSteps[0].id);
    }
    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !step?.target) {
      setTargetRect(undefined);
      return undefined;
    }

    const measureTarget = (scrollIntoViewIfNeeded: boolean) => {
      const target = document.querySelector<HTMLElement>(step.target!);
      if (!target) {
        setTargetRect(undefined);
        return;
      }

      if (scrollIntoViewIfNeeded && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: step.scrollBlock ?? 'center', behavior: 'instant' as ScrollBehavior });
      }

      const rect = target.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setTargetRect(undefined);
        return;
      }

      const inset = 6;
      const left = Math.max(inset, rect.left - inset);
      const top = Math.max(inset, rect.top - inset);
      const right = Math.min(window.innerWidth - inset, rect.right + inset);
      const bottom = Math.min(window.innerHeight - inset, rect.bottom + inset);

      setTargetRect({
        height: Math.max(0, bottom - top),
        left,
        top,
        width: Math.max(0, right - left),
      });
    };

    measureTarget(true);
    // Re-measure after parent opens drawers/tabs triggered by onStepChange
    const frame1 = window.requestAnimationFrame(() => {
      measureTarget(true);
    });
    const frame2 = window.setTimeout(() => {
      measureTarget(false);
    }, 80);

    const onViewportChange = () => measureTarget(false);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);

    return () => {
      window.cancelAnimationFrame(frame1);
      window.clearTimeout(frame2);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, step]);

  if (!open || !step) {
    return null;
  }

  const lastStep = stepIndex === sampleGuideSteps.length - 1;

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !dialogRef.current) {
      return;
    }
    const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(guideFocusableSelector)];
    if (focusable.length === 0) {
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (!active || active === first || !dialogRef.current.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !dialogRef.current.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      ref={dialogRef}
      className="sample-guide"
      role="dialog"
      aria-modal="true"
      aria-label="Sample tenant guide"
      onKeyDown={handleDialogKeyDown}
    >
      {targetRect && (
        <div
          className="sample-guide-target"
          style={{
            height: targetRect.height,
            left: targetRect.left,
            top: targetRect.top,
            width: targetRect.width,
          }}
        />
      )}
      <section className="sample-guide-panel" aria-live="polite">
        <div className="sample-guide-heading">
          <span>
            Step {stepIndex + 1} of {sampleGuideSteps.length}
          </span>
          <button ref={closeButtonRef} type="button" aria-label="Close sample guide" onClick={onClose}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <h2>{step.title}</h2>
        <p>{step.body}</p>
        <div className="sample-guide-progress" aria-hidden="true">
          {sampleGuideSteps.map((guideStep, index) => (
            <span key={guideStep.id} className={index === stepIndex ? 'active' : undefined} />
          ))}
        </div>
        <div className="sample-guide-actions">
          <button
            type="button"
            onClick={() => {
              const nextIndex = Math.max(0, stepIndex - 1);
              setStepIndex(nextIndex);
              if (sampleGuideSteps[nextIndex]) {
                onStepChange?.(sampleGuideSteps[nextIndex].id);
              }
            }}
            disabled={stepIndex === 0}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back
          </button>
          <button
            className="primary-action"
            type="button"
            onClick={() => {
              if (lastStep) {
                onClose();
                return;
              }
              const nextIndex = stepIndex + 1;
              setStepIndex(nextIndex);
              if (sampleGuideSteps[nextIndex]) {
                onStepChange?.(sampleGuideSteps[nextIndex].id);
              }
            }}
          >
            {lastStep ? 'Finish' : 'Next'}
            {!lastStep && <ArrowRight size={14} aria-hidden="true" />}
          </button>
        </div>
      </section>
    </div>
  );
}
