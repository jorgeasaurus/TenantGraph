import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { sampleGuideSteps } from './sampleGuideSteps';

type TargetRect = {
  height: number;
  left: number;
  top: number;
  width: number;
};

type SampleTenantGuideProps = {
  open: boolean;
  onClose: () => void;
};

const guideFocusableSelector =
  'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SampleTenantGuide({ open, onClose }: SampleTenantGuideProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect>();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const handleClose = useEffectEvent(onClose);
  const step = sampleGuideSteps[stepIndex];

  useEffect(() => {
    if (!open) {
      if (previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus();
      }
      previousFocusRef.current = null;
      return undefined;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setStepIndex(0);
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

    const updateTarget = () => {
      const target = document.querySelector<HTMLElement>(step.target!);
      if (!target) {
        setTargetRect(undefined);
        return;
      }

      const rect = target.getBoundingClientRect();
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

    updateTarget();
    window.addEventListener('resize', updateTarget);
    window.addEventListener('scroll', updateTarget, true);

    return () => {
      window.removeEventListener('resize', updateTarget);
      window.removeEventListener('scroll', updateTarget, true);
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
            onClick={() => setStepIndex((current) => Math.max(0, current - 1))}
            disabled={stepIndex === 0}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back
          </button>
          <button
            className="primary-action"
            type="button"
            onClick={() => (lastStep ? onClose() : setStepIndex((current) => current + 1))}
          >
            {lastStep ? 'Finish' : 'Next'}
            {!lastStep && <ArrowRight size={14} aria-hidden="true" />}
          </button>
        </div>
      </section>
    </div>
  );
}
