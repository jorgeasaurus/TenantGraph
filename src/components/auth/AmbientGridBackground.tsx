import { useEffect, useRef, type RefObject } from 'react';
import {
  AMBIENT_MAX_TETHERS,
  AMBIENT_SVG_H,
  AMBIENT_SVG_W,
  attachAmbientCursorController,
} from './ambientCursorController';
import {
  edgePathD,
  pillAnchorPath,
  TOPOLOGY_EDGES,
  TOPOLOGY_KIND_COLOR,
  TOPOLOGY_NODES,
  TOPOLOGY_PILLS,
  type TopologyNode,
} from './ambientTopologyData';

function NodeGlyph({ kind, r }: { kind: TopologyNode['kind']; r: number }) {
  const s = r * 0.42;
  switch (kind) {
    case 'user':
      return (
        <g className="ambient-node-glyph">
          <circle cx={0} cy={-s * 0.45} r={s * 0.48} />
          <path d={`M${-s * 0.85} ${s * 0.88} A${s * 0.9} ${s * 0.72} 0 0 1 ${s * 0.85} ${s * 0.88}`} />
        </g>
      );
    case 'device':
      return (
        <g className="ambient-node-glyph">
          <rect x={-s * 0.88} y={-s * 0.62} width={s * 1.76} height={s * 1.15} rx={1.2} />
          <line x1={-s * 0.45} y1={s * 0.88} x2={s * 0.45} y2={s * 0.88} />
        </g>
      );
    case 'group':
      return (
        <g className="ambient-node-glyph">
          <circle cx={-s * 0.32} cy={-s * 0.35} r={s * 0.36} />
          <circle cx={s * 0.42} cy={-s * 0.25} r={s * 0.3} />
          <path d={`M${-s * 0.95} ${s * 0.78} A${s * 0.75} ${s * 0.6} 0 0 1 ${s * 0.32} ${s * 0.78}`} />
        </g>
      );
    case 'app':
      return (
        <g className="ambient-node-glyph">
          <rect x={-s * 0.75} y={-s * 0.75} width={s * 0.62} height={s * 0.62} rx={1} />
          <rect x={s * 0.13} y={-s * 0.75} width={s * 0.62} height={s * 0.62} rx={1} />
          <rect x={-s * 0.75} y={s * 0.13} width={s * 0.62} height={s * 0.62} rx={1} />
          <rect x={s * 0.13} y={s * 0.13} width={s * 0.62} height={s * 0.62} rx={1} />
        </g>
      );
    case 'policy':
      return (
        <g className="ambient-node-glyph">
          <path d={`M0 ${-s * 0.92} L${s * 0.78} ${-s * 0.52} V${s * 0.12} C${s * 0.78} ${s * 0.62} ${s * 0.38} ${s * 0.88} 0 ${s} C${-s * 0.38} ${s * 0.88} ${-s * 0.78} ${s * 0.62} ${-s * 0.78} ${s * 0.12} V${-s * 0.52} Z`} />
        </g>
      );
    case 'ca':
      return (
        <g className="ambient-node-glyph">
          <path d={`M0 ${-s * 0.9} L${s * 0.76} ${-s * 0.48} V${s * 0.1} C${s * 0.76} ${s * 0.58} ${s * 0.36} ${s * 0.84} 0 ${s * 0.96} C${-s * 0.36} ${s * 0.84} ${-s * 0.76} ${s * 0.58} ${-s * 0.76} ${s * 0.1} V${-s * 0.48} Z`} />
          <line x1={0} y1={-s * 0.32} x2={0} y2={s * 0.14} />
          <circle cx={0} cy={s * 0.44} r={0.9} fill="currentColor" stroke="none" />
        </g>
      );
  }
}

