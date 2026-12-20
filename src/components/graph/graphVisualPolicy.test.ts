import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { TenantEdge, TenantNode } from '../../models/tenantGraph';
import { directionEndpoints, edgeVisual, labelPriority, nodeDisplayOpacity } from './graphVisualPolicy';

describe('graph visual policy', () => {
  it('assigns distinct line styles for key relationship types', () => {
    expect(edgeVisual('assignment')).toMatchObject({ opacity: 0.74, pattern: 'solid' });
    expect(edgeVisual('memberOf')).toMatchObject({ dashSize: 8.4, gapSize: 5.8, pattern: 'mediumDash' });
    expect(edgeVisual('primaryUser')).toMatchObject({ doubleLine: true, pattern: 'doubleRail' });
    expect(edgeVisual('filteredBy')).toMatchObject({ dashSize: 1.4, gapSize: 4.4, pattern: 'dotDash' });
    expect(edgeVisual('detectedApp')).toMatchObject({ animated: true, pattern: 'dotted' });
    expect(edgeVisual('scopeTag')).toMatchObject({ opacity: 0.42, pattern: 'longDash' });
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
        edge: { type: 'evaluatedPolicy', label: 'Report-only block', metadata: { caOutcome: 'reportOnlyFailure', caResult: 'reportOnlyFailure' } },
      },
      {
        name: 'evaluatedPolicy:notApplied',
        edge: { type: 'evaluatedPolicy', label: 'Not applied', metadata: { caOutcome: 'notApplied', caResult: 'notApplied' } },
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
      expect(tuples.has(nonColorTuple), `Duplicate non-color tuple ${nonColorTuple} for ${item.name} and ${tuples.get(nonColorTuple)}`).toBe(false);
      tuples.set(nonColorTuple, item.name);
    }

    expect(tuples.size).toBe(semanticCases.length);
  });

  it('points primary-user arrows from user to device regardless of edge order', () => {
    const user: TenantNode = { id: 'user:1', type: 'user', label: 'Adele Vance' };
    const device: TenantNode = { id: 'device:1', type: 'device', label: 'SURFACE-01' };
    const source = new THREE.Vector3(1, 0, 0);
    const target = new THREE.Vector3(2, 0, 0);
    const edge: TenantEdge = { id: 'edge:1', source: device.id, target: user.id, type: 'primaryUser' };

    expect(directionEndpoints(edge, source, target, device, user)).toEqual({
      source: target,
      target: source,
    });
  });

  it('returns directional endpoints for all causal, CA, assignment, and filter edge types', () => {
    const source = new THREE.Vector3(0, 0, 0);
    const target = new THREE.Vector3(10, 0, 0);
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
