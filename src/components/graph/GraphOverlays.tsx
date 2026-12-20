import {
  AppWindow,
  Cloud,
  FileCheck2,
  Filter,
  Info,
  Maximize2,
  Monitor,
  Network,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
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
  edgeCount: number;
  hygieneCriticalCount: number;
  hygieneWarningCount: number;
  leftStackTop?: ReactNode;
  legendOpen: boolean;
  loading: boolean;
  nodeCount: number;
  totalNodeCount: number;
  onFitGraph: () => void;
  onOpenHygiene: () => void;
  onResetFilters: () => void;
  onResetGraph: () => void;
  onResetView: () => void;
  onToggleLegend: () => void;
};

const legendItems = [
  { label: 'Windows', color: '#3fd1ff', icon: Monitor },
  { label: 'iOS', color: '#38bdf8', icon: Smartphone },
  legendItem('user', Users),
  legendItem('directoryRole', ShieldCheck, 'Roles'),
  legendItem('app', AppWindow),
  legendItem('cloudApp', Cloud),
  { label: graphZoneDefinitions.policies.label, color: graphZoneDefinitions.policies.color, icon: FileCheck2 },
  legendItem('assignmentFilter', Filter, 'Filters'),
  legendItem('scopeTag', Tag),
  legendItem('group', Network),
  legendItem('conditionalAccessPolicy', ShieldAlert, 'CA Policies'),
];

function legendItem(type: TenantNodeType, icon: typeof Users, label = tenantTypePresentation[type].label) {
  return { label, color: nodeColors[type], icon };
}

export function GraphOverlays({
  activeFilterCount,
  edgeCount,
  hygieneCriticalCount,
  hygieneWarningCount,
  leftStackTop,
  legendOpen,
  loading,
  nodeCount,
  totalNodeCount,
  onFitGraph,
  onOpenHygiene,
  onResetFilters,
  onResetGraph,
  onResetView,
  onToggleLegend,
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
          <button type="button" title="Fit graph" aria-label="Fit graph" onClick={onFitGraph}>
            <Maximize2 size={15} aria-hidden="true" />
            <span className="mini-control-label">Fit</span>
          </button>
          <button type="button" title="Reset view" aria-label="Reset view" onClick={onResetView}>
            <RotateCcw size={15} aria-hidden="true" />
            <span className="mini-control-label">Reset View</span>
          </button>
          <button
            type="button"
            title="Reset to signed-in user"
            aria-label="Reset graph to signed-in user"
            onClick={onResetGraph}
            disabled={loading}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span className="mini-control-label">Reset Graph</span>
          </button>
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
    <div className="graph-legend" aria-label="Graph legend">
      {legendItems.map(({ label, color, icon: Icon }) => (
        <span key={label}>
          <Icon size={14} style={{ color }} aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}
