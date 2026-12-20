import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { pixelsPerWorldUnit } from './graphCamera';

export type GraphLabelData = {
  basePosition?: THREE.Vector3;
  direct: boolean;
  labelText?: string;
  nodeId: string;
  priority: number;
  prominent?: boolean;
  relationshipDistance?: number;
  selected: boolean;
};

export type GraphLabelBox = {
  faded: boolean;
  height: number;
  nodeId: string;
  opacity: number;
  width: number;
  x: number;
  y: number;
};

export type GraphLabelTelemetry = {
  fadedLabelCount: number;
  labelBoxes: GraphLabelBox[];
  totalLabelCount: number;
  visibleLabelCount: number;
};

export function updateGraphLabels(
  labels: THREE.Sprite[],
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera,
  controls: OrbitControls,
  renderer: THREE.WebGLRenderer,
  hoverNodeId: string | undefined,
  scratchVector = new THREE.Vector3(),
): GraphLabelTelemetry {
  if (labels.length === 0) {
    return {
      fadedLabelCount: 0,
      labelBoxes: [],
      totalLabelCount: 0,
      visibleLabelCount: 0,
    };
  }

  const rect = renderer.domElement.getBoundingClientRect();
  const viewportWidth = Math.max(1, rect.width || renderer.domElement.clientWidth || 1280);
  const viewportHeight = Math.max(1, rect.height || renderer.domElement.clientHeight || 720);
  const pxPerUnit =
    camera instanceof THREE.OrthographicCamera
      ? pixelsPerWorldUnit(camera, viewportHeight)
      : 320 / Math.max(1, camera.position.distanceTo(controls.target));

  const zoomTier = pxPerUnit < 0.55 ? 'overview' : pxPerUnit < 1.15 ? 'cluster' : 'detail';
  const areaBudget = Math.max(12, Math.min(64, Math.floor((viewportWidth * viewportHeight) / 16000)));
  const maxVisibleLabels =
    zoomTier === 'overview'
      ? Math.min(areaBudget, 32)
      : zoomTier === 'cluster'
        ? Math.min(areaBudget + 8, 48)
        : Math.min(areaBudget + 20, 72);

  const candidates: Array<{
    basePosition: THREE.Vector3;
    data: GraphLabelData;
    hovered: boolean;
    label: THREE.Sprite;
    priority: number;
    screenX: number;
    screenY: number;
    selected: boolean;
  }> = [];

  for (const label of labels) {
    const data = label.userData.graphLabel as GraphLabelData;
    const basePosition = data.basePosition ?? label.position;
    const screen = scratchVector.copy(basePosition).project(camera);
    if (screen.z < -1 || screen.z > 1) {
      continue;
    }

    const screenX = ((screen.x + 1) / 2) * viewportWidth;
    const screenY = ((-screen.y + 1) / 2) * viewportHeight;
    if (screenX < -56 || screenX > viewportWidth + 56 || screenY < -28 || screenY > viewportHeight + 28) {
      continue;
    }

    const hovered = data.nodeId === hoverNodeId;
    const selected = data.selected;

    candidates.push({
      basePosition,
      data,
      hovered,
      label,
      priority: selected ? 100 : hovered ? 98 : data.priority,
      screenX,
      screenY,
      selected,
    });
  }

  const sortedCandidates = candidates.toSorted(
    (first, second) => second.priority - first.priority || first.data.nodeId.localeCompare(second.data.nodeId),
  );

  const accepted: Array<{ height: number; width: number; x: number; y: number }> = [];
  const visibleIds = new Set<string>();
  const labelBoxes: GraphLabelBox[] = [];
  const invScale = camera instanceof THREE.OrthographicCamera ? 1 / Math.max(pxPerUnit, 0.12) : 1;

  for (const candidate of sortedCandidates) {
    const forceShow = candidate.selected || candidate.hovered;
    if (visibleIds.size >= maxVisibleLabels && !forceShow) {
      continue;
    }

    const textLength = candidate.data.labelText?.length ?? 18;
    const pxWidth = Math.max(
      84,
      Math.min(candidate.selected ? 164 : 138, Math.round(textLength * (candidate.selected ? 6.8 : 6.1) + 28)),
    );
    const pxHeight = candidate.selected ? 28 : 22;
    const iconHalfPx = Math.max(11, Math.min(22, (candidate.selected ? 17 : 12) * pxPerUnit));
    const verticalOffsetPx = iconHalfPx + pxHeight * 0.65;

    const slots = [
      { dyPx: -verticalOffsetPx, worldSign: 1 },
      { dyPx: verticalOffsetPx, worldSign: -1 },
    ];

    let chosenBox: { height: number; width: number; x: number; y: number } | undefined;
    let chosenWorldSign = 1;

    for (const slot of slots) {
      const box = {
        height: pxHeight,
        width: pxWidth,
        x: candidate.screenX - pxWidth / 2,
        y: candidate.screenY + slot.dyPx - pxHeight / 2,
      };
      if (!accepted.some((existing) => boxesOverlap(existing, box))) {
        chosenBox = box;
        chosenWorldSign = slot.worldSign;
        break;
      }
    }

    if (!chosenBox && forceShow) {
      // Selected or hovered always gets placed if no non-overlapping slot is available,
      // unless it collides with the other forced label.
      const fallbackBox = {
        height: pxHeight,
        width: pxWidth,
        x: candidate.screenX - pxWidth / 2,
        y: candidate.screenY - verticalOffsetPx - pxHeight / 2,
      };
      if (!accepted.some((existing) => boxesOverlap(existing, fallbackBox))) {
        chosenBox = fallbackBox;
        chosenWorldSign = 1;
      }
    }

    if (!chosenBox) {
      continue;
    }

    accepted.push(chosenBox);
    visibleIds.add(candidate.data.nodeId);

    if (camera instanceof THREE.OrthographicCamera) {
      const spriteWorldWidth = Math.max(46, Math.min(210, pxWidth * invScale * 1.18));
      const spriteWorldHeight = spriteWorldWidth * (candidate.data.prominent ? 25 / 88 : 15 / 58);
      const worldOffsetY = verticalOffsetPx * invScale * chosenWorldSign;
      candidate.label.position.set(
        candidate.basePosition.x,
        candidate.basePosition.y + worldOffsetY,
        candidate.basePosition.z + 4,
      );
      candidate.label.scale.set(spriteWorldWidth, spriteWorldHeight, 1);
    }

    labelBoxes.push({
      ...chosenBox,
      faded: false,
      nodeId: candidate.data.nodeId,
      opacity: candidate.selected ? 1 : 0.92,
    });
  }

  for (const label of labels) {
    const data = label.userData.graphLabel as GraphLabelData;
    const material = label.material as THREE.SpriteMaterial;
    if (visibleIds.has(data.nodeId)) {
      label.visible = true;
      material.opacity = data.selected ? 1 : 0.92;
    } else {
      material.opacity = 0;
      label.visible = false;
    }
  }

  return {
    fadedLabelCount: 0,
    labelBoxes,
    totalLabelCount: labels.length,
    visibleLabelCount: visibleIds.size,
  };
}

export function boxesOverlap(
  first: { height: number; width: number; x: number; y: number },
  second: { height: number; width: number; x: number; y: number },
): boolean {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  );
}
