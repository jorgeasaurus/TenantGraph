import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type ForceLink,
  type Simulation,
  type SimulationLinkDatum,
} from 'd3-force';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type Ref,
} from 'react';
import type { TenantGraph, TenantNode } from '../../models/tenantGraph';
import { describeHover, type GraphHoverTarget } from './graphHoverCopy';
import { nodeStateAnnotation } from './graphVisualPolicy';
import {
  aggregateLabel,
  buildCausalHighlight,
  clampTooltipCoords,
  NODE_KIND_META,
  NODE_LIMIT,
  SvgGraphStore,
  truncateLabel,
  type FlowLane,
  type GraphLayoutMode,
  type SvgGEdge,
  type SvgGNode,
} from './svgGraphModel';
import { SvgNodeIcon, SvgPinBadge } from './svgNodeIcons';

export type TenantGraphCanvasHandle = {
  expandNode: (nodeId: string) => void;
  fitView: (animate?: boolean) => void;
  relayout: () => void;
  resetView: () => void;
  zoomBy: (factor: number) => void;
};

export type TenantGraphCanvasStats = {
  aggregateCount: number;
  deferredCount: number;
  edgeCount: number;
  nodeCount: number;
  selectedCanvasExpanded: boolean;
};

export type TenantGraphCanvasProps = {
  activePathNodeIds?: readonly string[];
  centralNodeId?: string;
  'data-guide'?: string;
  graph: TenantGraph;
  layoutMode?: GraphLayoutMode;
  ref?: Ref<TenantGraphCanvasHandle>;
  resetVersion?: number;
  rightInsetPx?: number;
  seedNodeIds?: readonly string[];
  seedVersion?: number;
  selectedEdgeId?: string;
  selectedNodeId?: string;
  onCanvasNotice?: (message: string) => void;
  onCanvasStatsChange?: (stats: TenantGraphCanvasStats) => void;
  onClearSelection?: () => void;
  onExpandNode?: (nodeId: string) => void;
  onOpenInspector?: () => void;
  onSelectEdge: (edgeId: string) => void;
  onSelectNode: (nodeId: string, options?: { openInspector?: boolean }) => void;
};

type SimLink = SimulationLinkDatum<SvgGNode> & {
  edge: SvgGEdge;
  /** Degree of the busier endpoint, used to lengthen fan-out links cleanly. */
  fan: number;
};

type ViewState = {
  k: number;
  x: number;
  y: number;
};

type DragState =
  | {
      edgeKey: string | null;
      mode: 'pan';
      moved: boolean;
      ox: number;
      oy: number;
      pointerId: number;
      sx: number;
      sy: number;
      touch: boolean;
    }
  | {
      hadPin: boolean;
      key: string;
      mode: 'node';
      moved: boolean;
      origFx: number | null;
      origFy: number | null;
      pointerId: number;
      sx: number;
      sy: number;
      touch: boolean;
    }
  | {
      a: number;
      b: number;
      d0: number;
      mode: 'pinch';
      mx0: number;
      my0: number;
      view0: ViewState;
    };

const R = 13;
const R_FOCUS = 17;
const K_MIN = 0.14;
const K_MAX = 3.2;
const GRID = 24;
const LABEL_MAX = 22;
/** Above this degree, selected-node edge labels show on hover only so hubs stay uncluttered. */
const EDGE_LABEL_MAX = 10;
/** Touch: half of 44px minimum target in screen pixels. */
const TOUCH_HALF = 22;
/** Touch: largest invisible hit radius in graph units so neighboring hit targets stay disjoint. */
const HIT_MAX = 30;
const AGG_HALF_H = 11;
const K_FAR_THRESHOLD = 0.72;

const isCoarsePointer = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function hitRadius(r: number, k: number, coarse: boolean): number {
  return coarse ? Math.max(r + 4, Math.min(HIT_MAX, TOUCH_HALF / Math.max(k, 0.25))) : r + 2;
}

function aggHitHalf(k: number, coarse: boolean): number {
  return coarse ? Math.max(AGG_HALF_H, Math.min(24, TOUCH_HALF / Math.max(k, 0.25))) : AGG_HALF_H + 2;
}

function isUserPhotoUrl(node: TenantNode): string | undefined {
  if (node.type !== 'user' || typeof node.iconDataUrl !== 'string') {
    return undefined;
  }
  const src = node.iconDataUrl;
  return src.startsWith('data:image/') || /^\/[\w./-]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(src)
    ? src
    : undefined;
}

function semanticEdgeClass(semanticKey: string): string {
  switch (semanticKey) {
    case 'target:exclude':
      return ' gr-edge-exclude';
    case 'target:include':
      return ' gr-edge-include';
    case 'filteredBy:include':
      return ' gr-edge-filter-include';
    case 'filteredBy:exclude':
      return ' gr-edge-filter-exclude';
    case 'blockedBy':
      return ' gr-edge-ca-block';
    case 'evaluatedPolicy:reportOnlyFailure':
      return ' gr-edge-ca-report';
    case 'evaluatedPolicy:notApplied':
      return ' gr-edge-ca-notapplied';
    case 'grantedBy':
      return ' gr-edge-ca-grant';
    case 'primaryUser':
      return ' gr-edge-primary';
    case 'member':
    case 'memberOf':
      return ' gr-edge-member';
    case 'signedIn':
      return ' gr-edge-signin';
    case 'accessed':
      return ' gr-edge-accessed';
    case 'detectedApp':
      return ' gr-edge-detected';
    case 'scopeTag':
      return ' gr-edge-scope';
    default:
      return '';
  }
}

