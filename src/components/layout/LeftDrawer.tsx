import { useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Clipboard,
  Code2,
  Filter,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  relationshipTypeLabels,
  tenantRelationshipTypes,
  type TenantNodeType,
  type TenantRelationshipType,
} from '../../models/tenantGraph';
import { recentChangeWindowDays, type AdminFinding, type AdminImpactAnalysis } from '../../utils/adminInsights';
import { nodeColors } from '../../utils/graphUtils';
import type { ReadableClusterSummary } from '../../utils/readableGraph';
import { sidebarTypeSections } from '../../utils/graphZones';
import { nodeTypeLabels } from '../../utils/typePresentation';
import type { LeftDrawerTab, QuickLensId, WorkspaceViewMode } from './workspaceReducer';

const defaultVisibleFindings = 8;

type LeftDrawerProps = {
  activeLens: QuickLensId;
  activeTab: LeftDrawerTab;
  clusterSummaries: ReadableClusterSummary[];
  depth: number;
  focusDepth: number;
  permissionError?: string;
  relationshipFilter: Record<string, boolean>;
  tenantHygiene: AdminImpactAnalysis;
  typeFilter: Record<string, boolean>;
  viewMode: WorkspaceViewMode;
  warnings: string[];
  onApplyLens: (lens: QuickLensId) => void;
  onClose: () => void;
  onCopyTenantEvidence: () => void;
  onCopyTenantEvidenceJson?: () => void;
  onResetFilters: () => void;
  onSelectCluster: (zoneId: string) => void;
  onSelectFindingNode: (nodeId: string) => void;
  onSetDepth: (depth: number) => void;
  onSetFocusDepth: (focusDepth: number) => void;
  onSetViewMode: (mode: WorkspaceViewMode) => void;
  onSwitchTab: (tab: Exclude<LeftDrawerTab, null>) => void;
  onToggleRelationship: (type: TenantRelationshipType) => void;
  onToggleType: (type: TenantNodeType) => void;
};

