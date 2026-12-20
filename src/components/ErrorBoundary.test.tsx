import type { AccountInfo } from '@azure/msal-browser';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initializeMsalAccount } from '../auth/bootstrapMsal';
import { requestedDemoTenantMode, shouldBypassMsalBootstrap } from '../demo/demoMode';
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
  it('activates the first cached account when none is active', async () => {
    const account = { homeAccountId: 'acct-1', username: 'mark@lumon.example' } as AccountInfo;
    const setActiveAccount = vi.fn();

    const result = await initializeMsalAccount({
      initialize: vi.fn().mockResolvedValue(undefined),
      getAllAccounts: () => [account],
      getActiveAccount: () => null,
      setActiveAccount,
    });

    expect(result).toEqual({ ok: true });
    expect(setActiveAccount).toHaveBeenCalledWith(account);
  });

  it('returns an actionable failure message instead of throwing when MSAL init rejects', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await initializeMsalAccount({
      initialize: vi.fn().mockRejectedValue(new Error('sessionStorage is unavailable')),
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
});
