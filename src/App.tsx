import { AuthenticatedTemplate, UnauthenticatedTemplate, useMsal } from '@azure/msal-react';
import { useMemo, useState } from 'react';
import { useGraphToken } from './auth/useGraphToken';
import { MissingConfigScreen, SignInScreen } from './components/auth/SignInScreen';
import { AppShell } from './components/layout/AppShell';
import { adminConsentUrl, hasMsalConfig, missingEnvVars } from './auth/msal';
import { signOutWithMicrosoft } from './auth/signOut';
import { createGraphClient } from './graph/client';
import { sampleTenantClient, stressTenantClient } from './demo/sampleTenantClient';

type DemoTenantMode = 'none' | 'sample' | 'stress';

export default function App() {
  const [demoMode, setDemoMode] = useState<DemoTenantMode>(() => requestedDemoTenantMode());
  const openSampleTenant = () => {
    setDemoTenantUrlState('sample');
    setDemoMode('sample');
  };
  const closeDemoTenant = () => {
    setDemoTenantUrlState('none');
    setDemoMode('none');
  };

  if (demoMode === 'stress') {
    return (
      <AppShell
        accountName="Stress tenant / Contoso Global"
        client={stressTenantClient}
        onSignOut={closeDemoTenant}
      />
    );
  }

  if (demoMode === 'sample') {
    return (
      <AppShell
        accountName="Sample tenant / Lumon"
        client={sampleTenantClient}
        isSampleTenant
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

function requestedDemoTenantMode(): DemoTenantMode {
  const params = new URLSearchParams(window.location.search);
  if (params.get('stressTenant') === '1') {
    return 'stress';
  }
  if (params.get('sampleTenant') === '1') {
    return 'sample';
  }
  return 'none';
}

function setDemoTenantUrlState(mode: DemoTenantMode): void {
  const url = new URL(window.location.href);
  if (mode === 'sample') {
    url.searchParams.set('sampleTenant', '1');
    url.searchParams.delete('stressTenant');
  } else if (mode === 'stress') {
    url.searchParams.set('stressTenant', '1');
    url.searchParams.delete('sampleTenant');
  } else {
    url.searchParams.delete('sampleTenant');
    url.searchParams.delete('stressTenant');
  }
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

function LiveAppShell() {
  const { instance } = useMsal();
  const { account, getAccessToken } = useGraphToken();
  const client = useMemo(() => createGraphClient(getAccessToken), [getAccessToken]);

  return (
    <AppShell
      accountName={account?.name ?? account?.username ?? 'Signed in'}
      client={client}
      onSignOut={() => signOutWithMicrosoft(instance)}
    />
  );
}
