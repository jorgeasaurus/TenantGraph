import {
  AppWindow,
  Cloud,
  Crosshair,
  FileCheck2,
  Filter,
  GitBranch,
  Layers,
  Monitor,
  Network,
  Orbit,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tag,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { TenantNodeType } from '../../models/tenantGraph';
import { graphZoneDefinitions, nodeColors, tenantTypePresentation } from '../../utils/typePresentation';
import type { GraphLayoutMode, ResolvedGraphLayoutMode } from './graphLayout';

type GraphOverlaysProps = {
  canCenterSelected?: boolean;
  layoutMode?: GraphLayoutMode;
  leftStackTop?: ReactNode;
  resolvedLayoutMode?: ResolvedGraphLayoutMode;
  tilt25D?: boolean;
  onCenterSelected?: () => void;
  onLayoutModeChange?: (mode: GraphLayoutMode) => void;
  onToggleTilt25D?: () => void;
};

const legendItems = [
  { label: 'Windows', color: '#3fd1ff', icon: Monitor },
  { label: 'iOS', color: '#38bdf8', icon: Smartphone },
  legendItem('user', Users),
  legendItem('directoryRole', ShieldCheck, 'Roles'),
  legendItem('app', AppWindow),
  legendItem('cloudApp', Cloud),
  { label: graphZoneDefinitions.policies.label, color: graphZoneDefinitions.policies.color, icon: FileCheck2 },
  legendItem('conditionalAccessPolicy', ShieldAlert, 'CA Policy'),
  legendItem('assignmentFilter', Filter, 'Filters'),
  legendItem('scopeTag', Tag),
  legendItem('group', Network),
];

const edgeLegendItems = [
  { color: '#fb923c', dash: 'solid', glyph: '→', label: 'Include target' },
  { color: '#f43f5e', dash: 'short-dash', glyph: '⊘', label: 'Exclude target' },
  { color: '#e879f9', dash: 'dot-dash', glyph: '+', label: 'Filter include' },
  { color: '#f472b6', dash: 'dotted', glyph: '−', label: 'Filter exclude' },
  { color: '#ef4444', dash: 'heavy-solid', glyph: '✕', label: 'CA blocked' },
  { color: '#f59e0b', dash: 'short-dash', glyph: '◆', label: 'CA report-only' },
  { color: '#10b981', dash: 'solid', glyph: '✓', label: 'CA granted' },
  { color: '#fbbf24', dash: 'double-rail', glyph: '⇒', label: 'Primary user' },
] as const;

function legendItem(type: TenantNodeType, icon: typeof Users, label = tenantTypePresentation[type].label) {
  return { label, color: nodeColors[type], icon };
}

export function GraphOverlays({
  canCenterSelected = false,
  layoutMode = 'auto',
  leftStackTop,
  resolvedLayoutMode = 'hopRing',
  tilt25D = false,
  onCenterSelected,
  onLayoutModeChange,
  onToggleTilt25D,
}: GraphOverlaysProps) {
  return (
    <>
      {onLayoutModeChange && (
        <div className="graph-layout-controls" role="toolbar" aria-label="Graph layout and projection controls">
          <button
            type="button"
            aria-pressed={layoutMode === 'auto'}
            className={layoutMode === 'auto' ? 'active' : undefined}
            title={`Auto layout (active: ${resolvedLayoutMode === 'causalFlow' ? 'Causal Flow' : 'Hop Rings'})`}
            onClick={() => onLayoutModeChange('auto')}
          >
            Auto
          </button>
          <button
            type="button"
            aria-pressed={layoutMode === 'hopRing'}
            className={layoutMode === 'hopRing' ? 'active' : undefined}
            title="Hop-ring topology layout"
            onClick={() => onLayoutModeChange('hopRing')}
          >
            <Orbit size={13} />
            Hop Rings
          </button>
          <button
            type="button"
            aria-pressed={layoutMode === 'causalFlow'}
            className={layoutMode === 'causalFlow' ? 'active' : undefined}
            title="Left-to-right causal flow layout"
            onClick={() => onLayoutModeChange('causalFlow')}
          >
            <GitBranch size={13} />
            Causal Flow
          </button>
          {onToggleTilt25D && (
            <button
              type="button"
              aria-pressed={tilt25D}
              className={tilt25D ? 'active' : undefined}
              title="Toggle 2D top-down or 2.5D angled orthographic projection"
              onClick={onToggleTilt25D}
            >
              <Layers size={13} />
              {tilt25D ? '2.5D' : '2D'}
            </button>
          )}
          {canCenterSelected && onCenterSelected && (
            <button
              type="button"
              title="Re-center hop rings on the selected object"
              onClick={onCenterSelected}
            >
              <Crosshair size={13} />
              Anchor
            </button>
          )}
        </div>
      )}
      <div className="graph-left-stack">
        {leftStackTop}
        <GraphLegend />
      </div>
    </>
  );
}

function GraphLegend() {
  return (
    <div className="graph-legend-group" aria-label="Graph legend">
      <div className="graph-legend">
        {legendItems.map(({ label, color, icon: Icon }) => (
          <span key={label}>
            <Icon size={14} style={{ color }} />
            {label}
          </span>
        ))}
      </div>
      <div className="graph-edge-legend" aria-label="Relationship encodings">
        {edgeLegendItems.map((item) => (
          <span key={item.label} className="graph-edge-legend-item">
            <span
              aria-hidden="true"
              className={`edge-swatch edge-swatch-${item.dash}`}
              style={{ color: item.color }}
            />
            <span aria-hidden="true" className="edge-glyph-chip" style={{ color: item.color }}>
              {item.glyph}
            </span>
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}
