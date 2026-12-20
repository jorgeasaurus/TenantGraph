import {
  AppWindow,
  Cloud,
  Crosshair,
  FileCheck2,
  Filter,
  Info,
  Maximize2,
  Minus,
  Monitor,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Smartphone,
  Tag,
  Users,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { TenantNodeType } from '../../models/tenantGraph';
import { graphZoneDefinitions, nodeColors, tenantTypePresentation } from '../../utils/typePresentation';

type GraphOverlaysProps = {
  activeFilterCount: number;
  canCenterSelected?: boolean;
  edgeCount: number;
  hygieneCriticalCount: number;
  hygieneWarningCount: number;
  leftStackTop?: ReactNode;
  legendOpen: boolean;
  loading: boolean;
  nodeCount: number;
  totalNodeCount: number;
  onCenterSelected?: () => void;
  onFitGraph: () => void;
  onOpenHygiene: () => void;
  onRelayout?: () => void;
  onResetFilters: () => void;
  onResetGraph: () => void;
  onResetView: () => void;
  onToggleLegend: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
};

const legendItems = [
  { label: 'Windows', color: '#3fd1ff', icon: Monitor },
  { label: 'iOS / Mobile', color: '#38bdf8', icon: Smartphone },
  legendItem('user', Users),
  legendItem('directoryRole', ShieldCheck, 'Roles'),
  legendItem('app', AppWindow),
  legendItem('cloudApp', Cloud),
  { label: graphZoneDefinitions.policies.label, color: graphZoneDefinitions.policies.color, icon: FileCheck2 },
  legendItem('conditionalAccessPolicy', ShieldAlert, 'CA Policies'),
  legendItem('assignmentFilter', Filter, 'Filters'),
  legendItem('scopeTag', Tag),
  legendItem('group', Network),
];

const edgeLegendItems = [
  { color: '#fb923c', dash: 'solid', label: 'Include target' },
  { color: '#f43f5e', dash: 'short-dash', label: 'Exclude target' },
  { color: '#e879f9', dash: 'dot-dash', label: 'Filter include' },
  { color: '#f472b6', dash: 'dotted', label: 'Filter exclude' },
  { color: '#ef4444', dash: 'heavy-solid', label: 'CA blocked' },
  { color: '#f59e0b', dash: 'short-dash', label: 'CA report-only' },
  { color: '#10b981', dash: 'solid', label: 'CA granted' },
  { color: '#94a3b8', dash: 'dotted', label: 'Deferred batch' },
] as const;

function legendItem(type: TenantNodeType, icon: typeof Users, label = tenantTypePresentation[type].label) {
  return { label, color: nodeColors[type], icon };
}

export function GraphOverlays({
  activeFilterCount,
  canCenterSelected = false,
  edgeCount,
  hygieneCriticalCount,
  hygieneWarningCount,
  leftStackTop,
  legendOpen,
  loading,
  nodeCount,
  totalNodeCount,
  onCenterSelected,
  onFitGraph,
  onOpenHygiene,
  onRelayout,
  onResetFilters,
  onResetGraph,
  onResetView,
  onToggleLegend,
  onZoomIn,
  onZoomOut,
}: GraphOverlaysProps) {
  const alertTotal = hygieneCriticalCount + hygieneWarningCount;

  return (
    <>
      <div className="graph-hud-top-left" aria-label="Graph overview status">
        <div className="hud-stat-pill">
          <strong>{nodeCount}</strong>
          <span>{totalNodeCount > nodeCount ? `/ ${totalNodeCount} objects` : 'objects'}</span>
          <span className="hud-dot" aria-hidden="true">·</span>
          <strong>{edgeCount}</strong>
          <span>links</span>
        </div>

        {alertTotal > 0 && (
          <button
            type="button"
            className={`hud-hygiene-pill ${hygieneCriticalCount > 0 ? 'critical' : 'warning'}`}
            onClick={onOpenHygiene}
          >
            <ShieldAlert size={14} aria-hidden="true" />
            <span>
              {hygieneCriticalCount > 0
                ? `${hygieneCriticalCount} critical · ${hygieneWarningCount} warn`
                : `${hygieneWarningCount} review signal${hygieneWarningCount === 1 ? '' : 's'}`}
            </span>
          </button>
        )}

        {activeFilterCount > 0 && (
          <button
            type="button"
            className="hud-filter-reset-pill"
            onClick={onResetFilters}
            aria-label="Clear active graph filters"
          >
            <span>{activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'} active</span>
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="graph-left-stack">
        {leftStackTop}
        {legendOpen && <GraphLegend />}
        <div className="graph-mini-controls" role="toolbar" aria-label="Canvas camera controls">
          <button type="button" title="Fit graph (F / 0)" aria-label="Fit graph" onClick={onFitGraph}>
            <Maximize2 size={15} aria-hidden="true" />
            <span className="mini-control-label">Fit</span>
          </button>
          {onZoomIn && (
            <button type="button" title="Zoom in (+)" aria-label="Zoom in" onClick={onZoomIn}>
              <Plus size={15} aria-hidden="true" />
            </button>
          )}
          {onZoomOut && (
            <button type="button" title="Zoom out (-)" aria-label="Zoom out" onClick={onZoomOut}>
              <Minus size={15} aria-hidden="true" />
            </button>
          )}
          {onRelayout ? (
            <button
              type="button"
              title="Unpin and re-layout graph"
              aria-label="Re-layout graph"
              onClick={onRelayout}
            >
              <Shuffle size={15} aria-hidden="true" />
              <span className="mini-control-label">Relayout</span>
            </button>
          ) : (
            <button type="button" title="Reset view (R)" aria-label="Reset view" onClick={onResetView}>
              <RotateCcw size={15} aria-hidden="true" />
              <span className="mini-control-label">Reset View</span>
            </button>
          )}
          <button
            type="button"
            title="Reset to signed-in user"
            aria-label="Reset graph to signed-in user"
            onClick={onResetGraph}
            disabled={loading}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span className="mini-control-label">Reset</span>
          </button>
          {canCenterSelected && onCenterSelected && (
            <button
              type="button"
              aria-label="Focus graph on selected object"
              title="Make selected object the focus node"
              onClick={onCenterSelected}
            >
              <Crosshair size={15} aria-hidden="true" />
              <span className="mini-control-label">Focus</span>
            </button>
          )}
          <button
            type="button"
            className={legendOpen ? 'active' : ''}
            aria-expanded={legendOpen}
            aria-label="Toggle graph legend"
            title="Toggle legend (L)"
            onClick={onToggleLegend}
          >
            <Info size={15} aria-hidden="true" />
            <span className="mini-control-label">Legend</span>
          </button>
        </div>
      </div>
    </>
  );
}

function GraphLegend() {
  return (
    <div className="graph-legend-group" aria-label="Graph legend">
      <div className="graph-legend">
        {legendItems.map(({ label, color, icon: Icon }) => (
          <span key={label} className="graph-legend-node-item">
            <span className="legend-node-circle" style={{ color }} aria-hidden="true">
              <Icon size={11} />
            </span>
            {label}
          </span>
        ))}
      </div>
      <div className="graph-state-legend" aria-label="Node state encodings">
        <span className="graph-edge-legend-item">
          <span className="legend-ring legend-ring-focus" aria-hidden="true" />
          Focus object
        </span>
        <span className="graph-edge-legend-item">
          <span className="legend-ring legend-ring-hollow" aria-hidden="true" />
          Report-only / Built-in
        </span>
        <span className="graph-edge-legend-item">
          <span className="legend-ring legend-ring-noncompliant" aria-hidden="true" />
          Noncompliant device
        </span>
        <span className="graph-edge-legend-item">
          <span className="legend-agg-pill" aria-hidden="true">+N</span>
          Expandable batch
        </span>
      </div>
      <div className="graph-edge-legend" aria-label="Relationship encodings">
        {edgeLegendItems.map((item) => (
          <span key={item.label} className="graph-edge-legend-item">
            <span
              aria-hidden="true"
              className={`edge-swatch edge-swatch-${item.dash}`}
              style={{ color: item.color }}
            />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}
