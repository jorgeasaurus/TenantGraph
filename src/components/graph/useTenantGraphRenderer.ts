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
  cameraPoseForZone,
  fitCameraToGraph,
  type CameraPose,
} from './graphCamera';
import type { GraphHoverTarget } from './graphHoverCopy';
import {
  computeVisibleLabels,
  type GraphLabelTelemetry,
} from './graphLabelVisibility';
import type { GraphLabelLayerHandle, PositionedZoneHeader } from './GraphLabelLayer';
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
  centralNodeId?: string;
  focusedZoneId?: string;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
  labelLayerRef: RefObject<GraphLabelLayerHandle | null>;
  nodeImageVersion: number;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  tooltipRef: RefObject<HTMLDivElement | null>;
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
  totalLabelCount: 0,
  visibleLabelCount: 0,
};

export function useTenantGraphRenderer({
  centralNodeId,
  focusedZoneId,
  getImage,
  graph,
  labelLayerRef,
  nodeImageVersion,
  selectedEdgeId,
  selectedNodeId,
  tooltipRef,
  onSelectCluster,
  onSelectEdge,
  onSelectNode,
  setHover,
}: UseTenantGraphRendererOptions): TenantGraphRenderer {
  const containerRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraFlightRef = useRef<ReturnType<typeof createTimeline> | undefined>(undefined);
  const cameraFocusKeyRef = useRef<string | undefined>(undefined);
  const sceneBuildRef = useRef<TenantGraphSceneBuild | null>(null);
  const layoutAnchorIdRef = useRef<string | undefined>(undefined);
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

  const topologyKey = useMemo(() => graphTopologyKey(graph), [graph]);

  // Keep latest refs synchronized without triggering topology rebuilds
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

    const flight = createTimeline({
      defaults: {
        duration: 540,
        ease: 'inOut(3)',
      },
      onComplete: () => {
        camera.position.copy(pose.position);
        controls.target.copy(pose.target);
        controls.update();
        if (cameraFlightRef.current === flight) {
          cameraFlightRef.current = undefined;
        }
        requestRenderRef.current(3);
      },
      onUpdate: () => {
        controls.update();
        requestRenderRef.current(2);
      },
    });
    flight
      .add(
        camera,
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
      );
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
      applyCameraPose(camera, controls, cameraPoseForGraph(camera, controls, positionsRef.current));
    } else {
      camera.position.set(98, 90, 148);
      controls.target.set(0, 0, 0);
      controls.update();
    }
    requestRenderRef.current(4);
  }, [positionsRef]);

  const fitView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    moveCameraToPose(cameraPoseForGraph(camera, controls, positionsRef.current));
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

  const getImageEvent = useEffectEvent((nodeId: string) => getImage(nodeId));

  // Core Three.js renderer + demand-driven rAF + fast hit-testing lifecycle
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }

    const scene = makeScene();
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 2200);
    const renderer = makeRenderer();
    container.appendChild(renderer.domElement);
    const postProcessing = makeGraphPostProcessing(renderer, scene, camera);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.1;
    controls.maxDistance = 900;
    controls.minDistance = 28;
    controls.screenSpacePanning = true;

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
    const hitScratch = new THREE.Vector3();
    const hitScratchB = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const zonePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 14);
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
      const cameraDistance = camera.position.distanceTo(controls.target);

      const computed = computeVisibleLabels(
        {
          camera,
          cameraDistance,
          centralNodeId: layoutAnchorIdRef.current ?? focus.centralNodeId,
          degrees: built.degrees,
          focusedZoneNodeIds,
          graph: graphRef.current,
          hoverNodeId: hoverNodeIdRef.current,
          positions: built.positions,
          relationshipDistances: distances,
          selectedNodeId: focus.selectedNodeId,
          viewportHeight: height,
          viewportWidth: width,
        },
        labelProjectionRef.current,
      );

      labelTelemetryRef.current = computed.telemetry;

      const zoneHeaders: PositionedZoneHeader[] = [];
      for (const zone of built.zones) {
        if (focusedZone && zone.id !== focusedZone.id) {
          continue;
        }
        const projected = labelProjectionRef.current
          .set(zone.center.x, -12, zone.center.z - zone.radius * 0.72)
          .project(camera);
        if (projected.z < -1 || projected.z > 1) {
          continue;
        }
        const x = ((projected.x + 1) / 2) * width;
        const y = ((-projected.y + 1) / 2) * height;
        if (x < 24 || x > width - 24 || y < 14 || y > height - 14) {
          continue;
        }
        zoneHeaders.push({
          color: zone.color,
          count: zone.nodeCount,
          id: zone.id,
          label: zone.label,
          x,
          y,
        });
      }

      labelLayerRef.current?.update(computed.labels, zoneHeaders);
    };

    const renderFrame = () => {
      frame = 0;
      lastCameraPos.copy(camera.position);
      lastTargetPos.copy(controls.target);
      controls.update();

      const cameraMoved =
        camera.position.distanceToSquared(lastCameraPos) > 1e-6 ||
        controls.target.distanceToSquared(lastTargetPos) > 1e-6;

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

    const resize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      postProcessing.resize(width, height, renderer.getPixelRatio());
      sceneBuildRef.current?.setViewportSize(width, height);
      if (positionsRef.current.size > 0) {
        fitCameraToGraph(camera, controls, positionsRef.current);
      }
      labelVisibilityKeyRef.current = '';
      requestRender(3);
    };

    // Ultra-fast screen-space hit-testing (zero Three.js mesh raycasting)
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
      const halfH = rect.height / 2;
      const fovRad = THREE.MathUtils.degToRad(camera.fov || 48);
      const focalPx = halfH / Math.tan(fovRad / 2);
      const focus = focusStateRef.current;

      // 1. Node hit test (pixel distance to projected node center, closest Z wins)
      let bestNode: TenantNode | undefined;
      let bestDepth = Number.POSITIVE_INFINITY;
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
        const worldSize = node.id === focus.selectedNodeId ? 33 : node.id === layoutAnchorIdRef.current ? 27 : 22;
        const camDist = Math.max(12, camera.position.distanceTo(pos));
        const radiusPx = Math.max(10, Math.min(28, ((worldSize * 0.52) * focalPx) / camDist));
        const dx = px - sx;
        const dy = py - sy;
        if (dx * dx + dy * dy <= radiusPx * radiusPx && hitScratch.z < bestDepth) {
          bestDepth = hitScratch.z;
          bestNode = node;
        }
      }
      if (bestNode) {
        return { node: bestNode };
      }

      // 2. Edge hit test (AABB reject + 6-segment 2D polyline distance <= 7px)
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

      // 3. Analytic zone floor ray-plane hit test (y = -14)
      pointerNdc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointerNdc, camera);
      if (raycaster.ray.intersectPlane(zonePlane, planeHit)) {
        for (const zone of built.zones) {
          if (pointInZonePolygon(planeHit.x, planeHit.z, zone.boundary)) {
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
          const focus = focusStateRef.current;
          sceneBuildRef.current.updateFocus({
            centralNodeId: layoutAnchorIdRef.current ?? focus.centralNodeId,
            focusedZoneId: focus.focusedZoneId,
            hoveredEdgeId: nextEdgeId,
            hoveredNodeId: nextNodeId,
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
          const focus = focusStateRef.current;
          sceneBuildRef.current.updateFocus({
            centralNodeId: layoutAnchorIdRef.current ?? focus.centralNodeId,
            focusedZoneId: focus.focusedZoneId,
            selectedEdgeId: focus.selectedEdgeId,
            selectedNodeId: focus.selectedNodeId,
          });
          labelVisibilityKeyRef.current = '';
          requestRender(2);
        }
      }
    };

    const onClick = (event: MouseEvent) => {
      const target = pickTarget(event);
      if (target.node) {
        selectNode(target.node.id);
      } else if (target.edge) {
        selectEdge(target.edge.id);
      } else if (target.zone) {
        moveCameraToPoseEvent(
          cameraPoseForZone(camera, controls, target.zone, pointsForZone(target.zone, positionsRef.current)),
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

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('click', onClick);
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const debugTelemetry = Object.freeze({
      get cameraDistance() {
        return Math.round(camera.position.distanceTo(controls.target) * 100) / 100;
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
      get lines() {
        return renderer.info.render.lines;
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

  // 1. Topology rebuild effect: ONLY rebuilds when actual graph topology changes (zero rebuild on selection/hover/image load!)
  useEffect(() => {
    const scene = sceneRef.current;
    const container = containerRef.current;
    if (!scene) {
      return undefined;
    }

    const currentGraph = graphRef.current;
    const focus = focusStateRef.current;
    const anchorId =
      layoutAnchorIdRef.current && currentGraph.nodes.some((node) => node.id === layoutAnchorIdRef.current)
        ? layoutAnchorIdRef.current
        : focus.centralNodeId ?? currentGraph.nodes[0]?.id;
    layoutAnchorIdRef.current = anchorId;

    const renderedGraph = buildTenantGraphScene({
      centralNodeId: anchorId,
      focusedZoneId: focus.focusedZoneId,
      getImage: getImageEvent,
      graph: currentGraph,
      hoveredEdgeId: hoverEdgeIdRef.current,
      hoveredNodeId: hoverNodeIdRef.current,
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
    labelVisibilityKeyRef.current = '';

    if (renderedGraph.focusKey !== cameraFocusKeyRef.current) {
      cameraFocusKeyRef.current = renderedGraph.focusKey;
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (camera && controls && renderedGraph.focusedZone) {
        moveCameraToPose(
          cameraPoseForZone(
            camera,
            controls,
            renderedGraph.focusedZone,
            pointsForZone(renderedGraph.focusedZone, renderedGraph.positions),
          ),
        );
      } else {
        fitView();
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
  }, [fitView, moveCameraToPose, positionsRef, topologyKey]);

  // 2. Zero-rebuild focus/selection effect: updates instanced GPU attributes in-place (0 disposals, 0 scene rebuilds)
  useEffect(() => {
    const built = sceneBuildRef.current;
    if (!built) {
      return;
    }

    built.updateFocus({
      centralNodeId: layoutAnchorIdRef.current ?? centralNodeId,
      focusedZoneId,
      hoveredEdgeId: hoverEdgeIdRef.current,
      hoveredNodeId: hoverNodeIdRef.current,
      selectedEdgeId,
      selectedNodeId,
    });

    if (focusedZoneId) {
      const zone = built.zones.find((candidate) => candidate.id === focusedZoneId);
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (zone && camera && controls) {
        moveCameraToPose(cameraPoseForZone(camera, controls, zone, pointsForZone(zone, built.positions)));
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
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

function graphLabelVisibilityKey(
  container: HTMLElement,
  camera: THREE.PerspectiveCamera,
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
    roundedCameraValue(controls.target.z),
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

function pointInZonePolygon(x: number, z: number, boundary: readonly THREE.Vector3[]): boolean {
  let inside = false;
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i, i += 1) {
    const xi = boundary[i].x;
    const zi = boundary[i].z;
    const xj = boundary[j].x;
    const zj = boundary[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-6) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}
