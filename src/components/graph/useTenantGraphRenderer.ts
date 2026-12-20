import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { createTimeline } from 'animejs';
import 'animejs/adapters/three';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import { useLazyRef } from '../../utils/useLazyRef';
import {
  applyCameraPose,
  cameraPoseForGraph,
  cameraPoseForTilt,
  cameraPoseForZone,
  createOrthographicCamera,
  MAX_CAMERA_ZOOM,
  MIN_CAMERA_ZOOM,
  ORTHO_CAMERA_Z,
  ORTHO_TILT_25D_Y,
  panPoseIfPointsOffscreen,
  pixelsPerWorldUnit,
  resizeOrthographicCamera,
  type CameraPose,
} from './graphCamera';
import type { GraphHoverTarget } from './graphHoverCopy';
import {
  boxesOverlap,
  computeVisibleLabels,
  type GraphLabelTelemetry,
} from './graphLabelVisibility';
import type { GraphLabelLayerHandle, PositionedZoneHeader } from './GraphLabelLayer';
import {
  resolveLayoutMode,
  type GraphLayoutMode,
  type LayoutStabilityMetrics,
  type ResolvedGraphLayoutMode,
} from './graphLayout';
import { makeGraphPostProcessing } from './graphPostProcessing';
import { buildRelationshipDistances } from './graphVisualPolicy';
import {
  buildTenantGraphScene,
  graphTopologyKey,
  pointsForZone,
  type TenantGraphSceneBuild,
} from './tenantGraphSceneBuilder';

export type TenantGraphHoverState = GraphHoverTarget & {
  initialX: number;
  initialY: number;
};

type UseTenantGraphRendererOptions = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  expandedFromNodeId?: string;
  focusedZoneId?: string;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
  labelLayerRef: RefObject<GraphLabelLayerHandle | null>;
  layoutMode?: GraphLayoutMode;
  nodeImageVersion: number;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  tilt25D?: boolean;
  tooltipRef: RefObject<HTMLDivElement | null>;
  onResolvedLayoutModeChange?: (mode: ResolvedGraphLayoutMode) => void;
  onSelectCluster?: (zoneId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  setHover: Dispatch<SetStateAction<TenantGraphHoverState | undefined>>;
};

type TenantGraphRenderer = {
  containerRef: RefObject<HTMLElement | null>;
  fitView: () => void;
  resetView: () => void;
};

const emptyLabelTelemetry: GraphLabelTelemetry = {
  fadedLabelCount: 0,
  labelBoxes: [],
  labelOverlapCount: 0,
  totalLabelCount: 0,
  visibleLabelCount: 0,
};

const emptyStabilityMetrics: LayoutStabilityMetrics = {
  existingCount: 0,
  maxExistingDisplacement: 0,
  medianExistingDisplacement: 0,
  movedExistingCount: 0,
  preservedFromPrevious: false,
};

