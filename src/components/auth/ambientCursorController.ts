import {
  TOPOLOGY_EDGES,
  TOPOLOGY_KIND_COLOR,
  TOPOLOGY_NODES,
} from './ambientTopologyData';

export const AMBIENT_SVG_W = 1440;
export const AMBIENT_SVG_H = 900;
export const AMBIENT_MAX_TETHERS = 4;

const TETHER_RADIUS = 260;
const MAGNET_RADIUS = 240;
const MAX_PULL = 14;
const RIPPLE_MAX_R = 460;

type NodeSpring = {
  dx: number;
  dy: number;
  energy: number;
  scale: number;
};

type ClickRipple = {
  active: boolean;
  cx: number;
  cy: number;
  r: number;
};

export type AmbientCursorRefs = {
  edgeEls: Map<string, SVGPathElement>;
  nodeEls: Map<string, SVGGElement>;
  reticle: SVGGElement | null;
  rippleInner: SVGCircleElement | null;
  rippleOuter: SVGCircleElement | null;
  root: HTMLDivElement;
  svg: SVGSVGElement;
  tetherEls: (SVGLineElement | null)[];
};

/**
 * Demand-driven rAF cursor controller for the Sign-In SVG constellation:
 * - Spotlight illumination (`--cursor-x`, `--cursor-y`, `--cursor-active`)
 * - 2-layer parallax (`--px`, `--py`)
 * - Up to 4 dynamic proximity tether lines + subtle SVG reticle
 * - Magnetic node attraction (max ~14px) + scale/aura bloom + edge brightening
 * - Expanding concentric click ripple waves outside `.signin-panel`
 * Stops its rAF loop automatically when pointer leaves and springs settle (0% idle CPU).
 */
