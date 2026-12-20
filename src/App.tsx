import { AuthenticatedTemplate, UnauthenticatedTemplate, useMsal } from '@azure/msal-react';
import { useEffect, useMemo, useState } from 'react';
import { useGraphToken } from './auth/useGraphToken';
import { MissingConfigScreen, SignInScreen } from './components/auth/SignInScreen';
import { AppShell } from './components/layout/AppShell';
import { adminConsentUrl, hasMsalConfig, missingEnvVars } from './auth/msal';
import { signOutWithMicrosoft } from './auth/signOut';
import { createGraphClient, type GraphClient } from './graph/client';
import { sampleTenantClient } from './demo/sampleTenantClient';
import { requestedDemoTenantMode, type DemoTenantMode } from './demo/demoMode';

type AppProps = {
  hasMsalProvider?: boolean;
};

export default function App({ hasMsalProvider = true }: AppProps) {
  const [demoMode, setDemoMode] = useState<DemoTenantMode>(() => requestedDemoTenantMode());
  const openSampleTenant = () => {
    setDemoTenantUrlState('sample');
    setDemoMode('sample');
  };
  const closeDemoTenant = () => {
    const nextUrl = demoTenantUrl('none');
    if (!hasMsalProvider && hasMsalConfig) {
      window.location.assign(nextUrl);
      return;
    }
    window.history.replaceState(null, '', nextUrl);
    setDemoMode('none');
  };

  if (import.meta.env.DEV && demoMode === 'stress') {
    return <DevStressAppShell onSignOut={closeDemoTenant} />;
  }

  if (demoMode === 'sample') {
    return (
      <AppShell
        accountName="Sample tenant / Lumon"
        client={sampleTenantClient}
        isSampleTenant
        walkthroughStorageKey="sample"
        onSignOut={closeDemoTenant}
      />
    );
  }

  if (!hasMsalConfig) {
    return (
      <MissingConfigScreen
        adminConsentUrl={adminConsentUrl}
        missing={missingEnvVars}
        onOpenSampleTenant={openSampleTenant}
      />
    );
  }

  return (
    <>
      <AuthenticatedTemplate>
        <LiveAppShell />
      </AuthenticatedTemplate>
      <UnauthenticatedTemplate>
        <SignInScreen adminConsentUrl={adminConsentUrl} onOpenSampleTenant={openSampleTenant} />
      </UnauthenticatedTemplate>
    </>
  );
}

function DevStressAppShell({ onSignOut }: { onSignOut: () => void }) {
  const [stressClient, setStressClient] = useState<GraphClient | null>(null);

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return undefined;
    }
    let active = true;
    void import('./demo/stressTenantClient')
      .then(({ stressTenantClient }) => {
        if (active) {
          setStressClient(stressTenantClient);
        }
      })
      .catch(() => {
        // Dev-only stress fixture failed to load; keep loading fallback safely.
      });
    return () => {
      active = false;
    };
  }, []);

  if (!stressClient) {
    return (
      <div className="loading-state" role="status">
        Loading stress tenant fixture…
      </div>
    );
  }

  return (
    <AppShell
      accountName="Stress tenant / Contoso Global"
      client={stressClient}
      disableAutoWalkthrough
      onSignOut={onSignOut}
    />
  );
}

function demoTenantUrl(mode: DemoTenantMode): string {
  const url = new URL(window.location.href);
  if (mode === 'sample') {
    url.searchParams.set('sampleTenant', '1');
    url.searchParams.delete('stressTenant');
  } else if (import.meta.env.DEV && mode === 'stress') {
    url.searchParams.set('stressTenant', '1');
    url.searchParams.delete('sampleTenant');
  } else {
    url.searchParams.delete('sampleTenant');
    url.searchParams.delete('stressTenant');
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function setDemoTenantUrlState(mode: DemoTenantMode): void {
  window.history.replaceState(null, '', demoTenantUrl(mode));
}

function LiveAppShell() {
  const { instance } = useMsal();
  const { account, getAccessToken } = useGraphToken();
  const client = useMemo(() => createGraphClient(getAccessToken), [getAccessToken]);

  return (
    <AppShell
      accountName={account?.name ?? account?.username ?? 'Signed in'}
      client={client}
      walkthroughStorageKey={account?.homeAccountId ?? account?.username ?? 'live'}
      onSignOut={() => signOutWithMicrosoft(instance)}
    />
  );
}
