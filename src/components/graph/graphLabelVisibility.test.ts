import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { applyCameraPose, cameraPoseForGraph, createOrthographicCamera } from './graphCamera';
import { boxesOverlap, updateGraphLabels, type GraphLabelData } from './graphLabelVisibility';
import { layoutGraph } from './graphLayout';

describe('graph label visibility', () => {
  it('detects overlapping label boxes for collision fading', () => {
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

  it('prevents label starvation at overview orthographic zoom with zero overlap on a 250-node dense graph', () => {
    const nodes = Array.from({ length: 250 }, (_, i) => ({
      id: `node:${i}`,
      label: i === 0 ? 'Mark Scout' : `Tenant Object ${i}`,
      type: i % 3 === 0 ? ('group' as const) : i % 3 === 1 ? ('device' as const) : ('app' as const),
    }));
    const edges = Array.from({ length: 249 }, (_, i) => ({
      id: `e:${i}`,
      source: `node:${Math.floor(i / 4)}`,
      target: `node:${i + 1}`,
      type: 'assignment' as const,
    }));

    const layout = layoutGraph({ nodes, edges }, { centralNodeId: 'node:0', layoutMode: 'hopRing' });

    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
    ] as const) {
      const camera = createOrthographicCamera(width, height);
      const controls = { target: new THREE.Vector3(), update: vi.fn() } as unknown as OrbitControls;
      applyCameraPose(camera, controls, cameraPoseForGraph(camera, controls, layout.positions));
      camera.updateMatrixWorld();

      const labels = nodes.map((node, index) => {
        const pos = layout.positions.get(node.id)!;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
        sprite.position.copy(pos);
        sprite.userData.graphLabel = {
          basePosition: pos.clone(),
          direct: index > 0 && index <= 8,
          labelText: node.label,
          nodeId: node.id,
          priority: index === 0 ? 100 : index <= 8 ? 78 : 24 + (index % 20),
          prominent: index === 0,
          selected: index === 0,
        } satisfies GraphLabelData;
        return sprite;
      });

      const renderer = {
        domElement: {
          clientHeight: height,
          clientWidth: width,
          getBoundingClientRect: () => ({ height, left: 0, top: 0, width }),
        },
      } as unknown as THREE.WebGLRenderer;

      const telemetry = updateGraphLabels(labels, camera, controls, renderer, undefined);

      expect(telemetry.visibleLabelCount).toBeGreaterThanOrEqual(12);
      expect(telemetry.fadedLabelCount).toBe(0);
      expect(telemetry.labelBoxes.some((box) => box.nodeId === 'node:0')).toBe(true);

      for (let i = 0; i < telemetry.labelBoxes.length; i += 1) {
        for (let j = i + 1; j < telemetry.labelBoxes.length; j += 1) {
          expect(boxesOverlap(telemetry.labelBoxes[i], telemetry.labelBoxes[j])).toBe(false);
        }
      }
    }
  });

  it('culls off-screen high-priority nodes before consuming the label budget', () => {
    const camera = createOrthographicCamera(800, 600);
    const controls = { target: new THREE.Vector3(), update: vi.fn() } as unknown as OrbitControls;
    applyCameraPose(camera, controls, {
      position: new THREE.Vector3(0, 0, 520),
      target: new THREE.Vector3(0, 0, 0),
      zoom: 1,
    });
    camera.updateMatrixWorld();

    const makeSprite = (nodeId: string, x: number, y: number, priority: number) => {
      const pos = new THREE.Vector3(x, y, 0);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
      sprite.position.copy(pos);
      sprite.userData.graphLabel = {
        basePosition: pos.clone(),
        direct: false,
        labelText: nodeId,
        nodeId,
        priority,
        selected: false,
      } satisfies GraphLabelData;
      return sprite;
    };

    const labels = [
      makeSprite('offscreen-high', 2500, 2500, 99),
      makeSprite('onscreen-normal', 0, 0, 20),
    ];

    const renderer = {
      domElement: {
        clientHeight: 600,
        clientWidth: 800,
        getBoundingClientRect: () => ({ height: 600, left: 0, top: 0, width: 800 }),
      },
    } as unknown as THREE.WebGLRenderer;

    const telemetry = updateGraphLabels(labels, camera, controls, renderer, undefined);

    expect(telemetry.visibleLabelCount).toBe(1);
    expect(telemetry.labelBoxes.map((b) => b.nodeId)).toEqual(['onscreen-normal']);
  });
});
