import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import { applyCameraPose, cameraPoseForGraph, createOrthographicCamera } from './graphCamera';
import { boxesOverlap, computeVisibleLabels } from './graphLabelVisibility';
import { layoutGraph } from './graphLayout';

function makeDenseStressGraph(nodeCount = 260, edgeCount = 520): TenantGraph {
  const types: TenantNode['type'][] = [
    'user',
    'device',
    'group',
    'app',
    'compliancePolicy',
    'settingsCatalogPolicy',
    'assignmentFilter',
    'directoryRole',
  ];
  const nodes: TenantNode[] = Array.from({ length: nodeCount }, (_, index) => ({
    id: `${types[index % types.length]}:node-${index}`,
    label: index === 0 ? 'All Users' : `Tenant Object ${index} Security Policy`,
    metadata: index === 0 ? { virtual: true } : index % 17 === 0 ? { compliance: 'noncompliant' } : undefined,
    subtitle: `subtitle-${index}`,
    type: types[index % types.length],
  }));

  const edges: TenantEdge[] = [];
  for (let i = 0; i < edgeCount; i += 1) {
    const source = nodes[i % 18].id;
    const target = nodes[(i * 7 + 19) % nodeCount].id;
    if (source !== target) {
      edges.push({
        id: `edge-${i}`,
        source,
        target,
        type: i % 5 === 0 ? 'target' : 'memberOf',
      });
    }
  }

  return { nodes, edges };
}

describe('graph label visibility', () => {
  it('detects overlapping label boxes for collision rejection', () => {
    expect(
      boxesOverlap(
        { height: 20, width: 120, x: 40, y: 40 },
        { height: 20, width: 120, x: 100, y: 45 },
      ),
    ).toBe(true);

    expect(
      boxesOverlap(
        { height: 20, width: 120, x: 40, y: 40 },
        { height: 20, width: 120, x: 220, y: 90 },
      ),
    ).toBe(false);
  });

  it('maintains >= 12 non-overlapping visible labels and 0 faded smudges at orthographic overview fit on 1440x900 and 1280x720', () => {
    const graph = makeDenseStressGraph(260, 520);
    const layout = layoutGraph(graph, { centralNodeId: graph.nodes[0].id, layoutMode: 'hopRing' });

    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
      [752, 838],
      [592, 658],
    ] as const) {
      const camera = createOrthographicCamera(width, height);
      const controls = { target: new THREE.Vector3(), update: vi.fn() } as unknown as OrbitControls;
      applyCameraPose(camera, controls, cameraPoseForGraph(camera, controls, layout.positions));
      camera.updateMatrixWorld();

      const occupiedHeaderBoxes = layout.zones.map((zone) => {
        const projected = zone.labelPosition.clone().project(camera);
        const x = ((projected.x + 1) / 2) * width;
        const y = ((-projected.y + 1) / 2) * height;
        return { height: 22, width: 110, x: x - 55, y: y - 11 };
      });

      const result = computeVisibleLabels({
        camera,
        centralNodeId: graph.nodes[0].id,
        graph,
        hoverNodeId: graph.nodes[1].id,
        occupiedBoxes: occupiedHeaderBoxes,
        positions: layout.positions,
        selectedNodeId: graph.nodes[0].id,
        viewportHeight: height,
        viewportWidth: width,
      });

      expect(result.telemetry.visibleLabelCount).toBeGreaterThanOrEqual(12);
      expect(result.telemetry.fadedLabelCount).toBe(0);
      expect(result.telemetry.labelOverlapCount).toBe(0);
      expect(result.telemetry.labelBoxes.every((box) => !box.faded)).toBe(true);
      expect(result.labels.some((label) => label.nodeId === graph.nodes[0].id)).toBe(true);

      // Zero overlapping accepted boxes among node labels AND against zone headers
      for (let i = 0; i < result.telemetry.labelBoxes.length; i += 1) {
        const box = result.telemetry.labelBoxes[i];
        for (const headerBox of occupiedHeaderBoxes) {
          expect(boxesOverlap(box, headerBox)).toBe(false);
        }
        for (let j = i + 1; j < result.telemetry.labelBoxes.length; j += 1) {
          expect(boxesOverlap(box, result.telemetry.labelBoxes[j])).toBe(false);
        }
      }
    }
  });

  it('frustum-culls off-screen high-priority nodes so they never consume budget', () => {
    const graph: TenantGraph = {
      nodes: [
        { id: 'user:offscreen', type: 'user', label: 'Offscreen Selected User' },
        { id: 'user:visible', type: 'user', label: 'Visible Center User' },
      ],
      edges: [],
    };
    const positions = new Map<string, THREE.Vector3>([
      ['user:offscreen', new THREE.Vector3(2500, 2500, 0)],
      ['user:visible', new THREE.Vector3(0, 0, 0)],
    ]);

    const camera = createOrthographicCamera(800, 600);
    const controls = { target: new THREE.Vector3(), update: vi.fn() } as unknown as OrbitControls;
    applyCameraPose(camera, controls, {
      position: new THREE.Vector3(0, 0, 520),
      target: new THREE.Vector3(0, 0, 0),
      zoom: 1,
    });
    camera.updateMatrixWorld();

    const result = computeVisibleLabels({
      camera,
      graph,
      positions,
      selectedNodeId: 'user:offscreen',
      viewportHeight: 600,
      viewportWidth: 800,
    });

    expect(result.labels.map((label) => label.nodeId)).toEqual(['user:visible']);
    expect(result.telemetry.visibleLabelCount).toBe(1);
    expect(result.telemetry.fadedLabelCount).toBe(0);
    expect(result.telemetry.labelOverlapCount).toBe(0);
  });

  it('uses 4-slot placement so selected and adjacent hovered nodes do not overlap', () => {
    const graph: TenantGraph = {
      nodes: [
        { id: 'user:a', type: 'user', label: 'Selected Admin' },
        { id: 'user:b', type: 'user', label: 'Hovered Neighbor' },
      ],
      edges: [{ id: 'e1', source: 'user:a', target: 'user:b', type: 'memberOf' }],
    };
    const positions = new Map<string, THREE.Vector3>([
      ['user:a', new THREE.Vector3(0, 0, 0)],
      ['user:b', new THREE.Vector3(8, 0, 0)],
    ]);

    const camera = createOrthographicCamera(900, 600);
    camera.updateMatrixWorld();

    const result = computeVisibleLabels({
      camera,
      graph,
      hoverNodeId: 'user:b',
      positions,
      selectedNodeId: 'user:a',
      viewportHeight: 600,
      viewportWidth: 900,
    });

    expect(result.labels).toHaveLength(2);
    expect(boxesOverlap(result.labels[0], result.labels[1])).toBe(false);
    expect(result.labels[0].slot).not.toBe(result.labels[1].slot);
  });
});