export function attachAmbientCursorController(refs: AmbientCursorRefs): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarsePointer = window.matchMedia('(pointer: coarse)');
  if (reducedMotion.matches || coarsePointer.matches) {
    return () => {};
  }

  const { edgeEls, nodeEls, reticle, rippleInner, rippleOuter, root, svg, tetherEls } = refs;
  const springs = new Map<string, NodeSpring>(
    TOPOLOGY_NODES.map((node) => [node.id, { dx: 0, dy: 0, energy: 0, scale: 1 }]),
  );
  const ripple: ClickRipple = { active: false, cx: AMBIENT_SVG_W / 2, cy: AMBIENT_SVG_H / 2, r: 0 };

  let rafId = 0;
  let targetPx = 0;
  let targetPy = 0;
  let curPx = 0;
  let curPy = 0;
  let targetSvgX = AMBIENT_SVG_W / 2;
  let targetSvgY = AMBIENT_SVG_H / 2;
  let curSvgX = AMBIENT_SVG_W / 2;
  let curSvgY = AMBIENT_SVG_H / 2;
  let targetActive = 0;
  let curActive = 0;

  const toSvgCoords = (clientX: number, clientY: number) => {
    const rect = svg.getBoundingClientRect();
    const w = rect.width || window.innerWidth || AMBIENT_SVG_W;
    const h = rect.height || window.innerHeight || AMBIENT_SVG_H;
    const scale = Math.max(w / AMBIENT_SVG_W, h / AMBIENT_SVG_H);
    const ox = (w - AMBIENT_SVG_W * scale) / 2;
    const oy = (h - AMBIENT_SVG_H * scale) / 2;
    return {
      x: (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
    };
  };

  const step = () => {
    rafId = 0;
    if (reducedMotion.matches) {
      return;
    }

    curPx += (targetPx - curPx) * 0.14;
    curPy += (targetPy - curPy) * 0.14;
    curSvgX += (targetSvgX - curSvgX) * 0.24;
    curSvgY += (targetSvgY - curSvgY) * 0.24;
    curActive += (targetActive - curActive) * 0.16;

    root.style.setProperty('--px', curPx.toFixed(4));
    root.style.setProperty('--py', curPy.toFixed(4));
    root.style.setProperty('--cursor-active', curActive.toFixed(3));

    if (ripple.active) {
      ripple.r += 10;
      const progress = ripple.r / RIPPLE_MAX_R;
      if (progress >= 1) {
        ripple.active = false;
        rippleOuter?.setAttribute('opacity', '0');
        rippleInner?.setAttribute('opacity', '0');
      } else {
        const alpha = ((1 - progress) ** 1.4) * 0.72;
        if (rippleOuter) {
          rippleOuter.setAttribute('cx', ripple.cx.toFixed(1));
          rippleOuter.setAttribute('cy', ripple.cy.toFixed(1));
          rippleOuter.setAttribute('r', ripple.r.toFixed(1));
          rippleOuter.setAttribute('opacity', alpha.toFixed(3));
        }
        if (rippleInner) {
          rippleInner.setAttribute('cx', ripple.cx.toFixed(1));
          rippleInner.setAttribute('cy', ripple.cy.toFixed(1));
          rippleInner.setAttribute('r', Math.max(2, ripple.r * 0.62).toFixed(1));
          rippleInner.setAttribute('opacity', (alpha * 0.55).toFixed(3));
        }
      }
    }

    let anySpringActive = false;
    const candidates: Array<{ color: string; dist: number; nx: number; ny: number }> = [];

    for (const node of TOPOLOGY_NODES) {
      const s = springs.get(node.id)!;
      const pX = node.layer === 'front' ? -18 : -9;
      const pY = node.layer === 'front' ? -12 : -6;
      const vx = curSvgX - curPx * pX - node.x;
      const vy = curSvgY - curPy * pY - node.y;
      const dist = Math.hypot(vx, vy);

      let targetDx = 0;
      let targetDy = 0;
      let targetScale = 1;
      let targetEnergy = 0;

      if (curActive > 0.01 && dist < MAGNET_RADIUS) {
        const proximity = 1 - dist / MAGNET_RADIUS;
        const pull = proximity * proximity * MAX_PULL * curActive;
        if (dist > 0.5) {
          targetDx = (vx / dist) * pull;
          targetDy = (vy / dist) * pull;
        }
        targetScale = 1 + proximity * 0.24 * curActive;
        targetEnergy = proximity * curActive;
      }

      if (ripple.active) {
        const waveDist = Math.hypot(node.x - ripple.cx, node.y - ripple.cy);
        const band = Math.abs(waveDist - ripple.r);
        if (band < 70) {
          const waveStrength = (1 - band / 70) * (1 - ripple.r / RIPPLE_MAX_R);
          targetEnergy = Math.max(targetEnergy, waveStrength);
          targetScale = Math.max(targetScale, 1 + waveStrength * 0.2);
        }
      }

      s.dx += (targetDx - s.dx) * 0.2;
      s.dy += (targetDy - s.dy) * 0.2;
      s.scale += (targetScale - s.scale) * 0.2;
      s.energy += (targetEnergy - s.energy) * 0.2;

      const moving =
        Math.abs(s.dx) > 0.05 ||
        Math.abs(s.dy) > 0.05 ||
        Math.abs(s.scale - 1) > 0.002 ||
        s.energy > 0.005;

      if (moving) {
        anySpringActive = true;
      } else {
        s.dx = 0;
        s.dy = 0;
        s.scale = 1;
        s.energy = 0;
      }

      const el = nodeEls.get(node.id);
      if (el) {
        const x = node.x + s.dx;
        const y = node.y + s.dy;
        el.setAttribute(
          'transform',
          s.scale > 1.002
            ? `translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${s.scale.toFixed(3)})`
            : `translate(${x.toFixed(1)},${y.toFixed(1)})`,
        );
        el.style.setProperty('--node-energy', s.energy.toFixed(3));
      }

      if (curActive > 0.01 && dist < TETHER_RADIUS) {
        const worldX = node.x + s.dx + curPx * pX;
        const worldY = node.y + s.dy + curPy * pY;
        const worldDist = Math.hypot(curSvgX - worldX, curSvgY - worldY);
        if (worldDist < TETHER_RADIUS) {
          candidates.push({ color: TOPOLOGY_KIND_COLOR[node.kind], dist: worldDist, nx: worldX, ny: worldY });
        }
      }
    }

    for (const edge of TOPOLOGY_EDGES) {
      const edgeEl = edgeEls.get(edge.id);
      if (!edgeEl) continue;
      const energy = Math.max(springs.get(edge.from)?.energy ?? 0, springs.get(edge.to)?.energy ?? 0);
      edgeEl.style.setProperty('--edge-energy', energy.toFixed(3));
    }

    candidates.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < AMBIENT_MAX_TETHERS; i += 1) {
      const lineEl = tetherEls[i];
      if (!lineEl) continue;
      const hit = candidates[i];
      if (hit && curActive > 0.01) {
        const alpha = curActive * ((1 - hit.dist / TETHER_RADIUS) ** 1.5) * 0.78;
        lineEl.setAttribute('x1', curSvgX.toFixed(1));
        lineEl.setAttribute('y1', curSvgY.toFixed(1));
        lineEl.setAttribute('x2', hit.nx.toFixed(1));
        lineEl.setAttribute('y2', hit.ny.toFixed(1));
        lineEl.setAttribute('stroke', hit.color);
        lineEl.setAttribute('opacity', alpha.toFixed(3));
      } else {
        lineEl.setAttribute('opacity', '0');
      }
    }

    if (reticle) {
      if (curActive > 0.01) {
        reticle.setAttribute('transform', `translate(${curSvgX.toFixed(1)},${curSvgY.toFixed(1)})`);
        reticle.setAttribute('opacity', (curActive * 0.75).toFixed(3));
      } else {
        reticle.setAttribute('opacity', '0');
      }
    }

    const pointerSettled =
      Math.abs(targetPx - curPx) < 0.002 &&
      Math.abs(targetPy - curPy) < 0.002 &&
      Math.abs(targetSvgX - curSvgX) < 0.25 &&
      Math.abs(targetSvgY - curSvgY) < 0.25 &&
      Math.abs(targetActive - curActive) < 0.004;

    if (!pointerSettled || anySpringActive || ripple.active) {
      rafId = requestAnimationFrame(step);
    }
  };

  const schedule = () => {
    if (!rafId) {
      rafId = requestAnimationFrame(step);
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || reducedMotion.matches) {
      return;
    }
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    targetPx = Math.max(-1, Math.min(1, (event.clientX / w - 0.5) * 2));
    targetPy = Math.max(-1, Math.min(1, (event.clientY / h - 0.5) * 2));
    root.style.setProperty('--cursor-x', `${event.clientX.toFixed(1)}px`);
    root.style.setProperty('--cursor-y', `${event.clientY.toFixed(1)}px`);

    const svgPt = toSvgCoords(event.clientX, event.clientY);
    if (curActive < 0.02) {
      curSvgX = svgPt.x;
      curSvgY = svgPt.y;
    }
    targetSvgX = svgPt.x;
    targetSvgY = svgPt.y;
    targetActive = 1;
    schedule();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || reducedMotion.matches) {
      return;
    }
    if ((event.target as Element | null)?.closest('.signin-panel')) {
      return;
    }
    const svgPt = toSvgCoords(event.clientX, event.clientY);
    ripple.cx = svgPt.x;
    ripple.cy = svgPt.y;
    ripple.r = 8;
    ripple.active = true;
    schedule();
  };

  const onPointerLeave = () => {
    targetPx = 0;
    targetPy = 0;
    targetActive = 0;
    schedule();
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  document.addEventListener('mouseleave', onPointerLeave);

  return () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('mouseleave', onPointerLeave);
    if (rafId) {
      cancelAnimationFrame(rafId);
    }
  };
}
