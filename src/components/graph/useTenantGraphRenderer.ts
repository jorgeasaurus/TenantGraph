import {
  useCallback,
  useEffect,
  useEffectEvent,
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
  resizeOrthographicCamera,
  type CameraPose,
} from './graphCamera';
import type { GraphHoverTarget } from './graphHoverCopy';
import { updateGraphLabels, type GraphLabelTelemetry } from './graphLabelVisibility';
import type {
  GraphLayoutMode,
  GraphZone,
  LayoutStabilityMetrics,
  ResolvedGraphLayoutMode,
} from './graphLayout';
import { makeGraphPostProcessing } from './graphPostProcessing';
import { buildTenantGraphScene, pointsForZone } from './tenantGraphSceneBuilder';
import {
  animateFlowObjects,
  animateIlluminationObjects,
  animateParticleFields,
  animatePulseObjects,
  disposeObject,
} from './threeGraphObjects';

type CurrentRef<T> = {
  current: T;
};

export type TenantGraphHoverState = GraphHoverTarget & {
  x: number;
  y: number;
};

type IlluminationFlight = {
  duration: number;
  startedAt: number;
};

type PreviousLayoutSnapshot = {
  anchorNodeId?: string;
  mode?: ResolvedGraphLayoutMode;
  positions: Map<string, THREE.Vector3>;
};

type UseTenantGraphRendererOptions = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  expandedFromNodeId?: string;
  focusedZoneId?: string;
  getImage: (nodeId: string) => HTMLImageElement | undefined;
  graph: TenantGraph;
  layoutMode?: GraphLayoutMode;
  nodeImageVersion: number;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  tilt25D?: boolean;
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

