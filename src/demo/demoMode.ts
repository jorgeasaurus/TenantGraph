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
