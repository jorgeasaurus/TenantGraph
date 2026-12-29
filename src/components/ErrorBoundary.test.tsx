import type { AccountInfo } from '@azure/msal-browser';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initializeMsalAccount } from '../auth/bootstrapMsal';
import { buildDemoTenantUrl, requestedDemoTenantMode, shouldBypassMsalBootstrap } from '../demo/demoMode';
import { AppFallbackScreen } from './AppFallbackScreen';
import { ErrorBoundary } from './ErrorBoundary';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ErrorBoundary and AppFallbackScreen', () => {
  it('derives error state and renders recovery controls with a sample-tenant escape hatch', () => {
    const nextState = ErrorBoundary.getDerivedStateFromError(new Error('Canvas exploded'));
    expect(nextState.error?.message).toBe('Canvas exploded');

    const html = renderToStaticMarkup(
      <AppFallbackScreen title="Something went wrong" message="Canvas exploded" />,
    );

    expect(html).toContain('Something went wrong');
    expect(html).toContain('Canvas exploded');
    expect(html).toContain('Reload Tenant Graph');
    expect(html).toContain('href="/?sampleTenant=1"');
  });

  it('renders children normally when no error has occurred', () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary>
        <div>Healthy workspace</div>
      </ErrorBoundary>,
    );

    expect(html).toContain('Healthy workspace');
  });
});

describe('initializeMsalAccount', () => {
  it('calls handleRedirectPromise after initialize and activates the first cached account when none is active', async () => {
    const account = { homeAccountId: 'acct-1', username: 'mark@lumon.example' } as AccountInfo;
    const callOrder: string[] = [];
    const setActiveAccount = vi.fn();

    const result = await initializeMsalAccount({
      initialize: vi.fn(async () => {
        callOrder.push('initialize');
      }),
      handleRedirectPromise: vi.fn(async () => {
        callOrder.push('handleRedirectPromise');
        return null;
      }),
      getAllAccounts: () => [account],
      getActiveAccount: () => null,
      setActiveAccount,
    });

    expect(result).toEqual({ ok: true });
    expect(callOrder).toEqual(['initialize', 'handleRedirectPromise']);
    expect(setActiveAccount).toHaveBeenCalledWith(account);
  });

  it('activates the account returned by handleRedirectPromise when present', async () => {
    const redirectAccount = { homeAccountId: 'acct-redirect', username: 'helly@lumon.example' } as AccountInfo;
    const cachedAccount = { homeAccountId: 'acct-cached', username: 'mark@lumon.example' } as AccountInfo;
    let activeAccount: AccountInfo | null = null;
    const setActiveAccount = vi.fn((account: AccountInfo | null) => {
      activeAccount = account;
    });

    const result = await initializeMsalAccount({
      initialize: vi.fn().mockResolvedValue(undefined),
      handleRedirectPromise: vi.fn().mockResolvedValue({ account: redirectAccount } as never),
      getAllAccounts: () => [cachedAccount],
      getActiveAccount: () => activeAccount,
      setActiveAccount,
    });

    expect(result).toEqual({ ok: true });
    expect(setActiveAccount).toHaveBeenCalledTimes(1);
    expect(setActiveAccount).toHaveBeenCalledWith(redirectAccount);
  });

  it('logs recoverable handleRedirectPromise rejections without blocking sign-in bootstrap', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cachedAccount = { homeAccountId: 'acct-cached', username: 'mark@lumon.example' } as AccountInfo;
    const setActiveAccount = vi.fn();

    const result = await initializeMsalAccount({
      initialize: vi.fn().mockResolvedValue(undefined),
      handleRedirectPromise: vi.fn().mockRejectedValue(new Error('access_denied')),
      getAllAccounts: () => [cachedAccount],
      getActiveAccount: () => null,
      setActiveAccount,
    });

    expect(result).toEqual({ ok: true });
    expect(setActiveAccount).toHaveBeenCalledWith(cachedAccount);
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it('returns an actionable failure message instead of throwing when MSAL init rejects', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await initializeMsalAccount({
      initialize: vi.fn().mockRejectedValue(new Error('sessionStorage is unavailable')),
      handleRedirectPromise: vi.fn().mockResolvedValue(null),
      getAllAccounts: () => [],
      getActiveAccount: () => null,
      setActiveAccount: vi.fn(),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('sessionStorage is unavailable');
      expect(result.message).toContain('sample tenant');
    }
    expect(errorSpy).toHaveBeenCalledOnce();
  });
});

describe('shouldBypassMsalBootstrap', () => {
  it('bypasses MSAL bootstrap for sample tenant recovery even when MSAL config exists', () => {
    expect(requestedDemoTenantMode('?sampleTenant=1', false)).toBe('sample');
    expect(shouldBypassMsalBootstrap(true, '?sampleTenant=1', false)).toBe(true);
    expect(shouldBypassMsalBootstrap(true, '?stressTenant=1', true)).toBe(true);
    expect(shouldBypassMsalBootstrap(true, '?stressTenant=1', false)).toBe(false);
    expect(shouldBypassMsalBootstrap(true, '', false)).toBe(false);
    expect(shouldBypassMsalBootstrap(false, '', false)).toBe(true);
  });

  it('builds a same-origin absolute URL and neutralizes protocol-relative paths on exit', () => {
    const exitUrl = buildDemoTenantUrl(
      'https://tenantgraph.com//attacker.example/?sampleTenant=1&view=flow#section',
      'none',
      false,
    );

    expect(exitUrl).toBe('https://tenantgraph.com/attacker.example/?view=flow#section');
    expect(new URL(exitUrl).origin).toBe('https://tenantgraph.com');
  });
});
