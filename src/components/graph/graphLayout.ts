import * as THREE from 'three';
import type { TenantGraph } from '../../models/tenantGraph';
import { stableHash } from '../../utils/graphUtils';
import {
  computeGraphLayout,
  type CausalLaneGuide,
  type GraphLayout,
  type GraphLayoutMode,
  type GraphLayoutOptions,
  type GraphZone,
  type HopRingGuide,
  type LayoutStabilityMetrics,
  MAX_INCREMENTAL_EXISTING_DISPLACEMENT,
  MIN_NODE_SPACING,
  resolveLayoutMode,
  type ResolvedGraphLayoutMode,
} from './layoutModes';

export {
  MAX_INCREMENTAL_EXISTING_DISPLACEMENT,
  MIN_NODE_SPACING,
  resolveLayoutMode,
  type CausalLaneGuide,
  type GraphLayout,
  type GraphLayoutMode,
  type GraphLayoutOptions,
  type GraphZone,
  type HopRingGuide,
  type LayoutStabilityMetrics,
  type ResolvedGraphLayoutMode,
};

export function layoutGraph(
  graph: TenantGraph,
  centralNodeIdOrOptions?: string | GraphLayoutOptions,
): GraphLayout {
  const options: GraphLayoutOptions =
    typeof centralNodeIdOrOptions === 'string'
      ? { centralNodeId: centralNodeIdOrOptions }
      : (centralNodeIdOrOptions ?? {});

  return computeGraphLayout(graph, options);
}

export function makeEdgeGeometry(
  source: THREE.Vector3,
  target: THREE.Vector3,
  id: string,
  mode: ResolvedGraphLayoutMode = 'hopRing',
): THREE.BufferGeometry {
  if (mode === 'causalFlow') {
    return makeCausalEdgeGeometry(source, target);
  }

  const distance = Math.hypot(target.x - source.x, target.y - source.y);
  const midpoint = new THREE.Vector3().addVectors(source, target).multiplyScalar(0.5);
  const perp = new THREE.Vector3(-(target.y - source.y), target.x - source.x, 0);
  if (perp.lengthSq() > 0.0001) {
    const hashSign = (((stableHash(id) % 200) - 100) / 100);
    const curveOffset = hashSign * Math.min(24, Math.max(4, distance * 0.07));
    perp.normalize().multiplyScalar(curveOffset);
    midpoint.add(perp);
  }
  midpoint.z = Math.max(source.z, target.z);

  return new THREE.BufferGeometry().setFromPoints(
    new THREE.QuadraticBezierCurve3(source.clone(), midpoint, target.clone()).getPoints(18),
  );
}

function makeCausalEdgeGeometry(source: THREE.Vector3, target: THREE.Vector3): THREE.BufferGeometry {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const absDx = Math.abs(dx);

  if (absDx < 20) {
    // Vertical edge within same lane: slight horizontal bow so it stays readable
    const bow = Math.min(36, Math.max(16, Math.abs(dy) * 0.22));
    const mid = new THREE.Vector3((source.x + target.x) / 2 + bow, (source.y + target.y) / 2, source.z);
    return new THREE.BufferGeometry().setFromPoints(
      new THREE.QuadraticBezierCurve3(source.clone(), mid, target.clone()).getPoints(18),
    );
  }

  const handle = Math.max(36, absDx * 0.45);
  const dir = dx >= 0 ? 1 : -1;
  const control1 = new THREE.Vector3(source.x + dir * handle, source.y, source.z);
  const control2 = new THREE.Vector3(target.x - dir * handle, target.y, target.z);

  return new THREE.BufferGeometry().setFromPoints(
    new THREE.CubicBezierCurve3(source.clone(), control1, control2, target.clone()).getPoints(22),
  );
}
