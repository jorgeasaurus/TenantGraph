import { useMsal } from '@azure/msal-react';
import { ExternalLink, Github, Info, Network, PlayCircle, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { loginRequest } from '../../auth/msal';
import { signInErrorMessage } from '../../auth/signInErrors';
import { accessRequirementItems, tenantGraphGitHubUrl } from './accessResources';
import { AmbientGridBackground } from './AmbientGridBackground';
import { animateAccessRequirements, useSignInMotion } from './useSignInMotion';

type AuthScreenProps = {
  adminConsentUrl: string;
  onOpenSampleTenant: () => void;
};

export function MissingConfigScreen({
  adminConsentUrl,
  missing,
  onOpenSampleTenant,
}: {
  adminConsentUrl: string;
  missing: readonly string[];
  onOpenSampleTenant: () => void;
}) {
  const screenRef = useRef<HTMLElement>(null);
  useSignInMotion(screenRef);

  return (
    <main className="signin-screen" ref={screenRef}>
      <AmbientGridBackground />
      <section className="signin-panel">
        <div className="brand-mark">
          <Network size={28} />
        </div>
        <h1>Tenant Graph</h1>
        <p>Set the required MSAL environment variables before signing in.</p>
        <div className="env-list">
          {missing.map((key) => (
            <code key={key}>{key}</code>
          ))}
        </div>
        <div className="landing-action-stack">
          <button className="secondary-action" type="button" onClick={onOpenSampleTenant}>
            <PlayCircle size={18} />
            Open Sample Tenant
          </button>
          <GitHubRepositoryLink />
        </div>
        <AccessResources adminConsentUrl={adminConsentUrl} />
      </section>
    </main>
  );
}

export function SignInScreen({ adminConsentUrl, onOpenSampleTenant }: AuthScreenProps) {
  const { instance } = useMsal();
  const [authError, setAuthError] = useState('');
  const screenRef = useRef<HTMLElement>(null);
  useSignInMotion(screenRef);

  const signIn = async () => {
    setAuthError('');

    try {
      await instance.loginPopup(loginRequest);
    } catch (error) {
      setAuthError(signInErrorMessage(error));
    }
  };

  return (
    <main className="signin-screen" ref={screenRef}>
      <AmbientGridBackground />
      <section className="signin-panel">
        <div className="brand-mark">
          <Network size={30} />
        </div>
        <p className="eyebrow">Microsoft Intune relationship map</p>
        <h1>Tenant Graph</h1>
        <p>Sign in with Microsoft Entra ID to inspect Intune objects and their assignments.</p>
        <div className="landing-action-stack">
          <button className="primary-action" type="button" onClick={() => void signIn()}>
            <MicrosoftLogo />
            Sign In with Microsoft
          </button>
          <button className="secondary-action" type="button" onClick={onOpenSampleTenant}>
            <PlayCircle size={18} />
            Open Sample Tenant
          </button>
          <GitHubRepositoryLink />
        </div>
        <AccessResources adminConsentUrl={adminConsentUrl} />
        {authError && (
          <p className="auth-error" role="alert">
            {authError}
          </p>
        )}
      </section>
    </main>
  );
}

function GitHubRepositoryLink() {
  return (
    <a className="github-action" href={tenantGraphGitHubUrl} target="_blank" rel="noopener noreferrer">
      <Github size={18} />
      View GitHub Repository
    </a>
  );
}

function MicrosoftLogo() {
  return (
    <svg className="microsoft-logo" viewBox="0 0 23 23" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M1 1h10v10H1z" />
      <path fill="currentColor" d="M12 1h10v10H12z" />
      <path fill="currentColor" d="M1 12h10v10H1z" />
      <path fill="currentColor" d="M12 12h10v10H12z" />
    </svg>
  );
}

function AccessResources({ adminConsentUrl }: { adminConsentUrl: string }) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !panelRef.current) {
      return undefined;
    }
    return animateAccessRequirements(panelRef.current);
  }, [open]);

  return (
    <div className="access-resources">
      <button className="ghost-action" type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <Info size={17} />
        View Access Requirements
      </button>
      {open && (
        <div className="access-requirements" ref={panelRef}>
          <p>To connect a live tenant, Tenant Graph needs:</p>
          <ul>
            {accessRequirementItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <a href={tenantGraphGitHubUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={15} />
            View GitHub Repository
          </a>
          {adminConsentUrl && (
            <a href={adminConsentUrl} target="_blank" rel="noopener noreferrer">
              <ShieldCheck size={15} />
              Grant Admin Consent
            </a>
          )}
        </div>
      )}
    </div>
  );
}