export function LeftDrawer({
  activeLens,
  activeTab,
  clusterSummaries,
  depth,
  focusDepth,
  permissionError,
  relationshipFilter,
  tenantHygiene,
  typeFilter,
  viewMode,
  warnings,
  onApplyLens,
  onClose,
  onCopyTenantEvidence,
  onCopyTenantEvidenceJson,
  onResetFilters,
  onSelectCluster,
  onSelectFindingNode,
  onSetDepth,
  onSetFocusDepth,
  onSetViewMode,
  onSwitchTab,
  onToggleRelationship,
  onToggleType,
}: LeftDrawerProps) {
  const [showAllFindings, setShowAllFindings] = useState(false);

  if (!activeTab) {
    return null;
  }

  const totalFindings = tenantHygiene.findings.length;
  const displayedFindings = showAllFindings
    ? tenantHygiene.findings
    : tenantHygiene.findings.slice(0, defaultVisibleFindings);

  return (
    <aside className="left-drawer" aria-label={activeTab === 'hygiene' ? 'Tenant hygiene' : 'Filters and layers'}>
      <div className="drawer-header">
        <div className="drawer-tabs" role="tablist" aria-label="Workspace panels">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'hygiene'}
            className={activeTab === 'hygiene' ? 'active' : ''}
            onClick={() => onSwitchTab('hygiene')}
          >
            <ShieldCheck size={15} aria-hidden="true" />
            Hygiene ({totalFindings})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'filters'}
            className={activeTab === 'filters' ? 'active' : ''}
            onClick={() => onSwitchTab('filters')}
          >
            <Filter size={15} aria-hidden="true" />
            Filters
          </button>
        </div>
        <button type="button" className="icon-button" aria-label="Close panel" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="drawer-body">
        <section className="drawer-card mobile-view-mode-card" aria-label="Workspace view mode">
          <h2>View mode</h2>
          <div className="mobile-view-mode-group" role="group" aria-label="Workspace view mode">
            <button
              type="button"
              aria-pressed={viewMode === 'topology'}
              className={`lens-chip ${viewMode === 'topology' ? 'active' : ''}`}
              onClick={() => onSetViewMode('topology')}
            >
              Topology
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'flow'}
              className={`lens-chip ${viewMode === 'flow' ? 'active' : ''}`}
              onClick={() => onSetViewMode('flow')}
            >
              Flow
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'hygiene'}
              className={`lens-chip ${viewMode === 'hygiene' ? 'active' : ''}`}
              onClick={() => onSetViewMode('hygiene')}
            >
              Hygiene
            </button>
          </div>
        </section>
        {activeTab === 'hygiene' ? (
          <div className="hygiene-drawer-content">
            {(permissionError || warnings.length > 0) && (
              <section className="drawer-card warning-card" aria-label="Data confidence">
                <h2>
                  <ShieldAlert size={15} aria-hidden="true" />
                  Data confidence
                </h2>
                <p>
                  {permissionError
                    ? `Missing permission: ${permissionError}`
                    : `${warnings.length} Microsoft Graph warning${warnings.length === 1 ? '' : 's'} reported.`}
                </p>
                {warnings.slice(-3).map((warning) => (
                  <small key={warning} className="warning-line">
                    <AlertTriangle size={12} aria-hidden="true" />
                    {warning}
                  </small>
                ))}
              </section>
            )}

            <section className="drawer-card admin-impact-panel" aria-label="Tenant hygiene summary">
              <h2>Tenant posture</h2>
              <div className="severity-strip" aria-label="Tenant severity signal counts">
                <span className="severity-pill critical">
                  <strong>{tenantHygiene.severityCounts.critical}</strong> critical
                </span>
                <span className="severity-pill warning">
                  <strong>{tenantHygiene.severityCounts.warning}</strong> warning
                </span>
                <span className="severity-pill info">
                  <strong>{tenantHygiene.severityCounts.info}</strong> info
                </span>
              </div>
              <p>{tenantHygiene.summary}</p>
              <div className="blast-radius-grid" aria-label="Loaded tenant scope">
                <MetricCell label="users" value={tenantHygiene.blastRadius.users} />
                <MetricCell label="devices" value={tenantHygiene.blastRadius.devices} />
                <MetricCell label="groups" value={tenantHygiene.blastRadius.groups} />
                <MetricCell label="apps" value={tenantHygiene.blastRadius.apps} />
                <MetricCell label="policies" value={tenantHygiene.blastRadius.policies} />
                <MetricCell label="filters" value={tenantHygiene.blastRadius.filters} />
                <MetricCell label="scope tags" value={tenantHygiene.blastRadius.scopeTags} />
              </div>
              <div className="admin-action-row evidence-copy-row">
                <button
                  type="button"
                  className="secondary-action compact-action"
                  onClick={onCopyTenantEvidence}
                >
                  <Clipboard size={15} aria-hidden="true" />
                  Copy Evidence
                </button>
                {onCopyTenantEvidenceJson && (
                  <button
                    type="button"
                    className="secondary-action compact-action json-copy-btn"
                    aria-label="Copy tenant hygiene evidence as JSON"
                    onClick={onCopyTenantEvidenceJson}
                  >
                    <Code2 size={15} aria-hidden="true" />
                    Copy JSON
                  </button>
                )}
              </div>
            </section>

            <section className="drawer-card" aria-label="Clickable review signals">
              <div className="drawer-card-row">
                <h2>Review signals</h2>
                {totalFindings > defaultVisibleFindings && (
                  <span className="finding-count-caption">
                    Showing {displayedFindings.length} of {totalFindings}
                  </span>
                )}
              </div>
              <FindingButtonList
                findings={displayedFindings}
                emptyText="No hygiene signals in the loaded graph."
                onSelectNode={onSelectFindingNode}
              />
              {totalFindings > defaultVisibleFindings && (
                <button
                  type="button"
                  className="load-more-button"
                  onClick={() => setShowAllFindings((current) => !current)}
                >
                  {showAllFindings ? 'Show fewer' : `Show all ${totalFindings}`}
                </button>
              )}
            </section>

            <section className="drawer-card" aria-label="Recent changes">
              <h2>Recent changes ({recentChangeWindowDays}d)</h2>
              <FindingButtonList
                findings={tenantHygiene.recentChanges}
                emptyText="No recent change signals in the loaded graph."
                onSelectNode={onSelectFindingNode}
              />
            </section>
          </div>
        ) : (
          <div className="filters-drawer-content">
            <section className="drawer-card" aria-label="Quick investigation lenses">
              <div className="drawer-card-row">
                <h2>Quick lenses</h2>
                <button type="button" className="text-button" onClick={onResetFilters}>
                  <RotateCcw size={13} aria-hidden="true" />
                  Reset
                </button>
              </div>
              <div className="lens-chip-grid">
                <LensButton active={activeLens === 'all'} label="All objects" onClick={() => onApplyLens('all')} />
                <LensButton
                  active={activeLens === 'blockedCa'}
                  label="Blocked CA"
                  onClick={() => onApplyLens('blockedCa')}
                />
                <LensButton
                  active={activeLens === 'broadTargets'}
                  label="Broad targets"
                  onClick={() => onApplyLens('broadTargets')}
                />
                <LensButton
                  active={activeLens === 'noncompliant'}
                  label="Noncompliant"
                  onClick={() => onApplyLens('noncompliant')}
                />
              </div>
            </section>

            <section className="drawer-card" aria-label="Focus and expansion depth">
              <h2>Graph scope</h2>
              <div className="scope-controls">
                <label>
                  Focus neighborhood
                  <select
                    aria-label="Focus depth"
                    value={focusDepth}
                    onChange={(event) => onSetFocusDepth(Number(event.target.value))}
                  >
                    <option value={0}>Off (full view)</option>
                    <option value={1}>Direct (1-hop)</option>
                    <option value={2}>Two-hop</option>
                  </select>
                </label>
                <label>
                  Expansion depth
                  <select
                    aria-label="Relationship depth"
                    value={depth}
                    onChange={(event) => onSetDepth(Number(event.target.value))}
                  >
                    <option value={1}>1 hop</option>
                    <option value={2}>2 hops</option>
                    <option value={3}>3 hops</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="drawer-card" aria-label="Focus by cluster">
              <h2>Focus cluster</h2>
              <div className="cluster-pill-grid">
                {clusterSummaries.map((cluster) => (
                  <button
                    key={cluster.id}
                    type="button"
                    className={`cluster-pill tone-${cluster.tone}`}
                    onClick={() => onSelectCluster(cluster.id)}
                  >
                    <span>{cluster.label}</span>
                    <strong>{cluster.count}</strong>
                  </button>
                ))}
              </div>
            </section>

            <section className="drawer-card" data-guide="object-types" aria-label="Object type filters">
              <h2>Object types</h2>
              <div className="check-grid">
                {sidebarTypeSections.map((section) => (
                  <details key={section.id} className="type-filter-section">
                    <summary>
                      <span>{section.label}</span>
                      <small>{section.nodeTypes.filter((type) => typeFilter[type]).length} on</small>
                    </summary>
                    <div className="type-filter-options">
                      {section.nodeTypes.map((type) => {
                        const enabled = Boolean(typeFilter[type]);
                        return (
                          <button
                            key={type}
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            className={`toggle-pill-row ${enabled ? 'active' : ''}`}
                            onClick={() => onToggleType(type)}
                          >
                            <span className="toggle-pill-label">
                              <span
                                className="node-dot"
                                style={{ background: nodeColors[type], color: nodeColors[type] }}
                              />
                              {nodeTypeLabels[type]}
                            </span>
                            <span className="toggle-pill-state">{enabled ? 'On' : 'Off'}</span>
                          </button>
                        );
                      })}
                    </div>
                  </details>
                ))}
              </div>
            </section>

            <section className="drawer-card" data-guide="relationships" aria-label="Relationship type filters">
              <h2>Relationships</h2>
              <div className="toggle-pill-list">
                {tenantRelationshipTypes.map((type) => {
                  const enabled = Boolean(relationshipFilter[type]);
                  return (
                    <button
                      key={type}
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      className={`toggle-pill-row ${enabled ? 'active' : ''}`}
                      onClick={() => onToggleRelationship(type)}
                    >
                      <span>{relationshipTypeLabels[type]}</span>
                      <span className="toggle-pill-state">{enabled ? 'On' : 'Off'}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}

function MetricCell({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function LensButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`lens-chip ${active ? 'active' : ''}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function FindingButtonList({
  emptyText,
  findings,
  onSelectNode,
}: {
  emptyText: string;
  findings: AdminFinding[];
  onSelectNode: (nodeId: string) => void;
}) {
  if (findings.length === 0) {
    return <p className="muted">{emptyText}</p>;
  }

  return (
    <div className="finding-button-list">
      {findings.map((finding) =>
        finding.nodeId ? (
          <button
            key={finding.id}
            type="button"
            className={`admin-finding clickable ${finding.severity}`}
            onClick={() => onSelectNode(finding.nodeId!)}
          >
            <TriangleAlert size={14} aria-hidden="true" />
            <span>
              <strong>{finding.title}</strong>
              <small>{finding.detail}</small>
            </span>
            <ChevronRight size={14} className="finding-chevron" aria-hidden="true" />
          </button>
        ) : (
          <div key={finding.id} className={`admin-finding ${finding.severity}`}>
            <TriangleAlert size={14} aria-hidden="true" />
            <span>
              <strong>{finding.title}</strong>
              <small>{finding.detail}</small>
            </span>
          </div>
        ),
      )}
    </div>
  );
}
