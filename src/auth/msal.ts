import type { Configuration } from '@azure/msal-browser';
import graphPermissions from './graphPermissions.json';

const env = import.meta.env;

const requiredEnvVars = [
  'VITE_AAD_CLIENT_ID',
  'VITE_AAD_TENANT_ID',
  'VITE_REDIRECT_URI',
] as const;

export function missingRequiredEnvVars(source: Record<string, string | undefined>): string[] {
  return requiredEnvVars.filter((key) => !source[key]);
}

export const missingEnvVars = missingRequiredEnvVars(env);
export const hasMsalConfig = missingEnvVars.length === 0;
const configuredRedirectUri = env.VITE_REDIRECT_URI || '';
const vercelDeploymentEnv = import.meta.env.VITE_VERCEL_ENV;
export const configuredRedirectOrigin = configuredRedirectUri
  ? new URL(configuredRedirectUri).origin
  : '';
export const msalAuthority = 'https://login.microsoftonline.com/organizations';

function isLoopbackHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function isVercelPreviewHost(host: string): boolean {
  if (!host.endsWith('.vercel.app')) {
    return false;
  }
  const subdomain = host.slice(0, -'.vercel.app'.length);
  if (subdomain.includes('-git-')) {
    return true;
  }
  // Vercel deployment-specific preview URLs include a generated hash + team/scope suffix
  // (e.g. tenant-graph-hkesru54g-jorgeasaurus-projects.vercel.app), whereas the stable
  // production alias is <project>.vercel.app.
  return /-[a-z0-9]{8,}-[a-z0-9-]+$/i.test(subdomain);
}

/**
 * Redirect canonical production aliases (`www.`, `http:`, stable `<project>.vercel.app`) and
 * local loopback aliases (`127.0.0.1` -> `localhost` on the same port) to `configuredOrigin`,
 * while never bouncing Vercel preview deployments or local dev away to production.
 */
export function shouldRedirectToConfiguredOrigin(
  currentOrigin: string,
  configuredOrigin: string,
  deploymentEnv: string | undefined = vercelDeploymentEnv,
): boolean {
  if (!configuredOrigin || !currentOrigin || currentOrigin === configuredOrigin) {
    return false;
  }

  let currentUrl: URL;
  let configuredUrl: URL;
  try {
    currentUrl = new URL(currentOrigin);
    configuredUrl = new URL(configuredOrigin);
  } catch {
    return false;
  }

  const normalizedEnv = deploymentEnv?.trim().toLowerCase();
  if (normalizedEnv === 'preview') {
    return false;
  }

  const currentHost = currentUrl.hostname.toLowerCase();
  const configuredHost = configuredUrl.hostname.toLowerCase();

  if (isLoopbackHost(currentHost)) {
    return isLoopbackHost(configuredHost) && currentUrl.port === configuredUrl.port;
  }

  if (normalizedEnv === 'production') {
    return true;
  }

  if (currentHost.endsWith('.vercel.app')) {
    return !isVercelPreviewHost(currentHost);
  }

  const stripWww = (host: string) => (host.startsWith('www.') ? host.slice(4) : host);
  return stripWww(currentHost) === stripWww(configuredHost);
}

export function resolveRuntimeRedirectUri(
  currentOrigin?: string,
  deploymentEnv: string | undefined = vercelDeploymentEnv,
  configuredUri: string = configuredRedirectUri,
): string {
  if (!configuredUri) {
    return currentOrigin ?? '';
  }
  let configuredOrigin = '';
  try {
    configuredOrigin = new URL(configuredUri).origin;
  } catch {
    return currentOrigin ?? configuredUri;
  }
  if (
    currentOrigin &&
    configuredOrigin &&
    currentOrigin !== configuredOrigin &&
    !shouldRedirectToConfiguredOrigin(currentOrigin, configuredOrigin, deploymentEnv)
  ) {
    return currentOrigin;
  }
  return configuredUri;
}

export const graphReadScopes = [...graphPermissions.graphReadScopes];

export const signInLogScopes = [...graphPermissions.signInLogScopes];

export const conditionalAccessDetailScopes = [...graphPermissions.conditionalAccessDetailScopes];

export const tenantGraphAppScopes = uniqueScopes([
  ...graphReadScopes,
  ...signInLogScopes,
  ...conditionalAccessDetailScopes,
]);

export const loginRequest = {
  scopes: tenantGraphAppScopes,
};

function uniqueScopes(scopes: readonly string[]): string[] {
  return [...new Set(scopes)];
}

export function createAdminConsentUrl(source: {
  clientId?: string;
  redirectUri?: string;
}): string {
  const { clientId, redirectUri } = source;

  if (!clientId || !redirectUri) {
    return '';
  }

  const url = new URL(`${msalAuthority}/v2.0/adminconsent`);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'https://graph.microsoft.com/.default');
  return url.toString();
}

export function resolveAdminConsentUrl(
  currentOrigin: string | undefined = typeof window !== 'undefined' ? window.location.origin : undefined,
  deploymentEnv: string | undefined = vercelDeploymentEnv,
  source: {
    clientId?: string;
    configuredUri?: string;
  } = {},
): string {
  return createAdminConsentUrl({
    clientId: source.clientId ?? env.VITE_AAD_CLIENT_ID,
    redirectUri: resolveRuntimeRedirectUri(currentOrigin, deploymentEnv, source.configuredUri),
  });
}

export const adminConsentUrl = resolveAdminConsentUrl();

export function createMsalConfig(): Configuration {
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const redirectUri = resolveRuntimeRedirectUri(currentOrigin);
  return {
    auth: {
      clientId: env.VITE_AAD_CLIENT_ID,
      authority: msalAuthority,
      redirectUri,
      postLogoutRedirectUri: redirectUri,
    },
    cache: {
      cacheLocation: 'sessionStorage',
      storeAuthStateInCookie: false,
    },
  };
}
