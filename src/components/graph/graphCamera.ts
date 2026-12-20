import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GraphZone } from './graphLayout';

export type CameraPose = {
  position: THREE.Vector3;
  target: THREE.Vector3;
  zoom: number;
};

export type CameraFitOptions = {
  margin?: number;
  maxZoom?: number;
  minSpan?: number;
  padding?: number;
  tilt25D?: boolean;
};

export const ORTHO_CAMERA_Z = 520;
export const ORTHO_TILT_25D_Y = -175;
export const MIN_CAMERA_ZOOM = 0.14;
export const MAX_CAMERA_ZOOM = 4.2;

export function createOrthographicCamera(width = 1280, height = 720): THREE.OrthographicCamera {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const camera = new THREE.OrthographicCamera(-safeW / 2, safeW / 2, safeH / 2, -safeH / 2, -600, 2000);
  camera.position.set(0, 0, ORTHO_CAMERA_Z);
  camera.up.set(0, 1, 0);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  return camera;
}

export function resizeOrthographicCamera(
  camera: THREE.OrthographicCamera,
  width: number,
  height: number,
): void {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  camera.left = -safeW / 2;
  camera.right = safeW / 2;
  camera.top = safeH / 2;
  camera.bottom = -safeH / 2;
  camera.updateProjectionMatrix();
}

export function pixelsPerWorldUnit(camera: THREE.OrthographicCamera, viewportHeight?: number): number {
  const frustumHeight = Math.max(1, camera.top - camera.bottom);
  const pixelHeight = viewportHeight && viewportHeight > 0 ? viewportHeight : frustumHeight;
  return (pixelHeight * camera.zoom) / frustumHeight;
}

export function fitCameraToGraph(
  camera: THREE.OrthographicCamera,
  controls: OrbitControls,
  positions: Map<string, THREE.Vector3>,
  options: CameraFitOptions = {},
): void {
  applyCameraPose(camera, controls, cameraPoseForGraph(camera, controls, positions, options));
}

export function cameraPoseForGraph(
  camera: THREE.OrthographicCamera,
  _controls: OrbitControls,
  positions: Map<string, THREE.Vector3> | Iterable<THREE.Vector3>,
  options: CameraFitOptions = {},
): CameraPose {
  const points = positions instanceof Map ? positions.values() : positions;
  return cameraPoseForPoints(camera, points, {
    margin: options.margin ?? 112,
    maxZoom: options.maxZoom ?? 1.45,
    minSpan: options.minSpan ?? 240,
    padding: options.padding ?? 1.14,
    tilt25D: options.tilt25D ?? false,
  });
}

export function cameraPoseForZone(
  camera: THREE.OrthographicCamera,
  _controls: OrbitControls,
  zone: GraphZone,
  nodePositions: Iterable<THREE.Vector3> = zone.boundary,
  options: CameraFitOptions = {},
): CameraPose {
  const points = [...nodePositions];
  return cameraPoseForPoints(camera, points.length > 0 ? points : zone.boundary, {
    margin: options.margin ?? 84,
    maxZoom: options.maxZoom ?? 1.8,
    minSpan: options.minSpan ?? 180,
    padding: options.padding ?? 1.2,
    tilt25D: options.tilt25D ?? false,
  });
}

export function cameraPoseForTilt(
  camera: THREE.OrthographicCamera,
  controls: OrbitControls,
  tilt25D: boolean,
): CameraPose {
  const target = controls.target.clone();
  target.z = 0;
  return {
    position: new THREE.Vector3(target.x, target.y + (tilt25D ? ORTHO_TILT_25D_Y : 0), ORTHO_CAMERA_Z),
    target,
    zoom: camera.zoom,
  };
}

export function panPoseIfPointsOffscreen(
  camera: THREE.OrthographicCamera,
  controls: OrbitControls,
  points: readonly THREE.Vector3[],
  tilt25D = false,
): CameraPose | undefined {
  if (points.length === 0) {
    return undefined;
  }

  const halfVisibleW = Math.max(1, (camera.right - camera.left) / (2 * Math.max(camera.zoom, 0.05)));
  const halfVisibleH = Math.max(1, (camera.top - camera.bottom) / (2 * Math.max(camera.zoom, 0.05)));
  const minX = controls.target.x - halfVisibleW * 0.92;
  const maxX = controls.target.x + halfVisibleW * 0.92;
  const minY = controls.target.y - halfVisibleH * 0.92;
  const maxY = controls.target.y + halfVisibleH * 0.92;

  let offscreenCount = 0;
  let sumX = 0;
  let sumY = 0;

  for (const point of points) {
    sumX += point.x;
    sumY += point.y;
    if (point.x < minX || point.x > maxX || point.y < minY || point.y > maxY) {
      offscreenCount += 1;
    }
  }

  if (offscreenCount / points.length <= 0.5) {
    return undefined;
  }

  const centroidX = sumX / points.length;
  const centroidY = sumY / points.length;
  const nextTarget = new THREE.Vector3(
    THREE.MathUtils.lerp(controls.target.x, centroidX, 0.55),
    THREE.MathUtils.lerp(controls.target.y, centroidY, 0.55),
    0,
  );

  return {
    position: new THREE.Vector3(nextTarget.x, nextTarget.y + (tilt25D ? ORTHO_TILT_25D_Y : 0), ORTHO_CAMERA_Z),
    target: nextTarget,
    zoom: camera.zoom,
  };
}

export function applyCameraPose(
  camera: THREE.OrthographicCamera,
  controls: OrbitControls,
  pose: CameraPose,
): void {
  camera.position.copy(pose.position);
  camera.zoom = clampZoom(pose.zoom);
  camera.updateProjectionMatrix();
  controls.target.copy(pose.target);
  controls.update();
}

function cameraPoseForPoints(
  camera: THREE.OrthographicCamera,
  points: Iterable<THREE.Vector3>,
  options: Required<CameraFitOptions>,
): CameraPose {
  const pointList = [...points];
  const frustumWidth = Math.max(1, camera.right - camera.left);
  const frustumHeight = Math.max(1, camera.top - camera.bottom);

  if (pointList.length === 0) {
    return {
      position: new THREE.Vector3(0, options.tilt25D ? ORTHO_TILT_25D_Y : 0, ORTHO_CAMERA_Z),
      target: new THREE.Vector3(0, 0, 0),
      zoom: 1,
    };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const point of pointList) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const spanX = Math.max(options.minSpan, (maxX - minX + options.margin * 2) * options.padding);
  const spanY = Math.max(options.minSpan, (maxY - minY + options.margin * 2) * options.padding);

  const fitZoom = Math.min(frustumWidth / spanX, frustumHeight / spanY);
  const zoom = clampZoom(Math.min(options.maxZoom, fitZoom));
  const target = new THREE.Vector3(centerX, centerY, 0);

  return {
    position: new THREE.Vector3(centerX, centerY + (options.tilt25D ? ORTHO_TILT_25D_Y : 0), ORTHO_CAMERA_Z),
    target,
    zoom,
  };
}

function clampZoom(zoom: number): number {
  return Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, zoom));
}