export function useTenantGraphRenderer({
  activePathNodeIds,
  centralNodeId,
  expandedFromNodeId,
  focusedZoneId,
  getImage,
  graph,
  layoutMode = 'auto',
  nodeImageVersion,
  selectedEdgeId,
  selectedNodeId,
  tilt25D = false,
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
  const cameraFocusKeyRef = useRef<string | undefined>(undefined);
  const edgePickablesRef = useRef<THREE.Object3D[]>([]);
  const flowObjectsRef = useRef<THREE.Object3D[]>([]);
  const focusPointRef = useRef<THREE.Vector3 | undefined>(undefined);
  const focusProjectionRef = useLazyRef(() => new THREE.Vector3());
  const hoverNodeIdRef = useRef<string | undefined>(undefined);
  const illuminationGraphKeyRef = useRef<string | undefined>(undefined);
  const illuminationObjectsRef = useRef<THREE.Object3D[]>([]);
  const illuminationRef = useRef<IlluminationFlight | undefined>(undefined);
  const labelProjectionRef = useLazyRef(() => new THREE.Vector3());
  const labelSpritesRef = useRef<THREE.Sprite[]>([]);
  const labelTelemetryRef = useRef<GraphLabelTelemetry>({
    fadedLabelCount: 0,
    labelBoxes: [],
    totalLabelCount: 0,
    visibleLabelCount: 0,
  });
  const labelVisibilityKeyRef = useRef('');
  const graphCountsRef = useRef({ edgeCount: 0, nodeCount: 0 });
  const resolvedLayoutModeRef = useRef<ResolvedGraphLayoutMode>('hopRing');
  const layoutStabilityRef = useRef<LayoutStabilityMetrics>({
    existingCount: 0,
    maxExistingDisplacement: 0,
    medianExistingDisplacement: 0,
    movedExistingCount: 0,
    preservedFromPrevious: false,
  });
  const previousLayoutRef = useRef<PreviousLayoutSnapshot>({ positions: new Map() });
  const primaryFocusPositionsRef = useRef<THREE.Vector3[]>([]);
  const nodePickablesRef = useRef<THREE.Object3D[]>([]);
  const particleObjectsRef = useRef<THREE.Object3D[]>([]);
  const positionsRef = useLazyRef(() => new Map<string, THREE.Vector3>());
  const pulseObjectsRef = useRef<THREE.Object3D[]>([]);
  const reducedMotionRef = useRef(false);
  const tilt25DRef = useRef(tilt25D);
  const zonePickablesRef = useRef<THREE.Object3D[]>([]);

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
      return;
    }

    const flight = createTimeline({
      defaults: {
        duration: 540,
        ease: 'out(3)',
      },
      onComplete: () => {
        applyCameraPose(camera, controls, pose);
        if (cameraFlightRef.current === flight) {
          cameraFlightRef.current = undefined;
        }
      },
      onUpdate: () => {
        camera.updateProjectionMatrix();
        controls.update();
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
      .add(
        camera,
        {
          zoom: pose.zoom,
        },
        0,
      );
    cameraFlightRef.current = flight;
  }, []);

  const startGraphIllumination = useCallback((duration = 2000) => {
    if (illuminationObjectsRef.current.length === 0) {
      return;
    }

    if (reducedMotionRef.current) {
      illuminationRef.current = undefined;
      animateIlluminationObjects(illuminationObjectsRef.current, 0);
      return;
    }

    illuminationRef.current = {
      duration,
      startedAt: performance.now(),
    };
    animateIlluminationObjects(illuminationObjectsRef.current, 1);
  }, []);

  const resetView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    cameraFlightRef.current?.cancel();
    cameraFlightRef.current = undefined;
    const targetPoints =
      primaryFocusPositionsRef.current.length > 0 ? primaryFocusPositionsRef.current : positionsRef.current;
    if (positionsRef.current.size > 0) {
      applyCameraPose(
        camera,
        controls,
        cameraPoseForGraph(camera, controls, targetPoints, { tilt25D: tilt25DRef.current }),
      );
    } else {
      applyCameraPose(camera, controls, {
        position: new THREE.Vector3(0, tilt25DRef.current ? ORTHO_TILT_25D_Y : 0, ORTHO_CAMERA_Z),
        target: new THREE.Vector3(0, 0, 0),
        zoom: 1,
      });
    }
    startGraphIllumination();
  }, [positionsRef, startGraphIllumination]);

  const fitView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) {
      return;
    }

    const targetPoints =
      primaryFocusPositionsRef.current.length > 0 ? primaryFocusPositionsRef.current : positionsRef.current;
    moveCameraToPose(
      cameraPoseForGraph(camera, controls, targetPoints, { tilt25D: tilt25DRef.current }),
    );
  }, [moveCameraToPose, positionsRef]);

  const moveCameraToPoseEvent = useEffectEvent((pose: CameraPose) => {
    moveCameraToPose(pose);
  });

  const notifyLayoutMode = useEffectEvent((mode: ResolvedGraphLayoutMode) => {
    onResolvedLayoutModeChange?.(mode);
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

  useEffect(() => {
    if (tilt25DRef.current === tilt25D) {
      return;
    }
    tilt25DRef.current = tilt25D;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (camera && controls) {
      moveCameraToPose(cameraPoseForTilt(camera, controls, tilt25D));
    }
  }, [moveCameraToPose, tilt25D]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }

    const scene = makeScene();
    const initialWidth = container.clientWidth || 1280;
    const initialHeight = container.clientHeight || 720;
    const camera = createOrthographicCamera(initialWidth, initialHeight);
    const renderer = makeRenderer();
    container.appendChild(renderer.domElement);
    const postProcessing = makeGraphPostProcessing(renderer, scene, camera);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableRotate = false;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minZoom = MIN_CAMERA_ZOOM;
    controls.maxZoom = MAX_CAMERA_ZOOM;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_PAN,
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
      illuminationRef.current = undefined;
      animateIlluminationObjects(illuminationObjectsRef.current, 0);
    };
    syncReducedMotion();
    const removeMotionPreferenceListener = subscribeToMotionPreference(motionQuery, syncReducedMotion);

    sceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;
    resetView();

    const resize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      resizeOrthographicCamera(camera, width, height);
      renderer.setSize(width, height, false);
      postProcessing.resize(width, height, renderer.getPixelRatio());
      labelVisibilityKeyRef.current = '';
      updateFocusGlow(container, camera, focusPointRef.current, focusProjectionRef.current);
    };

    const pointer = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    raycaster.params.Line = { threshold: 10 };

    const pickTarget = (event: PointerEvent | MouseEvent): Pick<TenantGraphHoverState, 'edge' | 'node' | 'zone'> => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const nodeHit = raycaster.intersectObjects(nodePickablesRef.current, false)[0];
      if (nodeHit) {
        return { node: nodeHit.object.userData.node as TenantNode };
      }

      const edgeHit = raycaster.intersectObjects(edgePickablesRef.current, false)[0];
      if (edgeHit) {
        return { edge: edgeHit.object.userData.edge as TenantEdge };
      }

      const zoneHit = raycaster.intersectObjects(zonePickablesRef.current, false)[0];
      return zoneHit ? { zone: zoneHit.object.userData.zone as GraphZone } : {};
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
      hoverNodeIdRef.current = target.node?.id;
      renderer.domElement.style.cursor = target.node || target.edge || target.zone ? 'pointer' : 'grab';
      setHover(target.node || target.edge || target.zone ? { ...target, x: event.clientX, y: event.clientY } : undefined);
    };

    const onPointerMove = (event: PointerEvent) => {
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
      hoverNodeIdRef.current = undefined;
      renderer.domElement.style.cursor = 'grab';
      setHover(undefined);
    };

    const onClick = (event: MouseEvent) => {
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
        focusPointRef.current = target.zone.center;
        selectCluster(target.zone.id);
      }
    };

    const cancelCameraFlight = () => {
      cameraFlightRef.current?.cancel();
      cameraFlightRef.current = undefined;
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('click', onClick);
    controls.addEventListener('start', cancelCameraFlight);

    const timer = new THREE.Timer();
    timer.connect(document);
    let frame = 0;
    let frameCount = 0;
    const debugTelemetry = Object.freeze({
      get cameraDistance() {
        return Math.round((camera.position.distanceTo(controls.target) / Math.max(camera.zoom, 0.01)) * 100) / 100;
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
      get layoutMode() {
        return resolvedLayoutModeRef.current;
      },
      get lines() {
        return renderer.info.render.lines;
      },
      get maxExistingDisplacement() {
        return layoutStabilityRef.current.maxExistingDisplacement;
      },
      get medianExistingDisplacement() {
        return layoutStabilityRef.current.medianExistingDisplacement;
      },
      get nodeCount() {
        return graphCountsRef.current.nodeCount;
      },
      get points() {
        return renderer.info.render.points;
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

    const animate = (timestamp?: number) => {
      timer.update(timestamp);
      const elapsed = timer.getElapsed();
      if (!reducedMotionRef.current) {
        animateFlowObjects(flowObjectsRef.current, elapsed);
        animateParticleFields(particleObjectsRef.current, elapsed);
        animatePulseObjects(pulseObjectsRef.current, elapsed);
        updateGraphIllumination(illuminationRef, illuminationObjectsRef.current, performance.now());
      }
      controls.update();
      updateFocusGlow(container, camera, focusPointRef.current, focusProjectionRef.current);
      const labelVisibilityKey = graphLabelVisibilityKey(container, camera, controls, hoverNodeIdRef.current);
      if (labelVisibilityKey !== labelVisibilityKeyRef.current) {
        labelVisibilityKeyRef.current = labelVisibilityKey;
        labelTelemetryRef.current = updateGraphLabels(
          labelSpritesRef.current,
          camera,
          controls,
          renderer,
          hoverNodeIdRef.current,
          labelProjectionRef.current,
        );
      }
      renderer.info.reset();
      postProcessing.render();
      frameCount += 1;
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);

    return () => {
      if (window.__TENANT_GRAPH_DEBUG__ === debugTelemetry) {
        delete window.__TENANT_GRAPH_DEBUG__;
      }
      window.cancelAnimationFrame(frame);
      timer.dispose();
      if (hoverFrame) {
        window.cancelAnimationFrame(hoverFrame);
      }
      observer.disconnect();
      removeMotionPreferenceListener();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('click', onClick);
      controls.removeEventListener('start', cancelCameraFlight);
      cameraFlightRef.current?.cancel();
      cameraFlightRef.current = undefined;
      controls.dispose();
      clearFocusGlow(container);
      postProcessing.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, [focusProjectionRef, labelProjectionRef, positionsRef, resetView, setHover]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) {
      return undefined;
    }

    if (graph.nodes.length === 0) {
      previousLayoutRef.current = { positions: new Map() };
      primaryFocusPositionsRef.current = [];
    }

    const previousLayout = previousLayoutRef.current;
    const renderedGraph = buildTenantGraphScene({
      activePathNodeIds,
      centralNodeId,
      expandedFromNodeId,
      focusedZoneId,
      getImage,
      graph,
      layoutMode,
      previousAnchorNodeId: previousLayout.anchorNodeId,
      previousMode: previousLayout.mode,
      previousPositions: previousLayout.positions,
      selectedEdgeId,
      selectedNodeId,
    });

    scene.add(renderedGraph.group);
    graphCountsRef.current = { edgeCount: graph.edges.length, nodeCount: graph.nodes.length };
    resolvedLayoutModeRef.current = renderedGraph.layoutMode;
    layoutStabilityRef.current = renderedGraph.stability;
    notifyLayoutMode(renderedGraph.layoutMode);
    edgePickablesRef.current = renderedGraph.edgePickables;
    flowObjectsRef.current = renderedGraph.flowObjects;
    focusPointRef.current = renderedGraph.focusPoint;
    labelSpritesRef.current = renderedGraph.labelSprites;
    labelTelemetryRef.current = {
      fadedLabelCount: 0,
      labelBoxes: [],
      totalLabelCount: renderedGraph.labelSprites.length,
      visibleLabelCount: 0,
    };
    labelVisibilityKeyRef.current = '';
    nodePickablesRef.current = renderedGraph.nodePickables;
    particleObjectsRef.current = renderedGraph.particleObjects;
    illuminationObjectsRef.current = renderedGraph.illuminationObjects;
    illuminationRef.current = undefined;
    positionsRef.current = renderedGraph.positions;
    primaryFocusPositionsRef.current = renderedGraph.primaryFocusPositions;
    pulseObjectsRef.current = renderedGraph.pulseObjects;
    zonePickablesRef.current = renderedGraph.zonePickables;

    if (renderedGraph.positions.size > 0) {
      previousLayoutRef.current = {
        anchorNodeId: renderedGraph.anchorNodeId,
        mode: renderedGraph.layoutMode,
        positions: renderedGraph.positions,
      };
    }

    if (renderedGraph.positions.size > 0 && renderedGraph.illuminationKey !== illuminationGraphKeyRef.current) {
      illuminationGraphKeyRef.current = renderedGraph.illuminationKey;
      startGraphIllumination();
    }

    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (camera && controls) {
      if (renderedGraph.focusKey !== cameraFocusKeyRef.current) {
        cameraFocusKeyRef.current = renderedGraph.focusKey;
        if (renderedGraph.focusedZone) {
          moveCameraToPose(
            cameraPoseForZone(
              camera,
              controls,
              renderedGraph.focusedZone,
              pointsForZone(renderedGraph.focusedZone, renderedGraph.positions),
              { tilt25D: tilt25DRef.current },
            ),
          );
        } else if (renderedGraph.primaryFocusPositions.length > 0) {
          moveCameraToPose(
            cameraPoseForGraph(camera, controls, renderedGraph.primaryFocusPositions, {
              tilt25D: tilt25DRef.current,
            }),
          );
        } else {
          fitView();
        }
      } else if (renderedGraph.newlyAddedPositions.length > 0) {
        const panPose = panPoseIfPointsOffscreen(
          camera,
          controls,
          renderedGraph.newlyAddedPositions,
          tilt25DRef.current,
        );
        if (panPose) {
          moveCameraToPose(panPose);
        }
      }
    }

    return () => {
      disposeObject(renderedGraph.group);
      edgePickablesRef.current = [];
      flowObjectsRef.current = [];
      focusPointRef.current = undefined;
      labelSpritesRef.current = [];
      nodePickablesRef.current = [];
      particleObjectsRef.current = [];
      illuminationObjectsRef.current = [];
      illuminationRef.current = undefined;
      positionsRef.current = new Map();
      pulseObjectsRef.current = [];
      zonePickablesRef.current = [];
    };
  }, [
    activePathNodeIds,
    centralNodeId,
    expandedFromNodeId,
    fitView,
    focusedZoneId,
    getImage,
    graph,
    layoutMode,
    moveCameraToPose,
    nodeImageVersion,
    positionsRef,
    selectedEdgeId,
    selectedNodeId,
    startGraphIllumination,
  ]);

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
  scene.add(new THREE.AmbientLight('#c7f9ff', 0.76));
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  return renderer;
}

function updateFocusGlow(
  container: HTMLElement,
  camera: THREE.OrthographicCamera,
  focusPosition?: THREE.Vector3,
  scratchVector = new THREE.Vector3(),
): void {
  const host = container.parentElement ?? container;
  if (!focusPosition) {
    host.style.setProperty('--graph-focus-opacity', '0.32');
    host.style.setProperty('--graph-focus-x', '50%');
    host.style.setProperty('--graph-focus-y', '48%');
    return;
  }

  const projected = scratchVector.copy(focusPosition).project(camera);
  const width = container.clientWidth || 1;
  const height = container.clientHeight || 1;
  const x = ((projected.x + 1) / 2) * width;
  const y = ((1 - projected.y) / 2) * height;

  host.style.setProperty('--graph-focus-opacity', '0.74');
  host.style.setProperty('--graph-focus-x', `${x}px`);
  host.style.setProperty('--graph-focus-y', `${y}px`);
}

function graphLabelVisibilityKey(
  container: HTMLElement,
  camera: THREE.OrthographicCamera,
  controls: OrbitControls,
  hoverNodeId: string | undefined,
): string {
  return [
    roundedCameraValue(camera.position.x),
    roundedCameraValue(camera.position.y),
    roundedCameraValue(camera.position.z),
    roundedCameraValue(controls.target.x),
    roundedCameraValue(controls.target.y),
    roundedCameraValue(controls.target.z),
    Math.round(camera.zoom * 1000) / 1000,
    container.clientWidth,
    container.clientHeight,
    hoverNodeId ?? '',
  ].join(':');
}

function roundedCameraValue(value: number): number {
  return Math.round(value * 10) / 10;
}

function updateGraphIllumination(
  flightRef: CurrentRef<IlluminationFlight | undefined>,
  objects: readonly THREE.Object3D[],
  now: number,
): void {
  const flight = flightRef.current;
  if (!flight) {
    return;
  }

  const progress = Math.min(1, (now - flight.startedAt) / flight.duration);
  if (progress >= 1) {
    animateIlluminationObjects(objects, 0);
    flightRef.current = undefined;
    return;
  }

  const fade = 1 - easeOutCubic(progress);
  const pulse = 0.9 + Math.sin(progress * Math.PI * 3) * 0.1;
  animateIlluminationObjects(objects, Math.max(0, fade * pulse));
}

function easeOutCubic(value: number): number {
  return 1 - Math.pow(1 - value, 3);
}

function clearFocusGlow(container: HTMLElement): void {
  const host = container.parentElement ?? container;
  host.style.removeProperty('--graph-focus-opacity');
  host.style.removeProperty('--graph-focus-x');
  host.style.removeProperty('--graph-focus-y');
}
