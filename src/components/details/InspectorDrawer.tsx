import {
  Check,
  ChevronRight,
  Clipboard,
  Code2,
  Copy,
  ExternalLink,
  GitBranch,
  Link2,
  PlusCircle,
  SearchX,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GraphClient } from '../../graph/client';
import type { ConditionalAccessPolicyGraphFilter } from '../../graph/signInLogs';
import type { SignInEvent } from '../../models/signInLog';
import type { TenantEdge, TenantGraph, TenantNode, TenantRelationshipType } from '../../models/tenantGraph';
import {
  readEdgeSemanticMetadata,
  recentChangeWindowDays,
  type AdminFinding,
  type AdminImpactAnalysis,
} from '../../utils/adminInsights';
import {
  nodeApiId,
  nodeColors,
  relatedEdges,
  relationshipLabel,
  type ImpactMetric,
  type NodeExpansionState,
} from '../../utils/graphUtils';
import {
  describeReadableRelationship,
  readableObjectType,
  type ReadableNodeSummary,
  type ReadablePathCandidate,
  type ReadablePathResult,
} from '../../utils/readableGraph';
import type { InspectorTab } from '../layout/workspaceReducer';
import { entraUrlForNode, graphQueryForNode, intuneUrlForNode } from './inspectorLinks';
import { SignInInvestigation } from './SignInInvestigation';
import type { SignInInvestigationHandle } from './useSignInInvestigation';

type CopyResult = Promise<boolean> | boolean | void;
type FocusableDomElement = HTMLElement | SVGElement;

function captureActiveFocusable(): FocusableDomElement | null {
  const active = document.activeElement;
  if (
    (active instanceof HTMLElement || active instanceof SVGElement) &&
    typeof active.focus === 'function'
  ) {
    return active;
  }
  return null;
}

type InspectorDrawerProps = {
  activeTab: InspectorTab;
  adminImpact: AdminImpactAnalysis;
  busy: boolean;
  client: GraphClient;
  depth: number;
  edge?: TenantEdge;
  expansion: NodeExpansionState;
  graph: TenantGraph;
  impactMetrics: ImpactMetric[];
  path?: ReadablePathResult;
  pathCandidates: ReadablePathCandidate[];
  pathSourceNode?: TenantNode;
  readableSummary?: ReadableNodeSummary;
  selectedNode?: TenantNode;
  selectedPathTargetId?: string;
  signInInvestigation?: SignInInvestigationHandle;
  onClearPath: () => void;
  onClose: () => void;
  onCopyEvidence: () => CopyResult;
  onCopyEvidenceJson?: () => CopyResult;
  onCopyText: (value: string, label: string) => CopyResult;
  onExpand: () => void;
  onFocusPathStep: (nodeId: string) => void;
  onPathTargetChange: (targetId: string) => void;
  onProjectSignInEvent: (event: SignInEvent, policyFilter: ConditionalAccessPolicyGraphFilter) => void;
  onSelectNode: (nodeId: string) => void;
  onSetDepth: (depth: number) => void;
  onTabChange: (tab: InspectorTab) => void;
};

type RelationshipGroup = {
  edges: TenantEdge[];
  label: string;
  type: TenantRelationshipType;
};

const inspectorTabs: { id: InspectorTab; label: string; shortcut: string }[] = [
  { id: 'overview', label: 'Overview', shortcut: '1' },
  { id: 'relationships', label: 'Links', shortcut: '2' },
  { id: 'path', label: 'Path', shortcut: '3' },
  { id: 'signins', label: 'Sign-ins', shortcut: '4' },
];

const defaultVisibleFindingCount = 8;