export function TenantGraphCanvas(props: TenantGraphCanvasProps) {
  const {
    activePathNodeIds,
    centralNodeId,
    'data-guide': dataGuide,
    graph,
    layoutMode = 'auto',
    ref,
    resetVersion = 0,
    rightInsetPx = 0,
    seedNodeIds,
    seedVersion,
    selectedEdgeId,
    selectedNodeId,
  } = props;

  // Store held in state initializer so render can safely read structure without violating React 19 ref rules.
  const [store] = useState(() => new SvgGraphStore());
  const [version, setVersion] = useState(0);
  const [hoverTarget, setHoverTarget] = useState<GraphHoverTarget | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const viewportRef = useRef<SVGGElement>(null);
  const patternRef = useRef<SVGPatternElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const nodeEls = useRef(new Map<string, SVGGElement>());
  const edgeEls = useRef(new Map<string, SVGGElement>());
  const simRef = useRef<Simulation<SvgGNode, SimLink> | null>(null);
  const viewRef = useRef<ViewState>({ x: 0, y: 0, k: 1 });
  const sizeRef = useRef({ w: 0, h: 0 });
  const animRef = useRef(0);
  const fitTimerRef = useRef(0);
  const viewInitRef = useRef(false);
  const dragRef = useRef<DragState | null>(null);
  const lastClickRef = useRef({ key: '', t: 0 });
  const lastExpandRef = useRef({ key: '', t: 0 });
  const lastBgTapRef = useRef({ t: 0, x: 0, y: 0 });
  const pointersRef = useRef(new Map<number, { touch: boolean; x: number; y: number }>());
  const coarseRef = useRef(false);
  const hitKRef = useRef(0);
  const pendingResetFitRef = useRef(false);
  const lastPointerPosRef = useRef({ x: 0, y: 0 });
  const autoExpandedFocusRef = useRef(new Set<string>());
  const lastResetVersionRef = useRef(resetVersion);
  const lastHighlightSigRef = useRef('');
  const rightInsetRef = useRef(rightInsetPx);

  const cbRef = useRef(props);
  useLayoutEffect(() => {
    coarseRef.current = isCoarsePointer();
    rightInsetRef.current = rightInsetPx;
    cbRef.current = props;
  });

  const bump = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);

  // ---- Direct-DOM SVG updates (zero React renders on ticks, pan, zoom, drag, or mousemove) ----
  const applyHitAreas = useCallback((k: number, force = false) => {
    const coarse = coarseRef.current;
    if (!force && (!coarse || Math.abs(k - hitKRef.current) < 0.01)) {
      return;
    }
    hitKRef.current = k;
    const svg = svgRef.current;
    if (!svg) {
      return;
    }
    for (const circle of svg.querySelectorAll<SVGCircleElement>('circle.gr-node-hit')) {
      circle.setAttribute('r', hitRadius(Number(circle.dataset.r || R), k, coarse).toFixed(1));
    }
    const hh = aggHitHalf(k, coarse);
    for (const rect of svg.querySelectorAll<SVGRectElement>('rect.gr-node-hit')) {
      const hw = Number(rect.dataset.hw || 34) + (hh - AGG_HALF_H);
      rect.setAttribute('x', (-hw).toFixed(1));
      rect.setAttribute('width', (hw * 2).toFixed(1));
      rect.setAttribute('y', (-hh).toFixed(1));
      rect.setAttribute('height', (hh * 2).toFixed(1));
    }
  }, []);

  const applyView = useCallback(() => {
    const { x, y, k } = viewRef.current;
    viewportRef.current?.setAttribute(
      'transform',
      `translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${k.toFixed(4)})`,
    );
    applyHitAreas(k);
    const pattern = patternRef.current;
    if (pattern) {
      let g = GRID * k;
      while (g < 12) {
        g *= 2;
      }
      pattern.setAttribute('width', g.toFixed(2));
      pattern.setAttribute('height', g.toFixed(2));
      pattern.setAttribute('patternTransform', `translate(${x.toFixed(2)},${y.toFixed(2)})`);
    }
    svgRef.current?.classList.toggle('gr-far', k < K_FAR_THRESHOLD);
  }, [applyHitAreas]);

  const isFlowLayoutRef = useRef(false);
  const activeLanesRef = useRef<readonly FlowLane[] | null>(null);

  const applyPositions = useCallback(() => {
    const sim = simRef.current;
    if (!sim) {
      return;
    }
    for (const node of sim.nodes()) {
      nodeEls.current
        .get(node.key)
        ?.setAttribute('transform', `translate(${(node.x ?? 0).toFixed(1)},${(node.y ?? 0).toFixed(1)})`);
    }
    const linkForce = sim.force('link') as ForceLink<SvgGNode, SimLink> | undefined;
    if (!linkForce) {
      return;
    }
    const curved = isFlowLayoutRef.current;
    for (const link of linkForce.links()) {
      const group = edgeEls.current.get(link.edge.key);
      if (!group) {
        continue;
      }
      const source = link.source as SvgGNode;
      const target = link.target as SvgGNode;
      const sx = source.x ?? 0;
      const sy = source.y ?? 0;
      const tx = target.x ?? 0;
      const ty = target.y ?? 0;

      let d: string;
      let labelX = (sx + tx) / 2;
      const labelY = (sy + ty) / 2;

      if (curved) {
        const dx = tx - sx;
        if (Math.abs(dx) > 24) {
          const bend = dx * 0.45;
          const cx1 = sx + bend;
          const cx2 = tx - bend;
          d = `M${sx.toFixed(1)},${sy.toFixed(1)} C${cx1.toFixed(1)},${sy.toFixed(1)} ${cx2.toFixed(1)},${ty.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)}`;
        } else {
          // Same-column link: gentle rightward arc so vertical neighbors stay distinct
          const arcOffset = Math.min(54, Math.max(26, Math.abs(ty - sy) * 0.28));
          const cx = (sx + tx) / 2 + arcOffset;
          const cy = (sy + ty) / 2;
          d = `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)}`;
          labelX = (sx + tx) / 2 + arcOffset * 0.5;
        }
      } else {
        d = `M${sx.toFixed(1)},${sy.toFixed(1)} L${tx.toFixed(1)},${ty.toFixed(1)}`;
      }

      const [hit, line, label] = group.children;
      hit?.setAttribute('d', d);
      line?.setAttribute('d', d);
      label?.setAttribute('transform', `translate(${labelX.toFixed(1)},${labelY.toFixed(1)})`);
    }
  }, []);

  const positionTooltip = useCallback((clientX: number, clientY: number) => {
    const el = tooltipRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const width = rect.width || 240;
    const height = rect.height || 76;
    const { x, y } = clampTooltipCoords(
      clientX,
      clientY,
      width,
      height,
      window.innerWidth,
      window.innerHeight,
    );
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }, []);

  const animateTo = useCallback(
    (target: ViewState, ms = 240) => {
      cancelAnimationFrame(animRef.current);
      if (ms <= 0 || prefersReducedMotion()) {
        viewRef.current = target;
        applyView();
        return;
      }
      const from = { ...viewRef.current };
      const t0 = performance.now();
      const step = (now: number) => {
        const progress = Math.min(1, (now - t0) / ms);
        const eased = 1 - (1 - progress) ** 3;
        viewRef.current = {
          x: from.x + (target.x - from.x) * eased,
          y: from.y + (target.y - from.y) * eased,
          k: from.k + (target.k - from.k) * eased,
        };
        applyView();
        if (progress < 1) {
          animRef.current = requestAnimationFrame(step);
        }
      };
      animRef.current = requestAnimationFrame(step);
    },
    [applyView],
  );

  const measure = useCallback(() => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) {
      sizeRef.current = { w: rect.width, h: rect.height };
    }
    return sizeRef.current;
  }, []);

  const fit = useCallback(
    (animate = true, only?: ReadonlySet<string>) => {
      const all = simRef.current?.nodes() ?? [];
      const nodes = only ? all.filter((n) => only.has(n.key)) : all;
      const { w, h } = sizeRef.current.w ? sizeRef.current : measure();
      if (!nodes.length || !w || !h) {
        return;
      }

      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const node of nodes) {
        const nx = node.x ?? 0;
        const ny = node.y ?? 0;
        x0 = Math.min(x0, nx);
        y0 = Math.min(y0, ny);
        x1 = Math.max(x1, nx);
        y1 = Math.max(y1, ny);
      }

      // Leave clean margin for node labels and HUD pills
      x0 -= 86;
      x1 += 86;
      y0 -= 44;
      y1 += 56;

      // Expand bounds to encompass Flow lane header pills and vertical rails so nothing clips
      const activeLanes = activeLanesRef.current;
      if (activeLanes && activeLanes.length > 0) {
        for (const lane of activeLanes) {
          x0 = Math.min(x0, lane.x - 84);
          x1 = Math.max(x1, lane.x + 84);
          y0 = Math.min(y0, lane.topY - 56);
          y1 = Math.max(y1, lane.bottomY + 20);
        }
      }

      const padX = w < 520 ? 18 : 48;
      const rightInset = w > 980 ? Math.min(rightInsetRef.current, Math.max(0, w * 0.45)) : 0;
      const padTop = 58;
      const padBottom = 64;
      const availW = Math.max(120, w - padX * 2 - rightInset);
      const availH = Math.max(120, h - padTop - padBottom);
      const spanX = Math.max(120, x1 - x0);
      const spanY = Math.max(120, y1 - y0);
      const maxAutoK = only ? 1.1 : 1.25;
      const k = Math.max(K_MIN, Math.min(maxAutoK, availW / spanX, availH / spanY));
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const centerX = padX + availW / 2;
      const centerY = padTop + availH / 2;
      const target: ViewState = {
        k,
        x: centerX - cx * k,
        y: centerY - cy * k,
      };
      viewInitRef.current = true;

      if (animate) {
        animateTo(target);
      } else {
        cancelAnimationFrame(animRef.current);
        viewRef.current = target;
        applyView();
      }
    },
    [animateTo, applyView, measure],
  );

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number, animate: boolean) => {
      const current = viewRef.current;
      const k = Math.max(K_MIN, Math.min(K_MAX, current.k * factor));
      const target: ViewState = {
        k,
        x: cx - ((cx - current.x) / current.k) * k,
        y: cy - ((cy - current.y) / current.k) * k,
      };
      if (animate) {
        animateTo(target, 160);
      } else {
        cancelAnimationFrame(animRef.current);
        viewRef.current = target;
        applyView();
      }
    },
    [animateTo, applyView],
  );

  const fitIfOverflowing = useCallback(() => {
    window.clearTimeout(fitTimerRef.current);
    fitTimerRef.current = window.setTimeout(() => {
      const { w, h } = sizeRef.current;
      if (!w || !h || dragRef.current) {
        return;
      }
      const rightInset = w > 980 ? Math.min(rightInsetRef.current, Math.max(0, w * 0.45)) : 0;
      const v = viewRef.current;
      const out = (simRef.current?.nodes() ?? []).some((node) => {
        const sx = (node.x ?? 0) * v.k + v.x;
        const sy = (node.y ?? 0) * v.k + v.y;
        return sx < 32 || sy < 52 || sx > w - rightInset - 32 || sy > h - 56;
      });
      if (out) {
        fit(true);
      }
    }, 850);
  }, [fit]);

  const settle = useCallback(
    (only?: ReadonlySet<string>) => {
      const sim = simRef.current;
      if (!sim) {
        return;
      }
      sim.alpha(1);
      for (let i = 0; i < 280 && sim.alpha() > 0.03; i += 1) {
        sim.tick();
      }
      applyPositions();
      fit(false, only);
      sim.alpha(0.03).restart();
    },
    [applyPositions, fit],
  );

  const relayout = useCallback(() => {
    store.relayout();
    bump();
    settle();
  }, [bump, settle, store]);

  const handleExpand = useCallback(
    (nodeKey: string) => {
      const now = performance.now();
      const prev = lastExpandRef.current;
      if (prev.key === nodeKey && now - prev.t < 150) {
        return;
      }
      lastExpandRef.current = { key: nodeKey, t: now };

      const node = store.nodes.get(nodeKey);
      if (!node || node.type !== 'object') {
        return;
      }
      const res = store.expandObjectNode(nodeKey, cbRef.current.graph, { ignorePruned: true });
      if (res.capped) {
        cbRef.current.onCanvasNotice?.(
          `Canvas limit of ${NODE_LIMIT} objects reached — prune nodes or reset to make room.`,
        );
      }
      if (res.added > 0 || res.deferred > 0 || node.expanded) {
        bump();
      }
      cbRef.current.onExpandNode?.(nodeKey);
    },
    [bump, store],
  );

  useImperativeHandle(
    ref,
    () => ({
      expandNode: (nodeId: string) => handleExpand(nodeId),
      fitView: (animate = true) => fit(animate),
      resetView: () => fit(true),
      relayout,
      zoomBy: (factor: number) => {
        const { w, h } = sizeRef.current.w ? sizeRef.current : measure();
        zoomAt(factor, w / 2, h / 2, true);
      },
    }),
    [fit, handleExpand, measure, relayout, zoomAt],
  );

  // ---- Force simulation lifecycle -----------------------------------------------------------
  useLayoutEffect(() => {
    const sim = forceSimulation<SvgGNode, SimLink>([])
      .velocityDecay(0.5)
      .alphaDecay(0.036)
      .force(
        'link',
        forceLink<SvgGNode, SimLink>([])
          .id((d) => d.key)
          .distance((link) => 86 + Math.min(170, Math.sqrt(link.fan) * 12)),
      )
      .force(
        'charge',
        forceManyBody<SvgGNode>()
          .strength((node) => (node.type === 'aggregate' ? -170 : -320))
          .distanceMax(700)
          .theta(0.9),
      )
      .force(
        'collide',
        forceCollide<SvgGNode>((node) => (node.type === 'aggregate' ? 44 : 36))
          .strength(0.9)
          .iterations(1),
      )
      .force('x', forceX<SvgGNode>(0).strength(0.035))
      .force('y', forceY<SvgGNode>(0).strength(0.035))
      .stop();

    sim.on('tick', applyPositions);
    simRef.current = sim;

    return () => {
      sim.on('tick', null);
      sim.stop();
      if (simRef.current === sim) {
        simRef.current = null;
      }
      cancelAnimationFrame(animRef.current);
      window.clearTimeout(fitTimerRef.current);
    };
  }, [applyPositions]);

  // ---- Reset Graph version handling (M4: clear auto-expand guard so focus re-expands cleanly) -
  useLayoutEffect(() => {
    if (resetVersion !== lastResetVersionRef.current) {
      lastResetVersionRef.current = resetVersion;
      autoExpandedFocusRef.current.clear();
      store.clear();
      pendingResetFitRef.current = true;
      bump();
    }
  }, [bump, resetVersion, store]);

  // ---- Sync focus-first progressive store whenever TenantGraph / focus / path changes -------
  useLayoutEffect(() => {
    const result = store.syncFromGraph(graph, {
      activePathNodeIds,
      centralNodeId,
      layoutMode,
      seedNodeIds,
      seedVersion,
      selectedEdgeId,
      selectedNodeId,
    });
    if (result.resetPerformed) {
      pendingResetFitRef.current = true;
    }
    if (result.structureChanged || result.metadataChanged) {
      bump();
    }
  }, [
    activePathNodeIds,
    bump,
    centralNodeId,
    graph,
    layoutMode,
    seedNodeIds,
    seedVersion,
    selectedEdgeId,
    selectedNodeId,
    store,
  ]);

  const visible = useMemo(() => {
    const nodes = [...store.nodes.values()];
    const edges = [...store.edges.values()];
    const keys = new Set(nodes.map((n) => n.key));
    return { edges, keys, nodes, version };
  }, [store, version]);

  const highlight = useMemo(
    () =>
      buildCausalHighlight(store, {
        activePathNodeIds,
        layoutMode,
        selectedNodeId,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activePathNodeIds, layoutMode, selectedNodeId, store, version],
  );

  // Stable signature so clicking/dragging/pinning inside Causal Flow or Path never retriggers re-fit (M1),
  // while toggling Topology <-> Flow or lane/order changes cleanly trigger a smooth layout transition & fit!
  const highlightSig = useMemo(() => {
    if (!highlight) {
      return '';
    }
    const modeTag = highlight.dimOthers === false ? 'flow' : 'chain';
    const laneTag = (highlight.lanes ?? []).map((lane) => `${lane.id}:${lane.count}`).join(',');
    const targetTag = highlight.columnTargets
      ? [...highlight.columnTargets.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, pos]) => `${k}@${Math.round(pos.x)},${Math.round(pos.y)}`)
          .join(',')
      : [...highlight.nodes].sort().join(',');
    const eKeys = highlight.dimOthers === false ? '' : [...highlight.edges].sort().join(',');
    const sKeys = highlight.steps
      ? [...highlight.steps.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}:${v}`)
          .join(',')
      : '';
    return `${modeTag}|${laneTag}|${targetTag}|${eKeys}|${sKeys}`;
  }, [highlight]);

  // ---- Push visible structure & causal forces into simulation before paint ------------------
  useLayoutEffect(() => {
    const sim = simRef.current;
    if (!sim) {
      return;
    }

    const beforeKeys = new Set(sim.nodes().map((n) => n.key));
    const degree = new Map<string, number>();
    for (const edge of visible.edges) {
      degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
      degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
    }

    const highlightChanged = highlightSig !== lastHighlightSigRef.current;
    lastHighlightSigRef.current = highlightSig;

    const colTargets = highlight?.columnTargets;
    const isGeneralFlow = Boolean(highlight && highlight.dimOthers === false);
    isFlowLayoutRef.current = Boolean(highlight?.lanes && highlight.lanes.length > 0);
    activeLanesRef.current = highlight?.lanes ?? null;
    sim.force(
      'collide',
      forceCollide<SvgGNode>((node) => {
        if (isGeneralFlow) {
          return node.type === 'aggregate' ? 38 : 32;
        }
        return node.type === 'aggregate' ? 44 : 36;
      })
        .strength(0.9)
        .iterations(1),
    );
    sim.force(
      'x',
      forceX<SvgGNode>((node) => {
        const target = colTargets?.get(node.key);
        return target ? target.x : 0;
      }).strength((node) => (colTargets?.has(node.key) ? (isGeneralFlow ? 0.96 : 0.72) : 0.035)),
    );
    sim.force(
      'y',
      forceY<SvgGNode>((node) => {
        if (!colTargets) {
          return 0;
        }
        const target = colTargets.get(node.key);
        return target ? target.y : 200;
      }).strength((node) => {
        if (!colTargets) {
          return 0.035;
        }
        return colTargets.has(node.key) ? (isGeneralFlow ? 0.8 : 0.45) : 0.06;
      }),
    );

    const linkForce = sim.force('link') as ForceLink<SvgGNode, SimLink>;
    sim.nodes(visible.nodes);
    linkForce
      .strength((link) => {
        if (colTargets && (colTargets.has(link.edge.a) || colTargets.has(link.edge.b))) {
          return isGeneralFlow ? 0.05 : 0.14;
        }
        const degA = degree.get(link.edge.a) ?? 1;
        const degB = degree.get(link.edge.b) ?? 1;
        return 1 / Math.min(degA, degB);
      })
      .distance((link) => {
        if (colTargets?.has(link.edge.a) && colTargets?.has(link.edge.b)) {
          return isGeneralFlow ? 250 : 185;
        }
        return 86 + Math.min(170, Math.sqrt(link.fan) * 12);
      })
      .links(
        visible.edges.map((edge) => ({
          edge,
          fan: Math.max(degree.get(edge.a) ?? 1, degree.get(edge.b) ?? 1),
          source: edge.a,
          target: edge.b,
        })),
      );

    const added = visible.nodes.filter((n) => !beforeKeys.has(n.key)).length;
    const removed = [...beforeKeys].some((k) => !visible.keys.has(k));

    if (pendingResetFitRef.current || (beforeKeys.size <= 1 && visible.nodes.length > 0)) {
      pendingResetFitRef.current = false;
      settle(colTargets && highlight?.dimOthers !== false ? highlight?.nodes : undefined);
    } else if (highlightChanged && colTargets && colTargets.size > 0) {
      sim.alpha(Math.max(sim.alpha(), isGeneralFlow ? 0.55 : 0.36)).restart();
      window.clearTimeout(fitTimerRef.current);
      fitTimerRef.current = window.setTimeout(() => {
        if (!dragRef.current) {
          fit(true, highlight?.dimOthers !== false ? highlight?.nodes : undefined);
        }
      }, 360);
    } else if (highlightChanged) {
      // Switching Flow -> Topology: smoothly relax back to organic radial layout and fit
      sim.alpha(Math.max(sim.alpha(), 0.48)).restart();
      window.clearTimeout(fitTimerRef.current);
      fitTimerRef.current = window.setTimeout(() => {
        if (!dragRef.current) {
          fit(true);
        }
      }, 360);
    } else if (added > 0 || removed) {
      sim
        .alpha(Math.max(sim.alpha(), added > 0 ? Math.min(0.48, 0.2 + added / 180) : 0.14))
        .restart();
      if (added > 0 && !colTargets) {
        fitIfOverflowing();
      }
    }

    applyPositions();
    applyHitAreas(viewRef.current.k, true);
  }, [applyHitAreas, applyPositions, fit, fitIfOverflowing, highlight, highlightSig, settle, visible]);

  // ---- Zero-snap ResizeObserver + cursor-centered wheel zoom + iOS gesture guard -----------
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const svg = svgRef.current;
    if (!wrap || !svg) {
      return;
    }

    const onResize = () => {
      const prev = { ...sizeRef.current };
      const { w, h } = measure();
      if (!viewInitRef.current) {
        viewInitRef.current = w > 0;
        viewRef.current = { x: w / 2, y: h / 2, k: 1 };
      } else if (prev.w > 0) {
        // Keep the center of the view stable on resize (zero snap).
        viewRef.current.x += (w - prev.w) / 2;
        viewRef.current.y += (h - prev.h) / 2;
      }
      applyView();
    };

    onResize();
    const ro = new ResizeObserver(onResize);
    ro.observe(wrap);

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const dy = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoomAt(
        Math.exp(-dy * (event.ctrlKey ? 0.01 : 0.0018)),
        event.clientX - rect.left,
        event.clientY - rect.top,
        false,
      );
    };

    const onGesture = (event: Event) => event.preventDefault();

    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('gesturestart', onGesture);
    svg.addEventListener('gesturechange', onGesture);

    return () => {
      ro.disconnect();
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('gesturestart', onGesture);
      svg.removeEventListener('gesturechange', onGesture);
    };
  }, [applyView, measure, zoomAt]);

  // ---- Position newly mounted hover tooltip cleanly inside viewport -------------------------
  useLayoutEffect(() => {
    if (hoverTarget) {
      positionTooltip(lastPointerPosRef.current.x, lastPointerPosRef.current.y);
    }
  }, [hoverTarget, positionTooltip]);

  // ---- Auto-expand focus node once so initial focus-first view loads its direct neighborhood --
  const activeFocusKey = store.focusKey;
  useEffect(() => {
    if (!activeFocusKey || autoExpandedFocusRef.current.has(activeFocusKey)) {
      return;
    }
    autoExpandedFocusRef.current.add(activeFocusKey);
    cbRef.current.onExpandNode?.(activeFocusKey);
  }, [activeFocusKey, resetVersion]);

  // ---- Report on-canvas counts so HUD reflects exact visible objects & deferred batches -----
  useEffect(() => {
    const aggregates = store.aggregateNodes();
    const deferredCount = aggregates.reduce((sum, agg) => sum + agg.remaining.length, 0);
    const selectedObj = selectedNodeId ? store.nodes.get(selectedNodeId) : undefined;
    const selectedCanvasExpanded = Boolean(selectedObj?.type === 'object' && selectedObj.expanded);
    cbRef.current.onCanvasStatsChange?.({
      aggregateCount: aggregates.length,
      deferredCount,
      edgeCount: store.edges.size,
      nodeCount: store.objectCount(),
      selectedCanvasExpanded,
    });
  }, [selectedNodeId, store, version]);

  // ---- DEV-only debug telemetry (never exposed in production builds) ------------------------
  const totalLoadedNodes = graph.nodes.length;
  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    const snapshot: TenantGraphDebugTelemetry = {
      canvasMode: 'svg-d3-force',
      get nodeCount() {
        return store.objectCount();
      },
      get totalLoadedNodes() {
        return totalLoadedNodes;
      },
      get edgeCount() {
        return store.edges.size;
      },
      get aggregateCount() {
        return store.aggregateNodes().length;
      },
      get visibleLabelCount() {
        const svg = svgRef.current;
        if (!svg) {
          return 0;
        }
        const far = svg.classList.contains('gr-far');
        if (!far) {
          return store.objectCount();
        }
        return svg.querySelectorAll('.gr-node.gr-hl .gr-node-label, .gr-node-focus .gr-node-label').length;
      },
      get pinnedCount() {
        return store.pinnedCount();
      },
      get zoom() {
        return Number(viewRef.current.k.toFixed(3));
      },
      layoutMode,
    };

    window.__TENANT_GRAPH_DEBUG__ = snapshot;
    return () => {
      if (window.__TENANT_GRAPH_DEBUG__ === snapshot) {
        delete window.__TENANT_GRAPH_DEBUG__;
      }
    };
  }, [layoutMode, store, totalLoadedNodes, version]);

  // ---- Pointer interactions (pan, drag-to-pin, pinch, double-tap, click, double-click) ------
  const toGraph = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return {
      x: (clientX - rect.left - v.x) / v.k,
      y: (clientY - rect.top - v.y) / v.k,
    };
  };

  const localPoint = (event: { clientX: number; clientY: number }) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const startPinch = (a: number, b: number) => {
    const pa = pointersRef.current.get(a);
    const pb = pointersRef.current.get(b);
    if (!pa || !pb) {
      return;
    }
    const drag = dragRef.current;
    if (drag?.mode === 'node') {
      nodeEls.current.get(drag.key)?.classList.remove('gr-dragging');
    }
    svgRef.current?.classList.remove('gr-panning');
    lastClickRef.current = { key: '', t: 0 };
    dragRef.current = {
      mode: 'pinch',
      a,
      b,
      d0: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)),
      mx0: (pa.x + pb.x) / 2,
      my0: (pa.y + pb.y) / 2,
      view0: { ...viewRef.current },
    };
  };

  const endPinch = (drag: Extract<DragState, { mode: 'pinch' }>, liftedId: number) => {
    const otherId = liftedId === drag.a ? drag.b : drag.a;
    const other = pointersRef.current.get(otherId);
    if (!other || !svgRef.current) {
      dragRef.current = null;
      return;
    }
    const rect = svgRef.current.getBoundingClientRect();
    const v = viewRef.current;
    dragRef.current = {
      mode: 'pan',
      edgeKey: null,
      pointerId: otherId,
      sx: other.x + rect.left,
      sy: other.y + rect.top,
      ox: v.x,
      oy: v.y,
      moved: true,
      touch: true,
    };
  };

  const handleRevealAggregate = useCallback(
    (aggKey: string) => {
      const res = store.revealAggregate(aggKey, cbRef.current.graph);
      if (res.capped) {
        cbRef.current.onCanvasNotice?.(
          `Canvas limit of ${NODE_LIMIT} objects reached — prune nodes or reset to make room.`,
        );
      }
      if (res.added > 0 || res.deferred >= 0) {
        bump();
      }
    },
    [bump, store],
  );

  const handlePrune = useCallback(
    (key: string) => {
      if (store.pruneNode(key)) {
        if (cbRef.current.selectedNodeId === key) {
          cbRef.current.onClearSelection?.();
        }
        bump();
        svgRef.current?.focus({ preventScroll: true });
      }
    },
    [bump, store],
  );

  const handleUnpin = useCallback(
    (key: string) => {
      if (store.unpinNode(key)) {
        bump();
        const sim = simRef.current;
        if (sim) {
          sim.alpha(Math.max(sim.alpha(), 0.22)).restart();
        }
      }
    },
    [bump, store],
  );

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const touch = event.pointerType !== 'mouse';
    if (!touch && event.button !== 0) {
      return;
    }
    if (touch) {
      coarseRef.current = true;
      setHoverTarget(null);
    }

    const svg = svgRef.current!;
    const currentDrag = dragRef.current;

    if (touch && currentDrag && currentDrag.mode !== 'pinch' && currentDrag.touch && pointersRef.current.size === 1) {
      if (currentDrag.mode === 'node' && currentDrag.moved) {
        return;
      }
      pointersRef.current.set(event.pointerId, { ...localPoint(event), touch });
      svg.setPointerCapture(event.pointerId);
      startPinch(currentDrag.pointerId, event.pointerId);
      return;
    }
    if (currentDrag) {
      return;
    }

    pointersRef.current.clear();
    pointersRef.current.set(event.pointerId, { ...localPoint(event), touch });
    const targetEl = event.target as Element;
    const nodeEl = targetEl.closest('[data-node]');
    const edgeEl = nodeEl ? null : targetEl.closest('[data-edge]');
    svg.setPointerCapture(event.pointerId);
    cancelAnimationFrame(animRef.current);

    if (nodeEl) {
      const nodeKey = nodeEl.getAttribute('data-node')!;
      const existingNode = store.nodes.get(nodeKey);
      dragRef.current = {
        hadPin: Boolean(existingNode?.pinned),
        mode: 'node',
        origFx: existingNode?.fx ?? null,
        origFy: existingNode?.fy ?? null,
        pointerId: event.pointerId,
        sx: event.clientX,
        sy: event.clientY,
        key: nodeKey,
        moved: false,
        touch,
      };
    } else {
      const v = viewRef.current;
      dragRef.current = {
        mode: 'pan',
        edgeKey: edgeEl?.getAttribute('data-edge') ?? null,
        pointerId: event.pointerId,
        sx: event.clientX,
        sy: event.clientY,
        ox: v.x,
        oy: v.y,
        moved: false,
        touch,
      };
      svg.classList.add('gr-panning');
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    lastPointerPosRef.current = { x: event.clientX, y: event.clientY };

    const drag = dragRef.current;
    if (!drag) {
      if (event.pointerType === 'mouse' && tooltipRef.current) {
        positionTooltip(event.clientX, event.clientY);
      }
      return;
    }

    const pt = pointersRef.current.get(event.pointerId);
    if (pt) {
      Object.assign(pt, localPoint(event));
    }

    if (drag.mode === 'pinch') {
      if (event.pointerId !== drag.a && event.pointerId !== drag.b) {
        return;
      }
      const pa = pointersRef.current.get(drag.a);
      const pb = pointersRef.current.get(drag.b);
      if (!pa || !pb) {
        return;
      }
      const v0 = drag.view0;
      const k = Math.max(
        K_MIN,
        Math.min(K_MAX, (v0.k * Math.hypot(pa.x - pb.x, pa.y - pb.y)) / drag.d0),
      );
      const gx = (drag.mx0 - v0.x) / v0.k;
      const gy = (drag.my0 - v0.y) / v0.k;
      viewRef.current = {
        k,
        x: (pa.x + pb.x) / 2 - gx * k,
        y: (pa.y + pb.y) / 2 - gy * k,
      };
      applyView();
      return;
    }

    if (drag.pointerId !== event.pointerId) {
      return;
    }

    const dx = event.clientX - drag.sx;
    const dy = event.clientY - drag.sy;
    if (!drag.moved && dx * dx + dy * dy < (drag.touch ? 100 : 9)) {
      return;
    }

    if (drag.mode === 'pan') {
      drag.moved = true;
      setHoverTarget(null);
      viewRef.current.x = drag.ox + dx;
      viewRef.current.y = drag.oy + dy;
      applyView();
      return;
    }

    const node = store.nodes.get(drag.key);
    const sim = simRef.current;
    if (!node || !sim) {
      return;
    }
    if (!drag.moved) {
      drag.moved = true;
      setHoverTarget(null);
      sim.alphaTarget(0.15).restart();
      nodeEls.current.get(drag.key)?.classList.add('gr-dragging');
    }
    const graphPoint = toGraph(event.clientX, event.clientY);
    node.fx = graphPoint.x;
    node.fy = graphPoint.y;
  };

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    const pt = pointersRef.current.get(event.pointerId);
    pointersRef.current.delete(event.pointerId);
    if (svgRef.current?.hasPointerCapture(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }
    if (!drag) {
      return;
    }
    if (drag.mode === 'pinch') {
      if (event.pointerId === drag.a || event.pointerId === drag.b) {
        endPinch(drag, event.pointerId);
      }
      return;
    }
    if (drag.pointerId !== event.pointerId) {
      return;
    }

    dragRef.current = null;
    pointersRef.current.clear();
    svgRef.current?.classList.remove('gr-panning');
    const c = cbRef.current;

    if (drag.mode === 'pan') {
      if (!drag.moved) {
        if (drag.edgeKey) {
          c.onSelectEdge(drag.edgeKey);
          return;
        }
        c.onClearSelection?.();
        svgRef.current?.focus({ preventScroll: true });
        if (drag.touch && pt) {
          const now = performance.now();
          const last = lastBgTapRef.current;
          if (now - last.t < 350 && Math.hypot(pt.x - last.x, pt.y - last.y) < 32) {
            lastBgTapRef.current = { t: 0, x: 0, y: 0 };
            zoomAt(1.6, pt.x, pt.y, true);
          } else {
            lastBgTapRef.current = { t: now, x: pt.x, y: pt.y };
          }
        }
      }
      return;
    }

    const node = store.nodes.get(drag.key);
    if (drag.moved) {
      simRef.current?.alphaTarget(0);
      nodeEls.current.get(drag.key)?.classList.remove('gr-dragging');
      if (node && node.fx != null && node.fy != null) {
        store.pinNode(node.key, node.fx, node.fy);
        bump();
      }
      return;
    }

    if (!node) {
      return;
    }

    nodeEls.current.get(drag.key)?.focus({ preventScroll: true });
    // M5: Never debounce aggregate pill clicks — every click reveals a batch immediately!
    if (node.type === 'aggregate') {
      lastClickRef.current = { key: '', t: 0 };
      handleRevealAggregate(node.key);
      return;
    }

    const now = performance.now();
    const last = lastClickRef.current;
    if (last.key === drag.key && now - last.t < (drag.touch ? 480 : 550)) {
      lastClickRef.current = { key: '', t: 0 };
      handleExpand(node.key);
      return;
    }
    lastClickRef.current = { key: drag.key, t: now };
    c.onSelectNode(node.key, { openInspector: true });
  };

  const onDoubleClick = (event: MouseEvent<SVGSVGElement>) => {
    const nodeEl = (event.target as Element).closest('[data-node]');
    const key = nodeEl?.getAttribute('data-node');
    if (!key) {
      return;
    }
    const node = store.nodes.get(key);
    if (node?.type === 'object') {
      event.preventDefault();
      handleExpand(node.key);
    }
  };

  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    pointersRef.current.delete(event.pointerId);
    if (!drag) {
      return;
    }
    if (drag.mode === 'pinch') {
      if (event.pointerId === drag.a || event.pointerId === drag.b) {
        endPinch(drag, event.pointerId);
      }
      return;
    }
    if (drag.pointerId !== event.pointerId) {
      return;
    }
    dragRef.current = null;
    pointersRef.current.clear();
    svgRef.current?.classList.remove('gr-panning');
    if (drag.mode === 'node') {
      nodeEls.current.get(drag.key)?.classList.remove('gr-dragging');
      if (drag.moved) {
        const cancelledNode = store.nodes.get(drag.key);
        if (cancelledNode) {
          cancelledNode.fx = drag.hadPin ? drag.origFx : null;
          cancelledNode.fy = drag.hadPin ? drag.origFy : null;
        }
      }
    }
    simRef.current?.alphaTarget(0);
  };

  const onContextMenu = (event: MouseEvent<SVGSVGElement>) => {
    const nodeEl = (event.target as Element).closest('[data-node]');
    const key = nodeEl?.getAttribute('data-node');
    if (!key) {
      return;
    }
    const node = store.nodes.get(key);
    if (node?.pinned) {
      event.preventDefault();
      handleUnpin(key);
    }
  };

  // ---- Keyboard navigation on <svg> ---------------------------------------------------------
  const cycleNeighbor = useCallback(
    (step: 1 | -1, focusedKey: string | null) => {
      const currentKey = focusedKey ?? cbRef.current.selectedNodeId ?? store.focusKey;
      const anchor = store.focusKey && store.nodes.has(store.focusKey) ? store.focusKey : currentKey;
      const ordered: string[] = [];
      const seen = new Set<string>();
      const push = (key: string | null | undefined) => {
        if (key && !seen.has(key) && store.nodes.has(key)) {
          seen.add(key);
          ordered.push(key);
        }
      };

      if (anchor) {
        push(anchor);
        for (const nb of store.neighbours(anchor)) {
          push(nb);
        }
      }
      for (const node of store.nodes.values()) {
        push(node.key);
      }
      if (ordered.length === 0) {
        return;
      }

      const currentIdx = currentKey ? ordered.indexOf(currentKey) : -1;
      const nextKey = ordered[(currentIdx + step + ordered.length) % ordered.length];
      if (!nextKey) {
        return;
      }
      const nextNode = store.nodes.get(nextKey);
      nodeEls.current.get(nextKey)?.focus({ preventScroll: true });
      if (nextNode?.type === 'object') {
        // M2: Pass no openInspector override so keyboard cycling preserves current inspector state
        cbRef.current.onSelectNode(nextNode.key);
      }
    },
    [store],
  );

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const c = cbRef.current;
    const focusedKey = (event.target as Element).closest('[data-node]')?.getAttribute('data-node') ?? null;
    const focusedNode = focusedKey ? store.nodes.get(focusedKey) : undefined;

    switch (event.key) {
      case 'Enter':
      case ' ': {
        if (!focusedNode) {
          if (event.key === 'Enter' && c.selectedNodeId) {
            event.preventDefault();
            c.onOpenInspector?.();
          }
          return;
        }
        event.preventDefault();
        if (focusedNode.type === 'aggregate') {
          handleRevealAggregate(focusedNode.key);
        } else if (focusedNode.key === c.selectedNodeId && event.key === 'Enter') {
          c.onOpenInspector?.();
        } else {
          c.onSelectNode(focusedNode.key, { openInspector: true });
        }
        return;
      }
      case 'n':
      case 'N':
        event.preventDefault();
        cycleNeighbor(event.shiftKey ? -1 : 1, focusedKey);
        return;
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        cycleNeighbor(1, focusedKey);
        return;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        cycleNeighbor(-1, focusedKey);
        return;
      case 'e':
      case 'E': {
        const targetKey =
          focusedNode?.type === 'object' ? focusedNode.key : !focusedNode ? c.selectedNodeId : null;
        if (!targetKey) {
          return;
        }
        event.preventDefault();
        handleExpand(targetKey);
        return;
      }
      case 'u':
      case 'U': {
        const targetKey = focusedKey ?? c.selectedNodeId ?? null;
        if (!targetKey) {
          return;
        }
        event.preventDefault();
        handleUnpin(targetKey);
        return;
      }
      case 'Delete':
      case 'Backspace': {
        const targetKey = focusedKey ?? c.selectedNodeId ?? null;
        if (!targetKey) {
          return;
        }
        event.preventDefault();
        handlePrune(targetKey);
        return;
      }
      case 'Escape':
        event.preventDefault();
        c.onClearSelection?.();
        return;
      case '+':
      case '=':
        event.preventDefault();
        zoomAt(1.25, sizeRef.current.w / 2, sizeRef.current.h / 2, true);
        return;
      case '-':
        event.preventDefault();
        zoomAt(0.8, sizeRef.current.w / 2, sizeRef.current.h / 2, true);
        return;
      case '0':
        event.preventDefault();
        fit(true);
        return;
      default:
        return;
    }
  };

  // ---- Derived render classes (structure + highlight only) ----------------------------------
  const dimHighlight = highlight?.dimOthers !== false ? highlight : null;
  const selectedHood =
    !dimHighlight && selectedNodeId && store.nodes.has(selectedNodeId)
      ? store.neighbours(selectedNodeId)
      : null;
  const labelAttachedEdges = Boolean(selectedHood && selectedHood.size - 1 <= EDGE_LABEL_MAX);
  const focusKey = store.focusKey;
  // M8: Roving tabindex — exactly one active node is tabbable so Tab escapes cleanly even at 400 nodes
  const rovingTabKey =
    (selectedNodeId && visible.keys.has(selectedNodeId) ? selectedNodeId : null) ??
    (focusKey && visible.keys.has(focusKey) ? focusKey : null) ??
    visible.nodes[0]?.key ??
    null;

  const hoverCopy = useMemo(
    () => (hoverTarget ? describeHover(hoverTarget, graph) : undefined),
    [graph, hoverTarget],
  );

  const userAvatarClips = useMemo(() => {
    const map = new Map<string, { clipId: string; src: string }>();
    let idx = 0;
    for (const node of visible.nodes) {
      if (node.type === 'object') {
        const src = isUserPhotoUrl(node.node);
        if (src) {
          map.set(node.key, { clipId: `gr-avatar-clip-${idx}`, src });
          idx += 1;
        }
      }
    }
    return map;
  }, [visible.nodes]);

  return (
    <section
      aria-label="Interactive tenant relationship graph. Use Tab or N to cycle neighbors, Enter to select or reveal aggregate pills, E to expand, Delete to prune, +/-/0 to zoom or fit, Escape to clear selection."
      className="graph-canvas gr-canvas"
      data-guide={dataGuide}
      ref={wrapRef}
    >
      <svg
        ref={svgRef}
        className={`gr-svg${selectedHood || dimHighlight || selectedEdgeId ? ' gr-has-selection' : ''}${highlight?.lanes?.length ? ' gr-flow-mode' : ''}`}
        tabIndex={0}
        role="application"
        aria-label="Tenant relationship graph canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setHoverTarget(null)}
      >
        <defs>
          <pattern id="gr-dots" ref={patternRef} patternUnits="userSpaceOnUse" width={GRID} height={GRID}>
            <circle cx={1} cy={1} r={0.85} className="gr-grid-dot" />
          </pattern>
          {[...userAvatarClips.entries()].map(([key, { clipId }]) => {
            const r = key === focusKey ? R_FOCUS - 1.5 : R - 1.5;
            return (
              <clipPath key={clipId} id={clipId}>
                <circle r={r} />
              </clipPath>
            );
          })}
        </defs>

        <rect className="gr-grid" width="100%" height="100%" fill="url(#gr-dots)" />

        <g ref={viewportRef}>
          {highlight?.lanes && highlight.lanes.length > 0 && (
            <g className="gr-flow-lanes" aria-hidden="true">
              {highlight.lanes.map((lane) => {
                const headerText = `${lane.label.toUpperCase()} · ${lane.count}`;
                const pillWidth = Math.max(84, headerText.length * 6.4 + 20);
                const pillY = lane.topY - 34;
                return (
                  <g key={lane.id} className="gr-flow-lane">
                    <line
                      className="gr-flow-lane-rail"
                      x1={lane.x}
                      y1={pillY + 14}
                      x2={lane.x}
                      y2={lane.bottomY}
                    />
                    <rect
                      className="gr-flow-lane-pill"
                      x={lane.x - pillWidth / 2}
                      y={pillY - 11}
                      width={pillWidth}
                      height={22}
                      rx={11}
                    />
                    <text className="gr-flow-lane-label" x={lane.x} y={pillY} dy="0.34em">
                      {headerText}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
          <g className="gr-edges">
            {visible.edges.map((edge) => {
              const isSelectedEdge = Boolean(selectedEdgeId && edge.key === selectedEdgeId);
              const attached = Boolean(
                selectedHood && (edge.a === selectedNodeId || edge.b === selectedNodeId),
              );
              const inHighlight = Boolean(dimHighlight && dimHighlight.edges.has(edge.key));
              const hlLabel = inHighlight ? dimHighlight?.edgeLabels.get(edge.key) : undefined;

              const dimByEdgeSelect = Boolean(selectedEdgeId && !isSelectedEdge && !dimHighlight && !selectedHood);
              const stateCls = dimHighlight
                ? inHighlight
                  ? ` gr-active gr-path${hlLabel ? ' gr-labelled' : ''}`
                  : ' gr-dim'
                : isSelectedEdge
                  ? ' gr-active gr-selected gr-labelled'
                  : attached
                    ? labelAttachedEdges
                      ? ' gr-active gr-labelled'
                      : ' gr-active'
                    : selectedHood || dimByEdgeSelect
                      ? ' gr-dim'
                      : '';

              const cls =
                'gr-edge' +
                (edge.aggregate ? ' gr-edge-agg' : '') +
                semanticEdgeClass(edge.semanticKey) +
                stateCls;

              const label = hlLabel ?? edge.label;

              return (
                <g
                  key={edge.key}
                  className={cls}
                  data-edge={edge.aggregate ? undefined : edge.key}
                  ref={(el) => {
                    if (el) edgeEls.current.set(edge.key, el);
                    else edgeEls.current.delete(edge.key);
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse' && edge.edge) {
                      lastPointerPosRef.current = { x: event.clientX, y: event.clientY };
                      setHoverTarget({ edge: edge.edge });
                    }
                  }}
                  onPointerLeave={() => {
                    setHoverTarget((current) => (current?.edge?.id === edge.key ? null : current));
                  }}
                >
                  <path className="gr-edge-hit" />
                  <path className="gr-edge-line" />
                  <g className="gr-edge-label">
                    <text dy="0.32em">{label}</text>
                  </g>
                </g>
              );
            })}
          </g>

          <g className="gr-nodes">
            {visible.nodes.map((node) => {
              const meta = NODE_KIND_META[node.nodeType];
              const isFocus = node.key === focusKey;
              const isSelected = node.key === selectedNodeId;
              const inSelectedEdge = Boolean(
                selectedEdgeId &&
                  visible.edges.some(
                    (e) => e.key === selectedEdgeId && (e.a === node.key || e.b === node.key),
                  ),
              );

              const emphasisCls = dimHighlight
                ? dimHighlight.nodes.has(node.key)
                  ? ' gr-hl'
                  : ' gr-dim'
                : selectedHood
                  ? selectedHood.has(node.key)
                    ? ' gr-hl'
                    : ' gr-dim'
                  : selectedEdgeId
                    ? inSelectedEdge
                      ? ' gr-hl'
                      : ' gr-dim'
                    : '';

              const baseCls =
                'gr-node' +
                (node.type === 'aggregate' ? ' gr-node-agg' : '') +
                (isFocus ? ' gr-node-focus' : '') +
                (isSelected ? ' gr-selected' : '') +
                emphasisCls +
                (node.type === 'object' && node.expanded ? ' gr-expanded' : '') +
                (node.pinned ? ' gr-pinned' : '');

              const setRef = (el: SVGGElement | null) => {
                if (el) nodeEls.current.set(node.key, el);
                else nodeEls.current.delete(node.key);
              };

              if (node.type === 'aggregate') {
                const text = aggregateLabel(node);
                const w = Math.max(64, text.length * 6.7 + 20);
                return (
                  <g
                    key={node.key}
                    ref={setRef}
                    className={`${baseCls}${node.isExclude ? ' gr-node-agg-exclude' : ''}`}
                    data-node={node.key}
                    data-node-kind="aggregate"
                    tabIndex={node.key === rovingTabKey ? 0 : -1}
                    role="button"
                    aria-label={`${text} deferred. Activate to reveal the next batch.`}
                    style={{ color: node.isExclude ? '#f43f5e' : meta.color }}
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse') {
                        lastPointerPosRef.current = { x: event.clientX, y: event.clientY };
                        setHoverTarget({ aggregate: node });
                      }
                    }}
                    onPointerLeave={() => {
                      setHoverTarget((current) =>
                        current?.aggregate?.key === node.key ? null : current,
                      );
                    }}
                  >
                    <title>{`${text} via "${node.relationLabel}". Click to reveal the next batch.`}</title>
                    <rect
                      className="gr-node-hit"
                      data-hw={w / 2}
                      x={-(w / 2 + 2)}
                      y={-(AGG_HALF_H + 2)}
                      width={w + 4}
                      height={(AGG_HALF_H + 2) * 2}
                    />
                    <rect
                      className="gr-agg-body"
                      x={-w / 2}
                      y={-AGG_HALF_H}
                      width={w}
                      height={AGG_HALF_H * 2}
                      rx={3}
                    />
                    <text className="gr-agg-text" dy="0.34em">
                      {text}
                    </text>
                  </g>
                );
              }

              const obj = node.node;
              const r = isFocus ? R_FOCUS : R;
              const annotation = nodeStateAnnotation(obj, graph.edges);
              const nodeCls =
                baseCls +
                (annotation.hollowDashed ? ' gr-node-hollow' : '') +
                (annotation.disabledStyle ? ' gr-node-disabled' : '');
              const stepNo = highlight?.steps?.get(node.key);
              const avatarClip = userAvatarClips.get(node.key);
              const iconSize = isFocus ? 16 : 13;

              return (
                <g
                  key={node.key}
                  ref={setRef}
                  className={nodeCls}
                  data-node={node.key}
                  data-node-type={obj.type}
                  tabIndex={node.key === rovingTabKey ? 0 : -1}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`${stepNo != null ? `Step ${stepNo}: ` : ''}${meta.singular} ${obj.label}${annotation.stateLabel ? `, ${annotation.stateLabel}` : ''}${annotation.badgeLabel ? `, ${annotation.badgeLabel}` : ''}${isFocus ? ', focus' : ''}${node.pinned ? ', pinned' : ''}`}
                  style={{ color: meta.color }}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse') {
                      lastPointerPosRef.current = { x: event.clientX, y: event.clientY };
                      setHoverTarget({ node: obj });
                    }
                  }}
                  onPointerLeave={() => {
                    setHoverTarget((current) => (current?.node?.id === obj.id ? null : current));
                  }}
                >
                  <title>{`${meta.singular}: ${obj.label}${annotation.stateLabel ? ` (${annotation.stateLabel})` : ''}${annotation.badgeLabel ? ` [${annotation.badgeLabel}]` : ''}${node.pinned ? ' — Pinned (right-click to unpin)' : ''}`}</title>
                  <circle className="gr-node-hit" data-r={r} r={r + 2} />
                  <circle className="gr-node-select" r={r + 6} />
                  {annotation.noncompliantRing && <circle className="gr-node-status" r={r + 3} />}
                  <circle className="gr-node-body" r={r} />

                  {avatarClip ? (
                    <image
                      href={avatarClip.src}
                      x={-(r - 1.5)}
                      y={-(r - 1.5)}
                      width={(r - 1.5) * 2}
                      height={(r - 1.5) * 2}
                      clipPath={`url(#${avatarClip.clipId})`}
                      preserveAspectRatio="xMidYMid slice"
                      className="gr-node-avatar"
                    />
                  ) : (
                    <SvgNodeIcon node={obj} size={iconSize} />
                  )}

                  {node.pinned && <SvgPinBadge r={r} />}

                  {stepNo != null && (
                    <g
                      className="gr-node-step"
                      data-step={stepNo}
                      transform={`translate(${-(r + 4)},${-(r + 4)})`}
                    >
                      <circle r={8} />
                      <text dy="0.34em">{stepNo}</text>
                    </g>
                  )}

                  <text className="gr-node-label" y={r + 14}>
                    {truncateLabel(obj.label, LABEL_MAX)}
                  </text>

                  {annotation.stateLabel && (
                    <text className="gr-node-state" y={r + 26}>
                      {annotation.stateLabel}
                    </text>
                  )}

                  {annotation.badgeLabel && (
                    <g
                      className={`gr-node-badge gr-badge-${annotation.badgeTone ?? 'danger'}`}
                      transform={`translate(0,${r + (annotation.stateLabel ? 36 : 26)})`}
                    >
                      <text dy="0.32em">{annotation.badgeLabel}</text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {hoverTarget && hoverCopy && (
        <div className="graph-tooltip" ref={tooltipRef}>
          <strong>{hoverCopy.title}</strong>
          <span>{hoverCopy.subtitle}</span>
          {hoverCopy.detail && <small>{hoverCopy.detail}</small>}
        </div>
      )}
    </section>
  );
}