export function useTenantGraphRenderer({
  activePathNodeIds,
  centralNodeId,
  expandedFromNodeId,
  focusedZoneId,
  getImage,
  graph,
  labelLayerRef,
  layoutMode = 'auto',
  nodeImageVersion,
  selectedEdgeId,
  selectedNodeId,
  tilt25D = false,
  tooltipRef,
  onResolvedLayoutModeChange,
  onSelectCluster,
  onSelectEdge,
  onSelectNode,
  setHover,
}: UseTenantGraphRendererOptions): TenantGraphRenderer {
  const containerRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraFlightRef = useRef<ReturnType<typeof createTimeline> | undefined>(undefined);
  const cameraInitializedRef = useRef(false);
  const sceneBuildRef = useRef<TenantGraphSceneBuild | null>(null);
  const previousAnchorNodeIdRef = useRef<string | undefined>(undefined);
  const previousLayoutModeRef = useRef<ResolvedGraphLayoutMode | undefined>(undefined);
  const previousPositionsRef = useLazyRef(() => new Map<string, THREE.Vector3>());
  const layoutStabilityRef = useRef<LayoutStabilityMetrics>(emptyStabilityMetrics);
  const resolvedLayoutModeRef = useRef<ResolvedGraphLayoutMode>('hopRing');
  const tilt25DRef = useRef(tilt25D);
  const graphRef = useRef<TenantGraph>(graph);
  const graphCountsRef = useRef({ edgeCount: 0, nodeCount: 0 });
  const focusStateRef = useRef({
    centralNodeId,
    focusedZoneId,
    selectedEdgeId,
    selectedNodeId,
  });
  const hoverTargetKeyRef = useRef<string | undefined>(undefined);
  const hoverNodeIdRef = useRef<string | undefined>(undefined);
  const hoverEdgeIdRef = useRef<string | undefined>(undefined);
  const labelProjectionRef = useLazyRef(() => new THREE.Vector3());
  const labelTelemetryRef = useRef<GraphLabelTelemetry>(emptyLabelTelemetry);
  const labelVisibilityKeyRef = useRef('');
  const positionsRef = useLazyRef(() => new Map<string, THREE.Vector3>());
  const reducedMotionRef = useRef(false);
  const requestRenderRef = useRef<(frames?: number) => void>(() => undefined);
  const rebuildCountRef = useRef(0);

  const resolvedMode = useMemo(
    () => resolveLayoutMode(graph, { activePathNodeIds, centralNodeId, layoutMode, selectedNodeId }),
    [activePathNodeIds, centralNodeId, graph, layoutMode, selectedNodeId],
  );

  // Topology key includes resolved layout mode, explicit anchor, and active path,
  // but NOT plain selectedNodeId / selectedEdgeId changes when mode & anchor are unchanged!
  const topologyKey = useMemo(
    () => graphTopologyKey(graph, resolvedMode, centralNodeId, activePathNodeIds),
    [activePathNodeIds, centralNodeId, graph, resolvedMode],
  );

  useEffect(() => {
    graphRef.current = graph;
    focusStateRef.current = {
      centralNodeId,
      focusedZoneId,
      selectedEdgeId,
      selectedNodeId,
    };
  }, [centralNodeId, focusedZoneId, graph, selectedEdgeId, selectedNodeId]);

  const moveCameraToPose = useCallback((pose: CameraPose, animated = true) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    cameraFlightRef.current?.cancel();
    cameraFlightRef.current = undefined;

    if (!animated || reducedMotionRef.current) {
      applyCameraPose(camera, controls, pose);
      requestRenderRef.current(3);
      return;
    }

    const zoomState = { zoom: camera.zoom };
    const flight = createTimeline({
      defaults: {
        duration: 480,
        ease: 'inOut(3)',
      },
      onComplete: () => {
        applyCameraPose(camera, controls, pose);
        if (cameraFlightRef.current === flight) {
          cameraFlightRef.current = undefined;
        }
        requestRenderRef.current(3);
      },
      onUpdate: () => {
        camera.zoom = zoomState.zoom;
        camera.updateProjectionMatrix();
        controls.update();
        requestRenderRef.current(2);
      },
    });
    flight
      .add(
        camera.position,
        {
          x: pose.position.x,
          y: pose.position.y,
          z: pose.position.z,
        },
        0,
      )
      .add(
        controls.target,
        {
          x: pose.target.x,
          y: pose.target.y,
          z: pose.target.z,
        },
        0,
      )
      .add(zoomState, { zoom: pose.zoom }, 0);
    cameraFlightRef.current = flight;
    requestRenderRef.current(4);
  }, []);

  const resetView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    cameraFlightRef.current?.cancel();
    cameraFlightRef.current = undefined;
    if (positionsRef.current.size > 0) {
      applyCameraPose(
        camera,
        controls,
        cameraPoseForGraph(camera, controls, positionsRef.current, { tilt25D: tilt25DRef.current }),
      );
    } else {
      applyCameraPose(camera, controls, {
        position: new THREE.Vector3(0, tilt25DRef.current ? ORTHO_TILT_25D_Y : 0, ORTHO_CAMERA_Z),
        target: new THREE.Vector3(0, 0, 0),
        zoom: 1,
      });
    }
    requestRenderRef.current(4);
  }, [positionsRef]);

  const fitView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    moveCameraToPose(
      cameraPoseForGraph(camera, controls, positionsRef.current, { tilt25D: tilt25DRef.current }),
    );
  }, [moveCameraToPose, positionsRef]);

  const moveCameraToPoseEvent = useEffectEvent((pose: CameraPose) => {
    moveCameraToPose(pose);
  });

  const selectNode = useEffectEvent((nodeId: string) => {
    onSelectNode(nodeId);
  });

  const selectEdge = useEffectEvent((edgeId: string) => {
    onSelectEdge(edgeId);
  });

  const selectCluster = useEffectEvent((zoneId: string) => {
    onSelectCluster?.(zoneId);
  });

  const notifyResolvedLayoutMode = useEffectEvent((mode: ResolvedGraphLayoutMode) => {
    onResolvedLayoutModeChange?.(mode);
  });

  const getImageEvent = useEffectEvent((nodeId: string) => getImage(nodeId));

  // Core Three.js orthographic renderer + demand-driven rAF + fast XY hit-testing
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }

    const scene = makeScene();
    const initialW = container.clientWidth || 1280;
    const initialH = container.clientHeight || 720;
    const camera = createOrthographicCamera(initialW, initialH);
    const renderer = makeRenderer();
    container.appendChild(renderer.domElement);
    const postProcessing = makeGraphPostProcessing(renderer, scene, camera);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.enableRotate = false;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    controls.minZoom = MIN_CAMERA_ZOOM;
    controls.maxZoom = MAX_CAMERA_ZOOM;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : undefined;
    const syncReducedMotion = () => {
      const reduceMotion = motionQuery?.matches ?? false;
      reducedMotionRef.current = reduceMotion;
      controls.enableDamping = !reduceMotion;
      if (!reduceMotion) {
        return;
      }

      cameraFlightRef.current?.complete();
      cameraFlightRef.current = undefined;
      requestRender(2);
    };

    let frame = 0;
    let frameCount = 0;
    let dirtyFrames = 4;
    const lastCameraPos = new THREE.Vector3();
    const lastTargetPos = new THREE.Vector3();
    let lastZoom = camera.zoom;
    const hitScratch = new THREE.Vector3();
    const hitScratchB = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const zonePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 12);
    const planeHit = new THREE.Vector3();

    const syncHtmlLabels = () => {
      const built = sceneBuildRef.current;
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      if (!built) {
        labelTelemetryRef.current = emptyLabelTelemetry;
        labelLayerRef.current?.update([], []);
        return;
      }

      const focus = focusStateRef.current;
      const distances = buildRelationshipDistances(graphRef.current, focus.selectedNodeId);
      const focusedZone = focus.focusedZoneId
        ? built.zones.find((zone) => zone.id === focus.focusedZoneId)
        : undefined;
      const focusedZoneNodeIds = focusedZone ? new Set(focusedZone.nodeIds) : undefined;
      const primaryFocusSet =
        built.primaryFocusNodeIds.length > 0 ? new Set(built.primaryFocusNodeIds) : undefined;

      // Compute non-overlapping zone/lane header pills FIRST, then pass their boxes
      // as pre-occupied regions to computeVisibleLabels so node labels NEVER collide with headers!
      const zoneHeaders: PositionedZoneHeader[] = [];
      const headerOccupiedBoxes: Array<{ height: number; width: number; x: number; y: number }> = [];

      const tryAddHeader = (header: PositionedZoneHeader) => {
        const text = header.count !== undefined ? `${header.label} (${header.count})` : header.label;
        const estW = Math.min(180, Math.max(64, Math.ceil(text.length * 6.4) + 22));
        const estH = 22;
        const box = { height: estH, width: estW, x: header.x - estW / 2, y: header.y - estH / 2 };
        if (box.x < 6 || box.x + box.width > width - 6 || box.y < 6 || box.y + box.height > height - 6) {
          return;
        }
        if (headerOccupiedBoxes.some((existing) => boxesOverlap(existing, box))) {
          return;
        }
        headerOccupiedBoxes.push(box);
        zoneHeaders.push(header);
      };

      if (built.layoutMode === 'causalFlow' && built.laneGuides.length > 0) {
        for (const lane of built.laneGuides) {
          const projected = labelProjectionRef.current.set(lane.x, lane.maxY + 46, 0).project(camera);
          if (projected.z < -1 || projected.z > 1) {
            continue;
          }
          tryAddHeader({
            color: '#60a5fa',
            id: `lane:${lane.id}`,
            label: lane.label,
            x: ((projected.x + 1) / 2) * width,
            y: ((-projected.y + 1) / 2) * height,
          });
        }
      } else {
        for (const zone of built.zones) {
          if (focusedZone && zone.id !== focusedZone.id) {
            continue;
          }
          const projected = labelProjectionRef.current.copy(zone.labelPosition).project(camera);
          if (projected.z < -1 || projected.z > 1) {
            continue;
          }
          tryAddHeader({
            color: zone.color,
            count: zone.nodeCount,
            id: zone.id,
            label: zone.label,
            x: ((projected.x + 1) / 2) * width,
            y: ((-projected.y + 1) / 2) * height,
          });
        }
      }

      const computed = computeVisibleLabels(
        {
          camera,
          cameraDistance: camera.position.distanceTo(controls.target),
          centralNodeId: built.anchorNodeId ?? focus.centralNodeId,
          degrees: built.degrees,
          focusedZoneNodeIds,
          graph: graphRef.current,
          hoverNodeId: hoverNodeIdRef.current,
          occupiedBoxes: headerOccupiedBoxes,
          positions: built.positions,
          primaryFocusNodeIds: primaryFocusSet,
          relationshipDistances: distances,
          selectedNodeId: focus.selectedNodeId,
          viewportHeight: height,
          viewportWidth: width,
        },
        labelProjectionRef.current,
      );

      labelTelemetryRef.current = computed.telemetry;
      labelLayerRef.current?.update(computed.labels, zoneHeaders);
    };

    const renderFrame = () => {
      frame = 0;
      lastCameraPos.copy(camera.position);
      lastTargetPos.copy(controls.target);
      lastZoom = camera.zoom;
      controls.update();

      const cameraMoved =
        camera.position.distanceToSquared(lastCameraPos) > 1e-6 ||
        controls.target.distanceToSquared(lastTargetPos) > 1e-6 ||
        Math.abs(camera.zoom - lastZoom) > 1e-5;

      const focus = focusStateRef.current;
      const labelVisibilityKey = graphLabelVisibilityKey(
        container,
        camera,
        controls,
        hoverNodeIdRef.current,
        focus.selectedNodeId,
        focus.focusedZoneId,
      );
      if (labelVisibilityKey !== labelVisibilityKeyRef.current) {
        labelVisibilityKeyRef.current = labelVisibilityKey;
        syncHtmlLabels();
      }

      renderer.info.reset();
      postProcessing.render();
      frameCount += 1;

      if (dirtyFrames > 0) {
        dirtyFrames -= 1;
      }

      if (dirtyFrames > 0 || cameraMoved || Boolean(cameraFlightRef.current)) {
        frame = window.requestAnimationFrame(renderFrame);
      }
    };

    const requestRender = (frames = 2) => {
      dirtyFrames = Math.max(dirtyFrames, frames);
      if (!frame) {
        frame = window.requestAnimationFrame(renderFrame);
      }
    };
    requestRenderRef.current = requestRender;

    syncReducedMotion();
    const removeMotionPreferenceListener = subscribeToMotionPreference(motionQuery, syncReducedMotion);

    sceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;
    resetView();

    // Zero-snap ResizeObserver: updates frustum bounds while preserving user's zoom & target!
    const resize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      resizeOrthographicCamera(camera, width, height);
      renderer.setSize(width, height, false);
      postProcessing.resize(width, height, renderer.getPixelRatio());
      sceneBuildRef.current?.setViewportSize(width, height);
      labelVisibilityKeyRef.current = '';
      requestRender(3);
    };

    // Fast 2D screen-space hit-testing (zero Three.js mesh raycasting)
    const pickTarget = (event: PointerEvent | MouseEvent): GraphHoverTarget => {
      const built = sceneBuildRef.current;
      if (!built) {
        return {};
      }

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return {};
      }

      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const pxPerUnit = pixelsPerWorldUnit(camera, rect.height);
      const focus = focusStateRef.current;

      // 1. Node hit test (pixel distance to projected node center)
      let bestNode: TenantNode | undefined;
      let bestDistSq = Number.POSITIVE_INFINITY;
      for (const node of built.instancedLayer.nodeOrder) {
        const pos = built.positions.get(node.id);
        if (!pos) {
          continue;
        }
        hitScratch.copy(pos).project(camera);
        if (hitScratch.z < -1 || hitScratch.z > 1) {
          continue;
        }
        const sx = ((hitScratch.x + 1) / 2) * rect.width;
        const sy = ((-hitScratch.y + 1) / 2) * rect.height;
        const worldSize = node.id === focus.selectedNodeId ? 33 : node.id === built.anchorNodeId ? 27 : 22;
        const radiusPx = Math.max(10, Math.min(30, worldSize * 0.54 * pxPerUnit));
        const dx = px - sx;
        const dy = py - sy;
        const distSq = dx * dx + dy * dy;
        if (distSq <= radiusPx * radiusPx && distSq < bestDistSq) {
          bestDistSq = distSq;
          bestNode = node;
        }
      }
      if (bestNode) {
        return { node: bestNode };
      }

      // 2. Edge hit test (AABB reject + 7-segment 2D polyline distance <= 7px)
      const edgeThresholdSq = 49;
      let bestEdge: TenantEdge | undefined;
      let bestEdgeDistSq = edgeThresholdSq;
      for (const curveData of built.edgeCurves.values()) {
        const pts = curveData.points;
        let prevX = 0;
        let prevY = 0;
        let prevValid = false;
        for (let i = 0; i < pts.length; i += 1) {
          hitScratchB.copy(pts[i]).project(camera);
          const valid = hitScratchB.z >= -1 && hitScratchB.z <= 1;
          const sx = ((hitScratchB.x + 1) / 2) * rect.width;
          const sy = ((-hitScratchB.y + 1) / 2) * rect.height;
          if (valid && prevValid) {
            const minX = Math.min(prevX, sx) - 8;
            const maxX = Math.max(prevX, sx) + 8;
            const minY = Math.min(prevY, sy) - 8;
            const maxY = Math.max(prevY, sy) + 8;
            if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
              const distSq = pointToSegmentDistSq(px, py, prevX, prevY, sx, sy);
              if (distSq < bestEdgeDistSq) {
                bestEdgeDistSq = distSq;
                bestEdge = curveData.edge;
              }
            }
          }
          prevX = sx;
          prevY = sy;
          prevValid = valid;
        }
      }
      if (bestEdge) {
        return { edge: bestEdge };
      }

      // 3. Analytic XY zone plane hit test (z = -12)
      pointerNdc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(zonePlane, planeHit)) {
        for (const zone of built.zones) {
          if (pointInZonePolygonXY(planeHit.x, planeHit.y, zone.boundary)) {
            return { zone };
          }
        }
      }

      return {};
    };

    const positionTooltip = (clientX: number, clientY: number) => {
      const el = tooltipRef.current;
      if (!el) {
        return;
      }
      el.style.transform = `translate3d(${Math.round(clientX + 14)}px, ${Math.round(clientY + 14)}px, 0)`;
    };

    let pendingHoverEvent: PointerEvent | undefined;
    let hoverFrame = 0;
    const updateHover = () => {
      hoverFrame = 0;
      const event = pendingHoverEvent;
      pendingHoverEvent = undefined;
      if (!event) {
        return;
      }

      const target = pickTarget(event);
      const nextNodeId = target.node?.id;
      const nextEdgeId = target.edge?.id;
      const nextKey = nextNodeId
        ? `node:${nextNodeId}`
        : nextEdgeId
          ? `edge:${nextEdgeId}`
          : target.zone
            ? `zone:${target.zone.id}`
            : undefined;

      if (nextKey) {
        positionTooltip(event.clientX, event.clientY);
      }

      if (nextKey !== hoverTargetKeyRef.current) {
        hoverTargetKeyRef.current = nextKey;
        const hoverVisualChanged =
          nextNodeId !== hoverNodeIdRef.current || nextEdgeId !== hoverEdgeIdRef.current;
        hoverNodeIdRef.current = nextNodeId;
        hoverEdgeIdRef.current = nextEdgeId;
        renderer.domElement.style.cursor = nextKey ? 'pointer' : 'grab';
        setHover(nextKey ? { ...target, initialX: event.clientX, initialY: event.clientY } : undefined);

        if (hoverVisualChanged && sceneBuildRef.current) {
          const built = sceneBuildRef.current;
          const focus = focusStateRef.current;
          built.updateFocus({
            centralNodeId: built.anchorNodeId ?? focus.centralNodeId,
            focusedZoneId: focus.focusedZoneId,
            hoveredEdgeId: nextEdgeId,
            hoveredNodeId: nextNodeId,
            primaryFocusNodeIds: built.primaryFocusNodeIds,
            selectedEdgeId: focus.selectedEdgeId,
            selectedNodeId: focus.selectedNodeId,
          });
          labelVisibilityKeyRef.current = '';
          requestRender(2);
        }
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (hoverTargetKeyRef.current) {
        positionTooltip(event.clientX, event.clientY);
      }
      pendingHoverEvent = event;
      if (!hoverFrame) {
        hoverFrame = window.requestAnimationFrame(updateHover);
      }
    };

    const onPointerLeave = () => {
      if (hoverFrame) {
        window.cancelAnimationFrame(hoverFrame);
        hoverFrame = 0;
      }
      pendingHoverEvent = undefined;
      if (hoverTargetKeyRef.current !== undefined) {
        hoverTargetKeyRef.current = undefined;
        hoverNodeIdRef.current = undefined;
        hoverEdgeIdRef.current = undefined;
        renderer.domElement.style.cursor = 'grab';
        setHover(undefined);
        if (sceneBuildRef.current) {
          const built = sceneBuildRef.current;
          const focus = focusStateRef.current;
          built.updateFocus({
            centralNodeId: built.anchorNodeId ?? focus.centralNodeId,
            focusedZoneId: focus.focusedZoneId,
            primaryFocusNodeIds: built.primaryFocusNodeIds,
            selectedEdgeId: focus.selectedEdgeId,
            selectedNodeId: focus.selectedNodeId,
          });
          labelVisibilityKeyRef.current = '';
          requestRender(2);
        }
      }
    };

    let pointerDownPos: { x: number; y: number } | undefined;
    const onPointerDown = (event: PointerEvent) => {
      pointerDownPos = { x: event.clientX, y: event.clientY };
    };

    const onClick = (event: MouseEvent) => {
      if (pointerDownPos) {
        const dragDist = Math.hypot(event.clientX - pointerDownPos.x, event.clientY - pointerDownPos.y);
        if (dragDist > 5) {
          return;
        }
      }
      const target = pickTarget(event);
      if (target.node) {
        selectNode(target.node.id);
      } else if (target.edge) {
        selectEdge(target.edge.id);
      } else if (target.zone) {
        moveCameraToPoseEvent(
          cameraPoseForZone(camera, controls, target.zone, pointsForZone(target.zone, positionsRef.current), {
            tilt25D: tilt25DRef.current,
          }),
        );
        selectCluster(target.zone.id);
      }
    };

    const onControlsStart = () => {
      cameraFlightRef.current?.cancel();
      cameraFlightRef.current = undefined;
      requestRender(3);
    };

    const onControlsChange = () => {
      requestRender(2);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('click', onClick);
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const debugTelemetry = Object.freeze({
      get cameraDistance() {
        return Math.round((camera.position.distanceTo(controls.target) / Math.max(camera.zoom, 0.05)) * 100) / 100;
      },
      get cameraZoom() {
        return Math.round(camera.zoom * 1000) / 1000;
      },
      get canvasHeight() {
        return container.clientHeight;
      },
      get canvasWidth() {
        return container.clientWidth;
      },
      get edgeCount() {
        return graphCountsRef.current.edgeCount;
      },
      get fadedLabelCount() {
        return labelTelemetryRef.current.fadedLabelCount;
      },
      get frameCount() {
        return frameCount;
      },
      get geometries() {
        return renderer.info.memory.geometries;
      },
      get labelBoxes() {
        return labelTelemetryRef.current.labelBoxes.map((box) => Object.freeze({ ...box }));
      },
      get labelOverlapCount() {
        return labelTelemetryRef.current.labelOverlapCount;
      },
      get layoutMode() {
        return resolvedLayoutModeRef.current;
      },
      get lines() {
        return renderer.info.render.lines;
      },
      get maxExistingDisplacement() {
        return Math.round(layoutStabilityRef.current.maxExistingDisplacement * 100) / 100;
      },
      get medianExistingDisplacement() {
        return Math.round(layoutStabilityRef.current.medianExistingDisplacement * 100) / 100;
      },
      get nodeCount() {
        return graphCountsRef.current.nodeCount;
      },
      get points() {
        return renderer.info.render.points;
      },
      get rebuildCount() {
        return rebuildCountRef.current;
      },
      get renderCalls() {
        return renderer.info.render.calls;
      },
      get renderer() {
        return Object.freeze({
          info: Object.freeze({
            memory: Object.freeze({
              geometries: renderer.info.memory.geometries,
              textures: renderer.info.memory.textures,
            }),
            render: Object.freeze({
              calls: renderer.info.render.calls,
              frame: renderer.info.render.frame,
              lines: renderer.info.render.lines,
              points: renderer.info.render.points,
              triangles: renderer.info.render.triangles,
            }),
          }),
        });
      },
      get textures() {
        return renderer.info.memory.textures;
      },
      get tilt25D() {
        return tilt25DRef.current;
      },
      get totalLabelCount() {
        return labelTelemetryRef.current.totalLabelCount;
      },
      get triangles() {
        return renderer.info.render.triangles;
      },
      get visibleLabelCount() {
        return labelTelemetryRef.current.visibleLabelCount;
      },
    });
    window.__TENANT_GRAPH_DEBUG__ = debugTelemetry;

    requestRender(4);

    return () => {
      if (window.__TENANT_GRAPH_DEBUG__ === debugTelemetry) {
        delete window.__TENANT_GRAPH_DEBUG__;
      }
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
      if (hoverFrame) {
        window.cancelAnimationFrame(hoverFrame);
      }
      observer.disconnect();
      removeMotionPreferenceListener();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('click', onClick);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      cameraFlightRef.current?.cancel();
      cameraFlightRef.current = undefined;
      controls.dispose();
      postProcessing.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [labelLayerRef, labelProjectionRef, positionsRef, resetView, setHover, tooltipRef]);

  // Smoothly toggle 2D / 2.5D tilt without resetting zoom or target
  useEffect(() => {
    tilt25DRef.current = tilt25D;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    moveCameraToPose(cameraPoseForTilt(camera, controls, tilt25D));
  }, [moveCameraToPose, tilt25D]);

  // 1. Topology rebuild effect: runs ONLY when graph topology, anchor, active path, or resolved layout mode changes
  useEffect(() => {
    const scene = sceneRef.current;
    const container = containerRef.current;
    if (!scene) {
      return undefined;
    }

    const currentGraph = graphRef.current;
    const focus = focusStateRef.current;
    const prevMode = previousLayoutModeRef.current;
    const prevAnchor = previousAnchorNodeIdRef.current;
    const prevPos = previousPositionsRef.current;

    const renderedGraph = buildTenantGraphScene({
      activePathNodeIds,
      centralNodeId: focus.centralNodeId,
      expandedFromNodeId,
      focusedZoneId: focus.focusedZoneId,
      getImage: getImageEvent,
      graph: currentGraph,
      hoveredEdgeId: hoverEdgeIdRef.current,
      hoveredNodeId: hoverNodeIdRef.current,
      layoutMode,
      previousAnchorNodeId: prevAnchor,
      previousMode: prevMode,
      previousPositions: prevPos.size > 0 ? prevPos : undefined,
      selectedEdgeId: focus.selectedEdgeId,
      selectedNodeId: focus.selectedNodeId,
    });

    if (container) {
      renderedGraph.setViewportSize(container.clientWidth || 1, container.clientHeight || 1);
    }

    scene.add(renderedGraph.group);
    sceneBuildRef.current = renderedGraph;
    rebuildCountRef.current += 1;
    graphCountsRef.current = { edgeCount: currentGraph.edges.length, nodeCount: currentGraph.nodes.length };
    positionsRef.current = renderedGraph.positions;
    layoutStabilityRef.current = renderedGraph.stability;
    resolvedLayoutModeRef.current = renderedGraph.layoutMode;
    notifyResolvedLayoutMode(renderedGraph.layoutMode);
    labelVisibilityKeyRef.current = '';

    // Snapshot positions for next incremental expansion stability pass
    previousPositionsRef.current = new Map(
      Array.from(renderedGraph.positions.entries(), ([id, pos]) => [id, pos.clone()]),
    );
    previousLayoutModeRef.current = renderedGraph.layoutMode;
    previousAnchorNodeIdRef.current = renderedGraph.anchorNodeId;

    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (camera && controls && renderedGraph.positions.size > 0) {
      const modeChanged = prevMode !== undefined && prevMode !== renderedGraph.layoutMode;
      const anchorChanged = prevAnchor !== undefined && prevAnchor !== renderedGraph.anchorNodeId;
      const shouldFullFit =
        !cameraInitializedRef.current ||
        modeChanged ||
        anchorChanged ||
        !renderedGraph.stability.preservedFromPrevious;

      if (renderedGraph.focusedZone) {
        cameraInitializedRef.current = true;
        moveCameraToPose(
          cameraPoseForZone(
            camera,
            controls,
            renderedGraph.focusedZone,
            pointsForZone(renderedGraph.focusedZone, renderedGraph.positions),
            { tilt25D: tilt25DRef.current },
          ),
        );
      } else if (shouldFullFit) {
        const animated = cameraInitializedRef.current;
        cameraInitializedRef.current = true;
        moveCameraToPose(
          cameraPoseForGraph(camera, controls, renderedGraph.positions, { tilt25D: tilt25DRef.current }),
          animated,
        );
      } else if (renderedGraph.newlyAddedNodeIds.length > 0) {
        const newPoints = renderedGraph.newlyAddedNodeIds
          .map((id) => renderedGraph.positions.get(id))
          .filter((pt): pt is THREE.Vector3 => Boolean(pt));
        const gentlePan = panPoseIfPointsOffscreen(camera, controls, newPoints, tilt25DRef.current);
        if (gentlePan) {
          moveCameraToPose(gentlePan);
        }
      }
    }

    requestRenderRef.current(4);

    return () => {
      renderedGraph.dispose();
      if (sceneBuildRef.current === renderedGraph) {
        sceneBuildRef.current = null;
      }
      positionsRef.current = new Map();
    };
  }, [
    activePathNodeIds,
    expandedFromNodeId,
    layoutMode,
    moveCameraToPose,
    positionsRef,
    previousPositionsRef,
    topologyKey,
  ]);

  // 2. Zero-rebuild focus/selection effect: updates instanced GPU attributes in-place (0 disposals, 0 scene rebuilds)
  useEffect(() => {
    const built = sceneBuildRef.current;
    if (!built) {
      return;
    }

    built.updateFocus({
      centralNodeId: built.anchorNodeId ?? centralNodeId,
      focusedZoneId,
      hoveredEdgeId: hoverEdgeIdRef.current,
      hoveredNodeId: hoverNodeIdRef.current,
      primaryFocusNodeIds: built.primaryFocusNodeIds,
      selectedEdgeId,
      selectedNodeId,
    });

    if (focusedZoneId) {
      const zone = built.zones.find((candidate) => candidate.id === focusedZoneId);
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (zone && camera && controls) {
        moveCameraToPose(
          cameraPoseForZone(camera, controls, zone, pointsForZone(zone, built.positions), {
            tilt25D: tilt25DRef.current,
          }),
        );
      }
    }

    labelVisibilityKeyRef.current = '';
    requestRenderRef.current(3);
  }, [centralNodeId, focusedZoneId, moveCameraToPose, selectedEdgeId, selectedNodeId]);

  // 3. Zero-rebuild media atlas sync effect: packs newly loaded user photos / app icons in-place
  useEffect(() => {
    const built = sceneBuildRef.current;
    if (!built) {
      return;
    }

    if (built.syncMedia(getImage)) {
      requestRenderRef.current(2);
    }
  }, [getImage, nodeImageVersion]);

  return { containerRef, fitView, resetView };
}

type MotionPreferenceListener = (event: MediaQueryListEvent) => void;
type LegacyMediaQueryList = MediaQueryList & {
  addListener?: (listener: MotionPreferenceListener) => void;
  removeListener?: (listener: MotionPreferenceListener) => void;
};

function subscribeToMotionPreference(
  motionQuery: MediaQueryList | undefined,
  listener: MotionPreferenceListener,
): () => void {
  if (!motionQuery) {
    return () => undefined;
  }

  if (typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', listener);
    return () => {
      motionQuery.removeEventListener('change', listener);
    };
  }

  const legacyMotionQuery = motionQuery as LegacyMediaQueryList;
  if (typeof legacyMotionQuery.addListener === 'function') {
    legacyMotionQuery.addListener(listener);
    return () => {
      legacyMotionQuery.removeListener?.(listener);
    };
  }

  return () => undefined;
}

function makeScene(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = null;
  return scene;
}

function makeRenderer(): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: import.meta.env.DEV,
  });
  renderer.info.autoReset = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

function graphLabelVisibilityKey(
  container: HTMLElement,
  camera: THREE.OrthographicCamera,
  controls: OrbitControls,
  hoverNodeId: string | undefined,
  selectedNodeId: string | undefined,
  focusedZoneId: string | undefined,
): string {
  return [
    roundedCameraValue(camera.position.x),
    roundedCameraValue(camera.position.y),
    roundedCameraValue(camera.position.z),
    roundedCameraValue(controls.target.x),
    roundedCameraValue(controls.target.y),
    Math.round(camera.zoom * 1000),
    container.clientWidth,
    container.clientHeight,
    hoverNodeId ?? '',
    selectedNodeId ?? '',
    focusedZoneId ?? '',
  ].join(':');
}

function roundedCameraValue(value: number): number {
  return Math.round(value * 10) / 10;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

function pointInZonePolygonXY(x: number, y: number, boundary: readonly THREE.Vector3[]): boolean {
  let inside = false;
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i, i += 1) {
    const xi = boundary[i].x;
    const yi = boundary[i].y;
    const xj = boundary[j].x;
    const yj = boundary[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-6) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}