export function InspectorDrawer({
  activeTab,
  adminImpact,
  busy,
  client,
  depth,
  edge,
  expansion,
  graph,
  impactMetrics,
  path,
  pathCandidates,
  pathSourceNode,
  readableSummary,
  selectedNode,
  selectedPathTargetId,
  signInInvestigation,
  onClearPath,
  onClose,
  onCopyEvidence,
  onCopyEvidenceJson,
  onCopyText,
  onExpand,
  onFocusPathStep,
  onPathTargetChange,
  onProjectSignInEvent,
  onSelectNode,
  onSetDepth,
  onTabChange,
}: InspectorDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const tabButtonRefs = useRef<Partial<Record<InspectorTab, HTMLButtonElement | null>>>({});
  const previousFocusRef = useRef<FocusableDomElement | null>(null);
  const [relationshipQuery, setRelationshipQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [showAllFindings, setShowAllFindings] = useState(false);
  const [pathFilter, setPathFilter] = useState('');
  const [recentCopyKey, setRecentCopyKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const drawerElement = drawerRef.current;
    previousFocusRef.current = captureActiveFocusable();
    const frame = window.requestAnimationFrame(() => {
      if (!document.querySelector('[role="dialog"][aria-modal="true"]')) {
        closeButtonRef.current?.focus();
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      const previous = previousFocusRef.current;
      const active = document.activeElement;
      const focusInsideOrBody =
        !active ||
        active === document.body ||
        Boolean(drawerElement && drawerElement.contains(active));
      if (focusInsideOrBody && previous?.isConnected && typeof previous.focus === 'function') {
        previous.focus();
      }
      previousFocusRef.current = null;
    };
  }, []);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== undefined) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const source = edge ? graph.nodes.find((node) => node.id === edge.source) : undefined;
  const target = edge ? graph.nodes.find((node) => node.id === edge.target) : undefined;
  const isEdgeView = Boolean(edge);
  const objectNode = isEdgeView ? undefined : selectedNode;
  const relationships = useMemo(
    () => (objectNode ? relatedEdges(graph, objectNode.id) : []),
    [graph, objectNode],
  );
  const readableEdge = edge ? describeReadableRelationship(edge, source, target) : undefined;
  const edgeBadge = edge ? edgeSemanticBadge(edge) : undefined;
  const graphQuery = objectNode ? graphQueryForNode(objectNode) : undefined;
  const intuneUrl = objectNode ? intuneUrlForNode(objectNode) : undefined;
  const entraUrl = objectNode ? entraUrlForNode(objectNode) : undefined;

  const filteredPathCandidates = useMemo(() => {
    const query = pathFilter.trim().toLowerCase();
    if (!query) {
      return pathCandidates;
    }
    return pathCandidates.filter(
      (candidate) =>
        candidate.label.toLowerCase().includes(query) ||
        candidate.objectType.toLowerCase().includes(query),
    );
  }, [pathCandidates, pathFilter]);

  if (!edge && !selectedNode) {
    return null;
  }

  const markCopied = (key: string) => {
    setRecentCopyKey(key);
    if (copyTimerRef.current !== undefined) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setRecentCopyKey(null);
      copyTimerRef.current = undefined;
    }, 1800);
  };

  const triggerCopy = async (key: string, value: string, label: string) => {
    const ok = await onCopyText(value, label);
    if (ok !== false) {
      markCopied(key);
    }
  };

  const triggerEvidenceCopy = async () => {
    const ok = await onCopyEvidence();
    if (ok !== false) {
      markCopied('evidence');
    }
  };

  const triggerEvidenceJsonCopy = async () => {
    const ok = await onCopyEvidenceJson?.();
    if (ok !== false) {
      markCopied('evidence-json');
    }
  };

  const handleTabKeyDown = (event: React.KeyboardEvent, currentIndex: number) => {
    let nextIndex: number | undefined;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % inspectorTabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + inspectorTabs.length) % inspectorTabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = inspectorTabs.length - 1;
    }

    if (nextIndex !== undefined) {
      event.preventDefault();
      const nextTab = inspectorTabs[nextIndex].id;
      onTabChange(nextTab);
      tabButtonRefs.current[nextTab]?.focus();
    }
  };

  const nodeColor = objectNode ? nodeColors[objectNode.type] ?? '#64748b' : '#47a8ff';
  const nodeMetadata = objectNode
    ? Object.entries(objectNode.metadata ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== '')
    : [];
  const edgeMetadata = edge
    ? Object.entries(edge.metadata ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== '')
    : [];

  return (
    <aside
      ref={drawerRef}
      className="relationship-inspector inspector-drawer readable-mode"
      aria-label="Object and relationship inspector"
      data-guide="details"
    >
      <div className="inspector-drawer-top">
        <div className="inspector-heading">
          <div className="inspector-title-wrap">
            <span className="inspector-eyebrow">
              <span className="node-dot" style={{ background: nodeColor, color: nodeColor }} />
              {edge ? 'Relationship' : readableObjectType(objectNode)}
            </span>
            <h2>{edge ? relationshipLabel(edge) : objectNode?.label}</h2>
            {objectNode?.subtitle && !edge && <p className="inspector-subtitle">{objectNode.subtitle}</p>}
            {readableEdge && <p className="relationship-sentence">{readableEdge.sentence}</p>}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button"
            aria-label="Close inspector"
            title="Close inspector (Esc)"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {!isEdgeView && (
          <div className="inspector-tablist" role="tablist" aria-label="Inspector sections">
            {inspectorTabs.map((tab, index) => {
              const isSelected = activeTab === tab.id;
              const countSuffix =
                tab.id === 'relationships' && relationships.length > 0 ? ` (${relationships.length})` : '';
              return (
                <button
                  key={tab.id}
                  ref={(element) => {
                    tabButtonRefs.current[tab.id] = element;
                  }}
                  type="button"
                  role="tab"
                  id={`inspector-tab-${tab.id}`}
                  aria-selected={isSelected}
                  aria-controls={`inspector-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  className={`inspector-tab ${isSelected ? 'active' : ''}`}
                  onClick={() => onTabChange(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  {tab.label}
                  {countSuffix}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="inspector-drawer-body">
        {edge && (
          <div id="inspector-panel-edge" aria-label="Relationship details">
            <section className="inspector-section first">
              <h3>Connection</h3>
              <div className="relationship-breadcrumb" aria-label="Relationship breadcrumb">
                {source ? (
                  <NodeButton node={source} onSelectNode={onSelectNode} />
                ) : (
                  <span className="muted">{edge.source}</span>
                )}
                <span>{readableEdge?.label ?? relationshipLabel(edge)}</span>
                {target ? (
                  <NodeButton node={target} onSelectNode={onSelectNode} />
                ) : (
                  <span className="muted">{edge.target}</span>
                )}
              </div>

              {edgeBadge && (
                <div className="semantic-exclusion-strip" aria-label="Relationship semantics">
                  <span className={`semantic-edge-badge ${edgeBadge.tone}`}>{edgeBadge.label}</span>
                </div>
              )}

              <div className="inspector-actions" aria-label="Relationship actions">
                <button
                  type="button"
                  onClick={() =>
                    void triggerCopy(
                      'edge-summary',
                      readableEdge?.sentence ?? `${edge.source} -> ${edge.target} (${relationshipLabel(edge)})`,
                      'Relationship summary',
                    )
                  }
                >
                  {recentCopyKey === 'edge-summary' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {recentCopyKey === 'edge-summary' ? 'Copied' : 'Copy Summary'}
                </button>
                <button
                  type="button"
                  onClick={() => void triggerCopy('edge-id', edge.id, 'Relationship ID')}
                >
                  {recentCopyKey === 'edge-id' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {recentCopyKey === 'edge-id' ? 'Copied' : 'Copy ID'}
                </button>
              </div>
            </section>

            <section className="inspector-section">
              <h3>Relationship metadata</h3>
              <dl className="inspector-dl technical">
                <dt>Relation</dt>
                <dd>{relationshipLabel(edge)}</dd>
                <dt>Type</dt>
                <dd>{edge.type}</dd>
                <dt>Source</dt>
                <dd>{source ? `${source.label} (${source.type})` : edge.source}</dd>
                <dt>Target</dt>
                <dd>{target ? `${target.label} (${target.type})` : edge.target}</dd>
                <dt>Edge ID</dt>
                <dd>{edge.id}</dd>
                {edgeMetadata.map(([key, value]) => (
                  <div key={key} className="dl-pair-contents">
                    <dt>{key}</dt>
                    <dd>{String(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        )}

        {!isEdgeView && activeTab === 'overview' && objectNode && (
          <div id="inspector-panel-overview" role="tabpanel" aria-labelledby="inspector-tab-overview">
            <section className="inspector-section first">
              <div className="expand-split-row">
                <button
                  className="secondary-action expand-main-btn"
                  type="button"
                  onClick={onExpand}
                  disabled={busy || !expansion.canExpand}
                >
                  <PlusCircle size={15} aria-hidden="true" />
                  {busy ? 'Expanding…' : expansion.label}
                </button>
                <label className="depth-inline-select">
                  <span className="sr-only">Expansion depth</span>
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
              {expansion.helpText && <p className="details-action-hint">{expansion.helpText}</p>}

              <div className="inspector-actions" aria-label="Object actions">
                <button type="button" onClick={() => void triggerCopy('name', objectNode.label, 'Object name')}>
                  {recentCopyKey === 'name' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {recentCopyKey === 'name' ? 'Copied' : 'Copy Name'}
                </button>
                <button type="button" onClick={() => void triggerCopy('id', nodeApiId(objectNode), 'Graph object ID')}>
                  {recentCopyKey === 'id' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  {recentCopyKey === 'id' ? 'Copied' : 'Copy ID'}
                </button>
                {graphQuery && (
                  <button type="button" onClick={() => void triggerCopy('query', graphQuery, 'Graph API query')}>
                    {recentCopyKey === 'query' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    {recentCopyKey === 'query' ? 'Copied' : 'Graph Query'}
                  </button>
                )}
                {intuneUrl && (
                  <button type="button" onClick={() => openAdminUrl(intuneUrl)}>
                    <ExternalLink size={13} aria-hidden="true" />
                    Intune
                  </button>
                )}
                {entraUrl && (
                  <button type="button" onClick={() => openAdminUrl(entraUrl)}>
                    <ExternalLink size={13} aria-hidden="true" />
                    Entra
                  </button>
                )}
                <button
                  type="button"
                  className="evidence-action-btn"
                  onClick={() => void triggerEvidenceCopy()}
                >
                  {recentCopyKey === 'evidence' ? (
                    <Check size={13} aria-hidden="true" />
                  ) : (
                    <Clipboard size={13} aria-hidden="true" />
                  )}
                  {recentCopyKey === 'evidence' ? 'Evidence Copied' : 'Copy Evidence'}
                </button>
              </div>
            </section>

            {readableSummary && (
              <section className="inspector-section">
                <h3>Plain-language summary</h3>
                <div className="readable-summary">
                  <p>{readableSummary.summary}</p>
                  <p>{readableSummary.impact}</p>
                  <p className="readable-next-step">{readableSummary.nextStep}</p>
                  {readableSummary.badges.length > 0 && (
                    <div className="readable-badges" aria-label="Object signals">
                      {readableSummary.badges.map((badge) => (
                        <span key={badge.label} className={`readable-badge ${badge.tone}`}>
                          {badge.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            <section className="inspector-section admin-impact-panel" aria-label="Blast radius and review signals">
              <h3>
                <ShieldCheck size={14} aria-hidden="true" />
                Blast radius &amp; hygiene
              </h3>
              <div className="severity-strip" aria-label="Severity signal counts">
                <span className="severity-pill critical">
                  <strong>{adminImpact.severityCounts.critical}</strong> critical
                </span>
                <span className="severity-pill warning">
                  <strong>{adminImpact.severityCounts.warning}</strong> warning
                </span>
                <span className="severity-pill info">
                  <strong>{adminImpact.severityCounts.info}</strong> info
                </span>
              </div>
              <p>{adminImpact.summary}</p>
              <div className="blast-radius-grid" aria-label="Loaded blast radius">
                <BlastCell label="users" value={adminImpact.blastRadius.users} />
                <BlastCell label="devices" value={adminImpact.blastRadius.devices} />
                <BlastCell label="groups" value={adminImpact.blastRadius.groups} />
                <BlastCell label="apps" value={adminImpact.blastRadius.apps} />
                <BlastCell label="policies" value={adminImpact.blastRadius.policies} />
                <BlastCell label="filters" value={adminImpact.blastRadius.filters} />
                <BlastCell label="scope tags" value={adminImpact.blastRadius.scopeTags} />
              </div>

              {(adminImpact.exclusions.excludedTargets.length > 0 ||
                adminImpact.exclusions.filterInclusions.length > 0 ||
                adminImpact.exclusions.filterExclusions.length > 0) && (
                <div className="semantic-exclusion-strip" aria-label="Exclusions and assignment filters">
                  {adminImpact.exclusions.excludedTargets.map((targetLabel) => (
                    <span key={`excl:${targetLabel}`} className="semantic-edge-badge exclude">
                      ⊘ Excludes {targetLabel}
                    </span>
                  ))}
                  {adminImpact.exclusions.filterInclusions.map((filterLabel) => (
                    <span key={`f-inc:${filterLabel}`} className="semantic-edge-badge filter-include">
                      + Filter include: {filterLabel}
                    </span>
                  ))}
                  {adminImpact.exclusions.filterExclusions.map((filterLabel) => (
                    <span key={`f-exc:${filterLabel}`} className="semantic-edge-badge filter-exclude">
                      − Filter exclude: {filterLabel}
                    </span>
                  ))}
                </div>
              )}

              {impactMetrics.length > 0 && (
                <div className="direct-impact-strip" aria-label="Direct connections">
                  {impactMetrics.map((metric) => (
                    <span key={metric.label} className="direct-impact-pill">
                      <strong>{metric.value}</strong> {metric.label}
                    </span>
                  ))}
                </div>
              )}

              <ClickableFindings
                title="Review signals"
                findings={showAllFindings ? adminImpact.findings : adminImpact.findings.slice(0, defaultVisibleFindingCount)}
                totalCount={adminImpact.findings.length}
                showAll={showAllFindings}
                onToggleShowAll={() => setShowAllFindings((current) => !current)}
                emptyText="No review signals in the loaded neighborhood."
                onSelectNode={onSelectNode}
              />

              {adminImpact.recentChanges.length > 0 && (
                <ClickableFindings
                  title={`Recent changes (${recentChangeWindowDays}d)`}
                  findings={adminImpact.recentChanges}
                  emptyText="No recent change signals."
                  onSelectNode={onSelectNode}
                />
              )}

              <div className="admin-action-row evidence-copy-row">
                <button className="secondary-action compact-action" type="button" onClick={() => void triggerEvidenceCopy()}>
                  {recentCopyKey === 'evidence' ? (
                    <Check size={15} aria-hidden="true" />
                  ) : (
                    <Clipboard size={15} aria-hidden="true" />
                  )}
                  {recentCopyKey === 'evidence' ? 'Evidence Copied' : 'Copy Evidence'}
                </button>
                {onCopyEvidenceJson && (
                  <button
                    className="secondary-action compact-action json-copy-btn"
                    type="button"
                    aria-label="Copy investigation evidence as JSON"
                    onClick={() => void triggerEvidenceJsonCopy()}
                  >
                    {recentCopyKey === 'evidence-json' ? (
                      <Check size={15} aria-hidden="true" />
                    ) : (
                      <Code2 size={15} aria-hidden="true" />
                    )}
                    {recentCopyKey === 'evidence-json' ? 'JSON Copied' : 'Copy JSON'}
                  </button>
                )}
              </div>
            </section>

            <section className="inspector-section">
              <details className="technical-details">
                <summary>Properties &amp; Raw Graph IDs</summary>
                <dl className="inspector-dl technical">
                  <dt>Type</dt>
                  <dd>{objectNode.type}</dd>
                  <dt>Tenant Graph ID</dt>
                  <dd>{objectNode.id}</dd>
                  <dt>Graph object ID</dt>
                  <dd>{nodeApiId(objectNode)}</dd>
                  {nodeMetadata.map(([key, value]) => (
                    <div key={key} className="dl-pair-contents">
                      <dt>{key}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </section>
          </div>
        )}

        {!isEdgeView && activeTab === 'relationships' && (
          <div id="inspector-panel-relationships" role="tabpanel" aria-labelledby="inspector-tab-relationships">
            <section className="inspector-section first">
              <h3>
                <Link2 size={14} aria-hidden="true" />
                Connected objects ({relationships.length})
              </h3>
              {relationships.length > 6 && (
                <input
                  type="search"
                  className="drawer-filter-input"
                  aria-label="Filter connected objects"
                  placeholder="Filter linked objects…"
                  value={relationshipQuery}
                  onChange={(event) => setRelationshipQuery(event.target.value)}
                />
              )}
              <RelationshipList
                edges={relationships}
                expandedGroups={expandedGroups}
                filterQuery={relationshipQuery}
                graph={graph}
                selectedNode={objectNode}
                onSelectNode={onSelectNode}
                onToggleGroup={(type) =>
                  setExpandedGroups((prev) => ({ ...prev, [type]: !prev[type] }))
                }
              />
            </section>
          </div>
        )}

        {!isEdgeView && activeTab === 'path' && (
          <div
            id="inspector-panel-path"
            role="tabpanel"
            aria-labelledby="inspector-tab-path"
            data-guide="path-finder"
          >
            <section className="inspector-section first">
              <div className="drawer-card-row">
                <h3>
                  <GitBranch size={14} aria-hidden="true" />
                  Why does this apply?
                </h3>
                {path && (
                  <button type="button" className="text-button" onClick={onClearPath}>
                    Clear
                  </button>
                )}
              </div>

              {!pathSourceNode && <p className="muted">Select an object to trace its connection path.</p>}

              {pathSourceNode && (
                <div className="path-endpoints">
                  <span className="path-source-badge">From: {pathSourceNode.label}</span>
                </div>
              )}

              {pathSourceNode && pathCandidates.length === 0 && (
                <div className="path-empty">
                  <SearchX size={16} aria-hidden="true" />
                  <div>
                    <p>Expand this object or increase depth to load an explainable path.</p>
                    {expansion.canExpand && (
                      <button
                        type="button"
                        className="secondary-action compact-action"
                        disabled={busy}
                        onClick={onExpand}
                      >
                        <PlusCircle size={15} aria-hidden="true" />
                        {busy ? 'Expanding…' : expansion.label}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {pathSourceNode && pathCandidates.length > 0 && (
                <>
                  {pathCandidates.length > 6 && (
                    <input
                      type="search"
                      className="drawer-filter-input"
                      aria-label="Filter path targets"
                      placeholder="Filter destination objects…"
                      value={pathFilter}
                      onChange={(event) => setPathFilter(event.target.value)}
                    />
                  )}
                  <label className="path-target-control">
                    Explain connection to
                    <select
                      aria-label="Explain connection to"
                      value={selectedPathTargetId ?? filteredPathCandidates[0]?.id ?? ''}
                      onChange={(event) => onPathTargetChange(event.target.value)}
                    >
                      {filteredPathCandidates.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.label} - {candidate.objectType}
                        </option>
                      ))}
                    </select>
                  </label>

                  {path ? (
                    <div className="path-result">
                      <p>{path.summary}</p>
                      <ol>
                        {path.steps.map((step) => (
                          <li key={step.id}>
                            <div className="path-step-nodes">
                              <button
                                type="button"
                                aria-current={step.from.id === selectedNode?.id ? 'step' : undefined}
                                onClick={() => onFocusPathStep(step.from.id)}
                              >
                                {step.from.label}
                              </button>
                              <span>{step.relationship.label}</span>
                              <button
                                type="button"
                                aria-current={step.to.id === selectedNode?.id ? 'step' : undefined}
                                onClick={() => onFocusPathStep(step.to.id)}
                              >
                                {step.to.label}
                              </button>
                            </div>
                            <small>{step.relationship.sentence}</small>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : (
                    <div className="path-empty">
                      <SearchX size={16} aria-hidden="true" />
                      <p>No loaded path connects these objects yet.</p>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {!isEdgeView && activeTab === 'signins' && (
          <div id="inspector-panel-signins" role="tabpanel" aria-labelledby="inspector-tab-signins">
            <section className="inspector-section first">
              <SignInInvestigation
                autoLoad
                client={client}
                investigation={signInInvestigation}
                node={objectNode}
                onProjectEvent={onProjectSignInEvent}
              />
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}

function BlastCell({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function ClickableFindings({
  emptyText,
  findings,
  showAll,
  title,
  totalCount,
  onSelectNode,
  onToggleShowAll,
}: {
  emptyText: string;
  findings: AdminFinding[];
  showAll?: boolean;
  title: string;
  totalCount?: number;
  onSelectNode: (nodeId: string) => void;
  onToggleShowAll?: () => void;
}) {
  const total = totalCount ?? findings.length;
  const hasMore = total > defaultVisibleFindingCount && Boolean(onToggleShowAll);

  return (
    <div className="admin-insight-list">
      <div className="drawer-card-row">
        <h4>{title}</h4>
        {hasMore && (
          <span className="finding-count-caption">
            Showing {findings.length} of {total}
          </span>
        )}
      </div>
      {findings.length === 0 ? (
        <p className="muted">{emptyText}</p>
      ) : (
        <>
          {findings.map((finding) => {
            const findingBody = (
              <>
                <TriangleAlert size={14} aria-hidden="true" />
                <span>
                  <strong>{finding.title}</strong>
                  <small>{finding.detail}</small>
                </span>
              </>
            );

            return finding.nodeId ? (
              <button
                key={finding.id}
                type="button"
                className={`admin-finding clickable ${finding.severity}`}
                onClick={() => onSelectNode(finding.nodeId!)}
              >
                {findingBody}
                <ChevronRight size={14} className="finding-chevron" aria-hidden="true" />
              </button>
            ) : (
              <div key={finding.id} className={`admin-finding ${finding.severity}`}>
                {findingBody}
              </div>
            );
          })}
          {hasMore && onToggleShowAll && (
            <button type="button" className="load-more-button" onClick={onToggleShowAll}>
              {showAll ? 'Show fewer' : `Show all ${total}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function RelationshipList({
  edges,
  expandedGroups,
  filterQuery,
  graph,
  selectedNode,
  onSelectNode,
  onToggleGroup,
}: {
  edges: TenantEdge[];
  expandedGroups: Record<string, boolean>;
  filterQuery: string;
  graph: TenantGraph;
  selectedNode?: TenantNode;
  onSelectNode: (nodeId: string) => void;
  onToggleGroup: (type: TenantRelationshipType) => void;
}) {
  if (edges.length === 0) {
    return <p className="muted">No visible relationships for this object.</p>;
  }

  const query = filterQuery.trim().toLowerCase();
  const groupedEdges = groupEdgesByRelationship(edges);

  return (
    <div className="edge-list">
      {groupedEdges.map((group) => {
        const matching = group.edges.filter((candidate) => {
          if (!query) return true;
          const otherId = candidate.source === selectedNode?.id ? candidate.target : candidate.source;
          const other = graph.nodes.find((node) => node.id === otherId);
          return Boolean(
            other &&
              (other.label.toLowerCase().includes(query) ||
                group.label.toLowerCase().includes(query)),
          );
        });
        if (matching.length === 0) {
          return null;
        }
        const isExpanded = Boolean(expandedGroups[group.type]) || Boolean(query);
        const shown = isExpanded ? matching : matching.slice(0, 8);
        const hiddenCount = matching.length - shown.length;

        return (
          <section key={group.type} className="edge-group">
            <h4>
              {group.label} ({matching.length})
            </h4>
            {shown.map((candidate) => {
              const otherId = candidate.source === selectedNode?.id ? candidate.target : candidate.source;
              const other = graph.nodes.find((node) => node.id === otherId);
              if (!other) {
                return null;
              }
              const sourceNode = graph.nodes.find((node) => node.id === candidate.source);
              const targetNode = graph.nodes.find((node) => node.id === candidate.target);
              const readableRelationship = describeReadableRelationship(candidate, sourceNode, targetNode);
              const semanticBadge = edgeSemanticBadge(candidate);

              return (
                <button key={candidate.id} type="button" onClick={() => onSelectNode(other.id)}>
                  <NodeDot node={other} />
                  <span>
                    <span className="edge-item-title-row">
                      <strong>{other.label}</strong>
                      {semanticBadge && (
                        <span className={`semantic-edge-badge ${semanticBadge.tone}`}>{semanticBadge.label}</span>
                      )}
                    </span>
                    <small>{readableRelationship.sentence}</small>
                  </span>
                </button>
              );
            })}
            {hiddenCount > 0 && (
              <button
                type="button"
                className="load-more-button"
                onClick={() => onToggleGroup(group.type)}
              >
                Show all {matching.length} {group.label.toLowerCase()} links
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function groupEdgesByRelationship(edges: TenantEdge[]): RelationshipGroup[] {
  const groups = new Map<TenantRelationshipType, RelationshipGroup>();
  for (const edge of edges) {
    const group = groups.get(edge.type);
    if (group) {
      group.edges.push(edge);
    } else {
      groups.set(edge.type, { edges: [edge], label: relationshipLabel(edge), type: edge.type });
    }
  }
  return [...groups.values()];
}

function NodeButton({ node, onSelectNode }: { node: TenantNode; onSelectNode: (nodeId: string) => void }) {
  return (
    <button type="button" onClick={() => onSelectNode(node.id)}>
      <NodeDot node={node} />
      <span>
        <strong>{node.label}</strong>
        <small>{node.subtitle || node.type}</small>
      </span>
    </button>
  );
}

function NodeDot({ node }: { node: TenantNode }) {
  const color = nodeColors[node.type] ?? '#64748b';
  return <span className="node-dot" style={{ background: color, color }} />;
}

function openAdminUrl(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

function edgeSemanticBadge(edge: TenantEdge): { label: string; tone: string } | undefined {
  const meta = readEdgeSemanticMetadata(edge);
  const isExcludeLabel = typeof edge.label === 'string' && /exclude/i.test(edge.label);

  if (edge.type === 'target' && (meta.targetMode === 'exclude' || isExcludeLabel)) {
    return { label: '⊘ Excludes', tone: 'exclude' };
  }
  if (edge.type === 'filteredBy') {
    if (meta.filterMode === 'exclude' || isExcludeLabel) {
      return { label: '− Filter exclude', tone: 'filter-exclude' };
    }
    if (meta.filterMode === 'include') {
      return { label: '+ Filter include', tone: 'filter-include' };
    }
  }
  if (edge.type === 'blockedBy') {
    return { label: '✕ Blocked', tone: 'exclude' };
  }
  if (edge.type === 'grantedBy') {
    return { label: '✓ Granted', tone: 'filter-include' };
  }
  const caResultText = String(meta.caResult ?? '').toLowerCase();
  if (
    meta.caOutcome === 'reportOnlyFailure' ||
    meta.caVerdict === 'reportOnlyFailure' ||
    caResultText.includes('reportonlyfailure') ||
    caResultText.includes('reportonlyinterrupted')
  ) {
    return { label: '◆ Report-only fail', tone: 'report-only' };
  }
  return undefined;
}
