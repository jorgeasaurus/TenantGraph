import { describe, expect, it } from 'vitest';
import { GraphError } from '../../graph/client';
import { classifyConditionalAccess } from '../../graph/signInLogs';
import type { SignInEvent } from '../../models/signInLog';
import type { TenantNode } from '../../models/tenantGraph';
import {
  initialSignInInvestigationState,
  signInErrorMessage,
  signInInvestigationReducer,
  signInSubjectKey,
} from './useSignInInvestigation';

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

  it('defaults includePolicyDetails to true and preserves cached events on restore', () => {
    const initial = initialSignInInvestigationState();
    expect(initial.includePolicyDetails).toBe(true);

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
