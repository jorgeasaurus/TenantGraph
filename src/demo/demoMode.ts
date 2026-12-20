export type DemoTenantMode = 'none' | 'sample' | 'stress';

export function requestedDemoTenantMode(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  isDev: boolean = import.meta.env.DEV,
): DemoTenantMode {
  const params = new URLSearchParams(search);
  if (isDev && params.get('stressTenant') === '1') {
    return 'stress';
  }
  if (params.get('sampleTenant') === '1') {
    return 'sample';
  }
  return 'none';
}

export function shouldBypassMsalBootstrap(
  hasMsalConfig: boolean,
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  isDev: boolean = import.meta.env.DEV,
): boolean {
  return !hasMsalConfig || requestedDemoTenantMode(search, isDev) !== 'none';
}

/**
 * Returns a guaranteed same-origin absolute URL for switching demo modes,
 * collapsing leading slashes so protocol-relative paths like `//attacker.example/`
 * can never trigger an off-origin redirect in `location.assign()` or `history.replaceState()`.
 */
export function buildDemoTenantUrl(
  currentHref: string,
  mode: DemoTenantMode,
  isDev: boolean = import.meta.env.DEV,
): string {
  const url = new URL(currentHref);
  url.pathname = url.pathname.replace(/^\/+/, '/');
  if (mode === 'sample') {
    url.searchParams.set('sampleTenant', '1');
    url.searchParams.delete('stressTenant');
  } else if (isDev && mode === 'stress') {
    url.searchParams.set('stressTenant', '1');
    url.searchParams.delete('sampleTenant');
  } else {
    url.searchParams.delete('sampleTenant');
    url.searchParams.delete('stressTenant');
  }
  return url.toString();
}
