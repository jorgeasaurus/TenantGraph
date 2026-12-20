import { afterEach, describe, expect, it, vi } from 'vitest';
import { conditionalAccessDetailScopes, signInLogScopes } from '../../auth/msal';
import { GraphError } from '../../graph/client';
import type { GraphSignIn } from '../../graph/signInLogAdapter';
import { classifyConditionalAccess } from '../../graph/signInLogs';
import type { SignInEvent } from '../../models/signInLog';
import type { TenantNode } from '../../models/tenantGraph';
import { mockGraphClient } from '../../test/mockGraphClient';
import {
  createSignInInvestigationController,
  initialSignInInvestigationState,
  signInErrorMessage,
  signInInvestigationReducer,
  signInSubjectKey,
} from './useSignInInvestigation';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function rawSignIn(overrides: Partial<GraphSignIn> & { id: string }): GraphSignIn {
  return {
    appDisplayName: 'Azure Portal',
    conditionalAccessStatus: 'failure',
    createdDateTime: '2026-06-21T12:00:00Z',
    resourceDisplayName: 'Azure Portal',
    status: { errorCode: 53003 },
    userDisplayName: 'Mark Scout',
    userId: 'mark-123',
    userPrincipalName: 'mark.scout@lumon.example',
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('signInErrorMessage', () => {
  it('explains missing audit-log and Conditional Access permissions', () => {
    expect(signInErrorMessage(new GraphError(403, 'Forbidden', 'Authorization_RequestDenied'))).toBe(
      'Missing sign-in log access. Grant AuditLog.Read.All and use an account with Reports Reader or Security Reader. CA details also require Policy.Read.ConditionalAccess.',
    );
  });
});

describe('signInSubjectKey and state preservation', () => {
  it('maps a user node and a projected signInEvent for that user to the exact same subject key', () => {
    const userNode: TenantNode = {
      id: 'user:mark-123',
      type: 'user',
      label: 'Mark Scout',
      subtitle: 'mark.scout@lumon.example',
      metadata: { upn: 'mark.scout@lumon.example' },
    };
    const projectedEventNode: TenantNode = {
      id: 'signInEvent:evt-blocked-1',
      type: 'signInEvent',
      label: 'Failure / Azure Portal',
      metadata: {
        userId: 'mark-123',
        userPrincipalName: 'mark.scout@lumon.example',
      },
    };

    expect(signInSubjectKey(userNode)).toBe('user:mark-123');
    expect(signInSubjectKey(projectedEventNode)).toBe('user:mark-123');
  });

  it('defaults includePolicyDetails to false and preserves cached events on restore', () => {
    const initial = initialSignInInvestigationState();
    expect(initial.includePolicyDetails).toBe(false);

    const sampleEvent: SignInEvent = {
      id: 'evt-1',
      createdDateTime: '2026-06-21T12:00:00Z',
      appDisplayName: 'Azure Portal',
      resourceDisplayName: 'Azure Portal',
      conditionalAccessStatus: 'failure',
      ca: classifyConditionalAccess('failure', undefined),
      riskEventTypes: [],
      status: { errorCode: 53003 },
      userId: 'mark-123',
      userPrincipalName: 'mark.scout@lumon.example',
    };

    const loaded = signInInvestigationReducer(initial, {
      type: 'loadSucceeded',
      mode: 'replace',
      result: { events: [sampleEvent] },
    });
    const reset = signInInvestigationReducer(loaded, { type: 'reset' });
    expect(reset.events).toHaveLength(0);

    const restored = signInInvestigationReducer(reset, { type: 'restore', state: loaded });
    expect(restored.events).toHaveLength(1);
    expect(restored.selectedEventId).toBe('evt-1');
    expect(restored.hasLoaded).toBe(true);
  });
});

describe('sign-in investigation controller regressions (C2, H1, H2)', () => {
  const userA: TenantNode = {
    id: 'user:mark-123',
    type: 'user',
    label: 'Mark Scout',
    subtitle: 'mark.scout@lumon.example',
    metadata: { upn: 'mark.scout@lumon.example' },
  };
  const userB: TenantNode = {
    id: 'user:helly-456',
    type: 'user',
    label: 'Helly R.',
    subtitle: 'helly.r@lumon.example',
    metadata: { upn: 'helly.r@lumon.example' },
  };
  const deviceNode: TenantNode = {
    id: 'device:dev-iphone',
    type: 'device',
    label: 'MARK-OUTIE-iPhone',
    metadata: { azureADDeviceId: 'aad-iphone-1' },
  };

  it('C2: switching subjects never leaks User A events into User B and restores User A from cache', async () => {
    const client = mockGraphClient({
      async getPage<T>(path: string): Promise<{ value: T[] }> {
        if (path.includes('mark-123')) {
          return { value: [rawSignIn({ id: 'evt-mark-1', userId: 'mark-123', userPrincipalName: 'mark.scout@lumon.example' }) as T] };
        }
        return { value: [rawSignIn({ id: 'evt-helly-1', userId: 'helly-456', userPrincipalName: 'helly.r@lumon.example' }) as T] };
      },
    });

    const controller = createSignInInvestigationController(client, { autoLoadDelayMs: 0 });
    controller.setNode(userA, false);
    await controller.load('replace');

    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-mark-1']);

    // Preview before effect runs must NEVER leak User A's events into User B
    expect(controller.getPreviewSnapshot(userB).state.events).toEqual([]);

    controller.setNode(userB, false);
    expect(controller.getSnapshot().events).toEqual([]);
    expect(controller.getSnapshot().hasLoaded).toBe(false);

    await controller.load('replace');
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-helly-1']);

    // Returning to User A restores User A's cached events cleanly
    controller.setNode(userA, false);
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-mark-1']);
    controller.dispose();
  });

  it('C2: projecting an event from a device subject keeps the device pinned without cross-subject bleed', async () => {
    const client = mockGraphClient({
      async getPage<T>(): Promise<{ value: T[] }> {
        return {
          value: [
            rawSignIn({
              id: 'evt-dev-1',
              deviceDetail: { deviceId: 'aad-iphone-1', displayName: 'MARK-OUTIE-iPhone' },
            }) as T,
            rawSignIn({
              id: 'evt-dev-2',
              deviceDetail: { deviceId: 'aad-iphone-1', displayName: 'MARK-OUTIE-iPhone' },
            }) as T,
          ],
        };
      },
    });

    const controller = createSignInInvestigationController(client, { autoLoadDelayMs: 0 });
    controller.setNode(deviceNode, false);
    await controller.load('replace');
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-dev-1', 'evt-dev-2']);

    // User clicks "Show on Graph" on evt-dev-2; workspace selects signInEvent:evt-dev-2 (which has userId mark-123)
    controller.pinProjection('evt-dev-2');
    const projectedEventNode: TenantNode = {
      id: 'signInEvent:evt-dev-2',
      type: 'signInEvent',
      label: 'Failure / Azure Portal',
      metadata: { userId: 'mark-123', userPrincipalName: 'mark.scout@lumon.example' },
    };
    controller.setNode(projectedEventNode, false);

    expect(controller.getActiveSubject()?.id).toBe('device:dev-iphone');
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-dev-1', 'evt-dev-2']);
    expect(controller.getSnapshot().selectedEventId).toBe('evt-dev-2');

    // Selecting a different user immediately clears the pin with zero bleed
    controller.setNode(userB, false);
    expect(controller.getActiveSubject()?.id).toBe('user:helly-456');
    expect(controller.getSnapshot().events).toEqual([]);
    controller.dispose();
  });

  it('H1: drops stale async responses when switching subjects mid-flight and debounces rapid clicks', async () => {
    vi.useFakeTimers();
    const pendingA = deferred<{ value: GraphSignIn[] }>();
    const pendingB = deferred<{ value: GraphSignIn[] }>();
    const calls: { path: string; scopes: string[] }[] = [];

    const client = mockGraphClient({
      getPage<T>(path: string, scopes: string[]): Promise<{ value: T[] }> {
        calls.push({ path, scopes });
        if (path.includes('mark-123')) {
          return pendingA.promise as Promise<{ value: T[] }>;
        }
        return pendingB.promise as Promise<{ value: T[] }>;
      },
    });

    const controller = createSignInInvestigationController(client, { autoLoadDelayMs: 180 });
    // Rapid clicks before debounce settles -> only User A fires when timer elapses
    controller.setNode(userB, true);
    controller.setNode(userA, true);
    await vi.advanceTimersByTimeAsync(180);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.scopes).toEqual(signInLogScopes); // includePolicyDetails defaults to false

    // Switch to User B while User A's request is still in-flight
    controller.setNode(userB, true);
    await vi.advanceTimersByTimeAsync(180);
    expect(calls).toHaveLength(2);

    // User B resolves first, then stale User A resolves late
    pendingB.resolve({
      value: [rawSignIn({ id: 'evt-helly-fresh', userId: 'helly-456', userPrincipalName: 'helly.r@lumon.example' })],
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-helly-fresh']);

    pendingA.resolve({
      value: [rawSignIn({ id: 'evt-mark-stale', userId: 'mark-123', userPrincipalName: 'mark.scout@lumon.example' })],
    });
    await Promise.resolve();
    await Promise.resolve();

    // Stale response for User A MUST NOT overwrite User B
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-helly-fresh']);
    controller.dispose();
  });

  it('H2: reloads immediately on the very first filter change after initial load', async () => {
    const observedCalls: { path: string; scopes: string[] }[] = [];
    const client = mockGraphClient({
      async getPage<T>(path: string, scopes: string[]): Promise<{ value: T[] }> {
        observedCalls.push({ path: decodeURIComponent(path), scopes });
        return {
          value: [rawSignIn({ id: `evt-${observedCalls.length}`, userId: 'mark-123', userPrincipalName: 'mark.scout@lumon.example' }) as T],
        };
      },
    });

    const controller = createSignInInvestigationController(client, { autoLoadDelayMs: 0 });
    controller.setNode(userA, false);
    await controller.load('replace');
    expect(observedCalls).toHaveLength(1);
    expect(observedCalls[0]?.scopes).toEqual(signInLogScopes);

    // VERY FIRST filter change after load must reload immediately!
    controller.setCaFilter('failed');
    await Promise.resolve();
    await Promise.resolve();
    expect(observedCalls).toHaveLength(2);
    expect(observedCalls[1]?.path).toContain("conditionalAccessStatus eq 'failure'");

    // Enabling policy details triggers immediate reload with Policy.Read.ConditionalAccess scope
    controller.setIncludePolicyDetails(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(observedCalls).toHaveLength(3);
    expect(observedCalls[2]?.scopes).toEqual([...signInLogScopes, ...conditionalAccessDetailScopes]);
    controller.dispose();
  });

  it('M10: preserves loaded sign-in events without refetching when autoLoad toggles off and back on (tab switch / inspector reopen)', async () => {
    const fetchCount = vi.fn();
    const client = mockGraphClient({
      async getPage<T>(): Promise<{ value: T[] }> {
        fetchCount();
        return {
          value: [rawSignIn({ id: 'evt-persisted', userId: 'mark-123', userPrincipalName: 'mark.scout@lumon.example' }) as T],
        };
      },
    });

    const controller = createSignInInvestigationController(client, { autoLoadDelayMs: 0 });
    controller.setNode(userA, true);
    await controller.load('replace');
    expect(fetchCount).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-persisted']);

    // Simulate switching away from Sign-ins tab (autoLoad: false) and back (autoLoad: true)
    controller.setNode(userA, false);
    controller.setNode(userA, true);
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchCount).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().events.map((e) => e.id)).toEqual(['evt-persisted']);
    expect(controller.getSnapshot().hasLoaded).toBe(true);
    controller.dispose();
  });

  it('forwards AbortSignal to GraphClient.getPage and aborts it when switching subjects mid-load', async () => {
    const first = deferred<{ value: GraphSignIn[] }>();
    const signals: Array<AbortSignal | undefined> = [];
    const client = mockGraphClient({
      async getPage<T>(_path: string, _scopes?: string[], _version?: 'v1.0' | 'beta', options?: { signal?: AbortSignal }) {
        signals.push(options?.signal);
        return (await first.promise) as { value: T[] };
      },
    });

    const controller = createSignInInvestigationController(client, { autoLoadDelayMs: 0 });
    controller.setNode(userA, false);
    const loadPromise = controller.load('replace');

    expect(signals).toHaveLength(1);
    expect(signals[0]).toBeDefined();
    expect(signals[0]?.aborted).toBe(false);

    controller.setNode(userB, false);
    expect(signals[0]?.aborted).toBe(true);

    first.reject(new DOMException('The operation was aborted.', 'AbortError'));
    await loadPromise;
    expect(controller.getSnapshot().error).toBeUndefined();
    controller.dispose();
  });
});
