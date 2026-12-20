import { EventType, PublicClientApplication, type AuthenticationResult } from '@azure/msal-browser';
import { MsalProvider } from '@azure/msal-react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AppRoot } from './AppRoot';
import { initializeMsalAccount } from './auth/bootstrapMsal';
import {
  configuredRedirectOrigin,
  createMsalConfig,
  hasMsalConfig,
  shouldRedirectToConfiguredOrigin,
} from './auth/msal';
import { AppFallbackScreen } from './components/AppFallbackScreen';
import { shouldBypassMsalBootstrap } from './demo/demoMode';
import './styles.css';

const root = createRoot(document.getElementById('root') as HTMLElement);

if (shouldBypassMsalBootstrap(hasMsalConfig, window.location.search)) {
  root.render(
    <StrictMode>
      <AppRoot>
        <App hasMsalProvider={false} />
      </AppRoot>
    </StrictMode>,
  );
} else {
  if (shouldRedirectToConfiguredOrigin(window.location.origin, configuredRedirectOrigin)) {
    window.location.replace(
      `${configuredRedirectOrigin}${window.location.pathname}${window.location.search}${window.location.hash}`,
    );
  } else {
    const msalInstance = new PublicClientApplication(createMsalConfig());

    msalInstance.addEventCallback((event) => {
      if (event.eventType === EventType.LOGIN_SUCCESS && event.payload) {
        const authResult = event.payload as AuthenticationResult;
        msalInstance.setActiveAccount(authResult.account);
      }
    });

    const bootstrap = await initializeMsalAccount(msalInstance);

    if (!bootstrap.ok) {
      root.render(
        <StrictMode>
          <AppRoot>
            <AppFallbackScreen
              title="Sign-in could not start"
              message={bootstrap.message}
            />
          </AppRoot>
        </StrictMode>,
      );
    } else {
      root.render(
        <StrictMode>
          <AppRoot>
            <MsalProvider instance={msalInstance}>
              <App />
            </MsalProvider>
          </AppRoot>
        </StrictMode>,
      );
    }
  }
}
