import { describe, expect, it } from 'vitest';
import type { TenantEdge, TenantNode } from '../../models/tenantGraph';
import {
  directionEndpoints,
  edgeVisual,
  labelPriority,
  nodeDisplayOpacity,
  nodeStateAnnotation,
} from './graphVisualPolicy';

describe('graph visual policy', () => {
  it('assigns distinct SVG line styles for key relationship types', () => {
    expect(edgeVisual('assignment')).toMatchObject({ pattern: 'solid' });
    expect(edgeVisual('memberOf')).toMatchObject({ dashArray: '6 3.5', pattern: 'mediumDash' });
    expect(edgeVisual('primaryUser')).toMatchObject({ doubleLine: true, pattern: 'doubleRail' });
    expect(edgeVisual('filteredBy')).toMatchObject({ dashArray: '5 2.5 1.5 2.5', pattern: 'dotDash' });
    expect(edgeVisual('detectedApp')).toMatchObject({ animated: true, pattern: 'dotted' });
    expect(edgeVisual('scopeTag')).toMatchObject({ dashArray: '9 4', pattern: 'longDash' });
    expect(
      edgeVisual({ type: 'target', label: 'Excludes', metadata: { targetMode: 'exclude' } }),
    ).toMatchObject({ color: '#f43f5e', dashArray: '4 3', pattern: 'shortDash' });
  });

  it('guarantees unique non-color-only (pattern, width, glyph, arrowStyle) tuples across semantic edge classes', () => {
    const semanticCases: Array<{ edge: Pick<TenantEdge, 'label' | 'metadata' | 'type'>; name: string }> = [
      { name: 'target:include', edge: { type: 'target', label: 'Target', metadata: { targetMode: 'include' } } },
      { name: 'target:exclude', edge: { type: 'target', label: 'Excludes', metadata: { targetMode: 'exclude' } } },
      { name: 'filteredBy:include', edge: { type: 'filteredBy', label: 'Included by filter', metadata: { filterMode: 'include' } } },
      { name: 'filteredBy:exclude', edge: { type: 'filteredBy', label: 'Excluded by filter', metadata: { filterMode: 'exclude' } } },
      { name: 'blockedBy', edge: { type: 'blockedBy', label: 'Blocked by' } },
      {
        name: 'evaluatedPolicy:reportOnlyFailure',
        edge: {
          type: 'evaluatedPolicy',
          label: 'Report-only block',
          metadata: { caOutcome: 'reportOnlyFailure', caResult: 'reportOnlyFailure' },
        },
      },
      {
        name: 'evaluatedPolicy:notApplied',
        edge: {
          type: 'evaluatedPolicy',
          label: 'Not applied',
          metadata: { caOutcome: 'notApplied', caResult: 'notApplied' },
        },
      },
      { name: 'grantedBy', edge: { type: 'grantedBy', label: 'Granted by' } },
      { name: 'primaryUser', edge: { type: 'primaryUser', label: 'Primary user' } },
      { name: 'memberOf', edge: { type: 'memberOf', label: 'Member of' } },
    ];

    const tuples = new Map<string, string>();
    for (const item of semanticCases) {
      const visual = edgeVisual(item.edge);
      expect(visual.semanticKey).toBe(item.name);
      const nonColorTuple = `${visual.pattern}|${visual.width}|${visual.glyph}|${visual.arrowStyle}`;
      expect(
        tuples.has(nonColorTuple),
        `Duplicate non-color tuple ${nonColorTuple} for ${item.name} and ${tuples.get(nonColorTuple)}`,
      ).toBe(false);
      tuples.set(nonColorTuple, item.name);
    }

    expect(tuples.size).toBe(semanticCases.length);
  });

  it('points primary-user arrows from user to device regardless of edge order', () => {
    const user: TenantNode = { id: 'user:1', type: 'user', label: 'Adele Vance' };
    const device: TenantNode = { id: 'device:1', type: 'device', label: 'SURFACE-01' };
    const source = { x: 1, y: 0 };
    const target = { x: 2, y: 0 };
    const edge: TenantEdge = { id: 'edge:1', source: device.id, target: user.id, type: 'primaryUser' };

    expect(directionEndpoints(edge, source, target, device, user)).toEqual({
      source: target,
      target: source,
    });
  });

  it('returns directional endpoints for all causal, CA, assignment, and filter edge types', () => {
    const source = { x: 0, y: 0 };
    const target = { x: 10, y: 0 };
    const directedTypes: TenantEdge['type'][] = [
      'primaryUser',
      'memberOf',
      'member',
      'assignment',
      'target',
      'filteredBy',
      'detectedApp',
      'signedIn',
      'accessed',
      'evaluatedPolicy',
      'blockedBy',
      'grantedBy',
    ];

    for (const type of directedTypes) {
      const endpoints = directionEndpoints({ id: `e:${type}`, source: 'a', target: 'b', type }, source, target);
      expect(endpoints, `Missing directionEndpoints for ${type}`).toBeDefined();
    }
  });

  it('encodes report-only/disabled CA policies, built-in groups, and noncompliant devices without color-only signals', () => {
    const reportOnlyPolicy: TenantNode = {
      id: 'conditionalAccessPolicy:1',
      type: 'conditionalAccessPolicy',
      label: 'Require MFA (Preview)',
      metadata: { caOutcome: 'reportOnlyFailure', result: 'reportOnlyFailure' },
    };
    expect(nodeStateAnnotation(reportOnlyPolicy)).toMatchObject({
      hollowDashed: true,
      disabledStyle: false,
      stateLabel: 'Report-only',
    });

    const disabledPolicy: TenantNode = {
      id: 'conditionalAccessPolicy:2',
      type: 'conditionalAccessPolicy',
      label: 'Legacy Block',
      metadata: { state: 'disabled' },
    };
    expect(nodeStateAnnotation(disabledPolicy)).toMatchObject({
      hollowDashed: true,
      disabledStyle: true,
      stateLabel: 'Disabled',
    });

    const allUsers: TenantNode = {
      id: 'group:all-users',
      type: 'group',
      label: 'All Users',
      metadata: { virtual: true },
    };
    expect(nodeStateAnnotation(allUsers)).toMatchObject({
      hollowDashed: true,
      stateLabel: 'Built-in',
    });

    const noncompliantDevice: TenantNode = {
      id: 'device:bad',
      type: 'device',
      label: 'MARK-OUTIE-iPhone',
      metadata: { compliance: 'noncompliant' },
    };
    expect(nodeStateAnnotation(noncompliantDevice)).toMatchObject({
      noncompliantRing: true,
      hollowDashed: false,
    });
  });

  it('badges failed sign-in events as "Blocked" ONLY when a blockedBy CA edge exists, otherwise "Failed" (Fable M2)', () => {
    const signInNode: TenantNode = {
      id: 'signInEvent:evt-1',
      type: 'signInEvent',
      label: 'Failure / Exchange Online',
      metadata: { result: 'Failure', ca: 'Not applied' },
    };

    const nonCaEdges: TenantEdge[] = [
      { id: 'e1', source: 'user:1', target: signInNode.id, type: 'signedIn' },
      { id: 'e2', source: signInNode.id, target: 'cloudApp:1', type: 'accessed' },
      { id: 'e3', source: signInNode.id, target: 'conditionalAccessPolicy:1', type: 'evaluatedPolicy' },
    ];
    expect(nodeStateAnnotation(signInNode, nonCaEdges)).toMatchObject({
      badgeLabel: 'Failed',
      badgeTone: 'danger',
    });

    const blockedEdges: TenantEdge[] = [
      ...nonCaEdges,
      { id: 'e4', source: signInNode.id, target: 'conditionalAccessPolicy:2', type: 'blockedBy' },
    ];
    expect(nodeStateAnnotation(signInNode, blockedEdges)).toMatchObject({
      badgeLabel: 'Blocked',
      badgeTone: 'danger',
    });
  });

  it('prioritizes selected and direct labels over distant labels', () => {
    expect(labelPriority(true, false, undefined)).toBeGreaterThan(labelPriority(false, true, undefined));
    expect(labelPriority(false, false, 1)).toBeGreaterThan(labelPriority(false, false, 2));
    expect(labelPriority(false, false, 2)).toBeGreaterThan(labelPriority(false, false, undefined));
  });

  it('keeps object icons slightly translucent unless they are already relationship-dimmed', () => {
    expect(nodeDisplayOpacity(1, false)).toBe(0.97);
    expect(nodeDisplayOpacity(1, true)).toBe(1);
    expect(nodeDisplayOpacity(0.6, false)).toBe(0.6);
  });
});
