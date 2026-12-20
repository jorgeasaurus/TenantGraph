import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  applyCameraPose,
  cameraPoseForGraph,
  cameraPoseForTilt,
  cameraPoseForZone,
  createOrthographicCamera,
  ORTHO_TILT_25D_Y,
  panPoseIfPointsOffscreen,
  pixelsPerWorldUnit,
  resizeOrthographicCamera,
} from './graphCamera';
import type { GraphZone } from './graphLayout';

function makeMockControls(): OrbitControls {
  return {
    target: new THREE.Vector3(0, 0, 0),
    update: vi.fn(),
  } as unknown as OrbitControls;
}

describe('graph orthographic camera', () => {
  it('frames a full graph centered in XY with positive orthographic zoom', () => {
    const camera = createOrthographicCamera(1280, 720);
    const controls = makeMockControls();
    const positions = new Map([
      ['center', new THREE.Vector3(0, 0, 0)],
      ['right', new THREE.Vector3(120, 40, 0)],
      ['left', new THREE.Vector3(-80, -40, 0)],
    ]);

    const pose = cameraPoseForGraph(camera, controls, positions);

    expect(pose.target.x).toBeCloseTo(20, 1);
    expect(pose.target.y).toBeCloseTo(0, 1);
    expect(pose.position.x).toBeCloseTo(20, 1);
    expect(pose.position.y).toBeCloseTo(0, 1);
    expect(pose.zoom).toBeGreaterThan(0.5);
    expect(pose.zoom).toBeLessThanOrEqual(1.45);
  });

  it('fits a zone to its actual node bounds instead of its loose boundary center', () => {
    const camera = createOrthographicCamera(1280, 720);
    const controls = makeMockControls();
    const zone: GraphZone = {
      boundary: [
        new THREE.Vector3(-500, -500, -4),
        new THREE.Vector3(500, -500, -4),
        new THREE.Vector3(500, 500, -4),
      ],
      center: new THREE.Vector3(0, 0, 0),
      color: '#3fd1ff',
      id: 'apps',
      label: 'Apps',
      labelPosition: new THREE.Vector3(0, 520, 1),
      nodeCount: 3,
      nodeIds: ['app:one', 'app:two', 'app:three'],
      order: 3,
      radius: 500,
    };

    const pose = cameraPoseForZone(camera, controls, zone, [
      new THREE.Vector3(100, -40, 0),
      new THREE.Vector3(128, -36, 0),
      new THREE.Vector3(116, -20, 0),
    ]);

    expect(pose.target.x).toBeCloseTo(114, 0);
    expect(pose.target.y).toBeCloseTo(-30, 0);
    expect(pose.target.distanceTo(zone.center)).toBeGreaterThan(100);
  });

  it('preserves zoom and pan target across viewport resizes without snapping', () => {
    const camera = createOrthographicCamera(1440, 900);
    const controls = makeMockControls();
    applyCameraPose(camera, controls, {
      position: new THREE.Vector3(180, -90, 520),
      target: new THREE.Vector3(180, -90, 0),
      zoom: 1.35,
    });

    resizeOrthographicCamera(camera, 1080, 820);

    expect(camera.zoom).toBeCloseTo(1.35, 5);
    expect(controls.target.x).toBeCloseTo(180, 5);
    expect(controls.target.y).toBeCloseTo(-90, 5);
    expect(camera.position.x).toBeCloseTo(180, 5);
    expect(camera.position.y).toBeCloseTo(-90, 5);
    expect(pixelsPerWorldUnit(camera, 820)).toBeCloseTo(1.35, 5);
  });

  it('eliminates perspective foreshortening across arbitrary XY positions', () => {
    const camera = createOrthographicCamera(1440, 900);
    camera.zoom = 0.8;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const spanAtOrigin = projectedPixelWidth(camera, new THREE.Vector3(0, 0, 0), 30, 1440);
    const spanAtCorner = projectedPixelWidth(camera, new THREE.Vector3(420, -310, 0), 30, 1440);

    expect(spanAtOrigin).toBeCloseTo(24, 3);
    expect(spanAtCorner).toBeCloseTo(spanAtOrigin, 5);
  });

  it('toggles between crisp 2D and gentle 2.5D tilt while keeping target and zoom intact', () => {
    const camera = createOrthographicCamera(1280, 720);
    const controls = makeMockControls();
    applyCameraPose(camera, controls, {
      position: new THREE.Vector3(40, 20, 520),
      target: new THREE.Vector3(40, 20, 0),
      zoom: 0.9,
    });

    const tilted = cameraPoseForTilt(camera, controls, true);
    expect(tilted.target.x).toBeCloseTo(40, 5);
    expect(tilted.target.y).toBeCloseTo(20, 5);
    expect(tilted.position.y).toBeCloseTo(20 + ORTHO_TILT_25D_Y, 5);
    expect(tilted.zoom).toBeCloseTo(0.9, 5);
  });

  it('does not pan during incremental expansion when new nodes are already in view, and gently pans without changing zoom when offscreen', () => {
    const camera = createOrthographicCamera(1000, 700);
    const controls = makeMockControls();
    applyCameraPose(camera, controls, {
      position: new THREE.Vector3(0, 0, 520),
      target: new THREE.Vector3(0, 0, 0),
      zoom: 1,
    });

    expect(
      panPoseIfPointsOffscreen(camera, controls, [
        new THREE.Vector3(120, 80, 0),
        new THREE.Vector3(-90, 40, 0),
      ]),
    ).toBeUndefined();

    const panned = panPoseIfPointsOffscreen(camera, controls, [
      new THREE.Vector3(800, 400, 0),
      new THREE.Vector3(860, 420, 0),
    ]);
    expect(panned).toBeDefined();
    expect(panned?.zoom).toBeCloseTo(1, 5);
    expect(panned?.target.x).toBeGreaterThan(200);
    expect(panned?.target.y).toBeGreaterThan(100);
  });
});

function projectedPixelWidth(
  camera: THREE.OrthographicCamera,
  center: THREE.Vector3,
  worldWidth: number,
  viewportWidth: number,
): number {
  const left = center.clone().add(new THREE.Vector3(-worldWidth / 2, 0, 0)).project(camera);
  const right = center.clone().add(new THREE.Vector3(worldWidth / 2, 0, 0)).project(camera);
  return ((right.x - left.x) / 2) * viewportWidth;
}