function TopologyLayer({
  edgeEls,
  layer,
  nodeEls,
}: {
  edgeEls: RefObject<Map<string, SVGPathElement>>;
  layer: 'back' | 'front';
  nodeEls: RefObject<Map<string, SVGGElement>>;
}) {
  const edges = TOPOLOGY_EDGES.filter((edge) => edge.layer === layer);
  const nodes = TOPOLOGY_NODES.filter((node) => node.layer === layer);
  const pills = TOPOLOGY_PILLS.filter((pill) => pill.layer === layer);

  return (
    <g className={`ambient-parallax-${layer}`}>
      <g className="ambient-edges-group">
        {edges.map((edge) => {
          const d = edgePathD(edge);
          return (
            <g key={edge.id}>
              <path
                ref={(el) => {
                  if (el) edgeEls.current.set(edge.id, el);
                  else edgeEls.current.delete(edge.id);
                }}
                d={d}
                className={`ambient-edge ambient-edge-${edge.tone}${edge.dashed ? ' ambient-edge-dashed' : ''}`}
              />
              {edge.flow && (
                <path
                  d={d}
                  pathLength={100}
                  className={`ambient-flow ambient-flow-${edge.tone}`}
                  style={{
                    animationDelay: edge.flowDelay ?? '0s',
                    animationDuration: edge.flowDuration ?? '8s',
                  }}
                />
              )}
            </g>
          );
        })}
        {pills.map((pill) => (
          <path
            key={`${pill.id}-link`}
            d={pillAnchorPath(pill)}
            className="ambient-edge-agg"
            style={{ color: TOPOLOGY_KIND_COLOR[pill.kind] }}
          />
        ))}
      </g>

      <g className="ambient-nodes-group">
        {nodes.map((node) => {
          const color = TOPOLOGY_KIND_COLOR[node.kind];
          return (
            <g
              key={node.id}
              ref={(el) => {
                if (el) nodeEls.current.set(node.id, el);
                else nodeEls.current.delete(node.id);
              }}
              data-ambient-node={node.id}
              transform={`translate(${node.x},${node.y})`}
              className={`ambient-node${node.hub ? ' ambient-node-hub' : ''}${node.hollowDashed ? ' ambient-node-hollow' : ''}`}
              style={{ color }}
            >
              {node.hub && (
                <circle
                  r={node.r + 5}
                  className="ambient-radar-ring"
                  style={{ animationDelay: node.pulseDelay ?? '0s' }}
                />
              )}
              <circle r={node.r + 9} className="ambient-node-aura" />
              <circle r={node.r} className="ambient-node-body" />
              {node.r >= 11 ? (
                <NodeGlyph kind={node.kind} r={node.r} />
              ) : (
                <circle r={Math.max(2.2, node.r * 0.28)} className="ambient-node-core" />
              )}
              {node.label && (
                <text
                  y={node.labelDy ?? node.r + 14}
                  className="ambient-node-label"
                  textAnchor={node.labelAlign === 'left' ? 'start' : node.labelAlign === 'right' ? 'end' : 'middle'}
                >
                  {node.label}
                </text>
              )}
            </g>
          );
        })}

        {pills.map((pill) => {
          const color = TOPOLOGY_KIND_COLOR[pill.kind];
          return (
            <g
              key={pill.id}
              transform={`translate(${pill.x},${pill.y})`}
              className="ambient-agg-pill"
              style={{ color }}
            >
              <rect x={-pill.width / 2} y={-11} width={pill.width} height={22} rx={3} className="ambient-agg-body" />
              <text dy="0.34em" className="ambient-agg-text">
                {pill.text}
              </text>
            </g>
          );
        })}
      </g>
    </g>
  );
}

export function AmbientGridBackground() {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const nodeElsRef = useRef(new Map<string, SVGGElement>());
  const edgeElsRef = useRef(new Map<string, SVGPathElement>());
  const tetherElsRef = useRef<(SVGLineElement | null)[]>([]);
  const reticleRef = useRef<SVGGElement>(null);
  const rippleOuterRef = useRef<SVGCircleElement>(null);
  const rippleInnerRef = useRef<SVGCircleElement>(null);

  useEffect(() => {
    if (!rootRef.current || !svgRef.current) {
      return undefined;
    }
    return attachAmbientCursorController({
      edgeEls: edgeElsRef.current,
      nodeEls: nodeElsRef.current,
      reticle: reticleRef.current,
      rippleInner: rippleInnerRef.current,
      rippleOuter: rippleOuterRef.current,
      root: rootRef.current,
      svg: svgRef.current,
      tetherEls: tetherElsRef.current,
    });
  }, []);

  return (
    <div aria-hidden="true" className="network-background css-ambient-topology" ref={rootRef}>
      <div className="ambient-grid-layer" />
      <div className="ambient-grid-highlight" />
      <div className="ambient-glow-primary" />
      <div className="ambient-glow-secondary" />
      <div className="ambient-glow-accent" />
      <div className="ambient-cursor-spotlight" />
      <svg
        ref={svgRef}
        className="ambient-topology-svg"
        viewBox={`0 0 ${AMBIENT_SVG_W} ${AMBIENT_SVG_H}`}
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <defs>
          <radialGradient id="ambient-center-halo" cx="50%" cy="50%" r="42%">
            <stop offset="0%" stopColor="#03060f" stopOpacity="0.68" />
            <stop offset="56%" stopColor="#03060f" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#03060f" stopOpacity="0" />
          </radialGradient>
        </defs>

        <TopologyLayer layer="back" nodeEls={nodeElsRef} edgeEls={edgeElsRef} />
        <TopologyLayer layer="front" nodeEls={nodeElsRef} edgeEls={edgeElsRef} />

        <g className="ambient-cursor-tethers">
          {Array.from({ length: AMBIENT_MAX_TETHERS }, (_, index) => (
            <line
              key={index}
              ref={(el) => {
                tetherElsRef.current[index] = el;
              }}
              data-tether={index}
              className="ambient-tether-line"
              opacity={0}
            />
          ))}
          <g ref={reticleRef} className="ambient-cursor-reticle" opacity={0}>
            <circle r={8} className="ambient-reticle-ring" />
            <circle r={2.2} className="ambient-reticle-dot" />
          </g>
        </g>

        <g className="ambient-click-ripples">
          <circle ref={rippleOuterRef} className="ambient-click-ripple" r={0} opacity={0} />
          <circle ref={rippleInnerRef} className="ambient-click-ripple ambient-click-ripple-inner" r={0} opacity={0} />
        </g>

        <ellipse cx="720" cy="450" rx="340" ry="270" fill="url(#ambient-center-halo)" />
      </svg>
    </div>
  );
}
