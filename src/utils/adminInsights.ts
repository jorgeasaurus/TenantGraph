import type { TenantEdge, TenantGraph, TenantNode, TenantNodeType } from '../models/tenantGraph';
import { graphText, metadataText, relatedEdges } from './graphUtils';
import { policyNodeTypes } from './typePresentation';

export type AdminInsightSeverity = 'critical' | 'warning' | 'info';

export type AdminFinding = {
  id: string;
  severity: AdminInsightSeverity;
  title: string;
  detail: string;
  nodeId?: string;
};

export type SeverityCounts = {
  critical: number;
  warning: number;
  info: number;
};

export type EdgeSemanticMetadata = {
  targetMode?: 'include' | 'exclude' | string;
  filterMode?: 'include' | 'exclude' | string;
  caOutcome?: string;
  caResult?: string;
  caVerdict?: string;
};

export type ExclusionSummary = {
  excludedTargets: string[];
  filterInclusions: string[];
  filterExclusions: string[];
};

export type EvidenceContext = {
  generatedAt?: string;
  tracedPathSummary?: string;
  tracedPathSteps?: string[];
  signInVerdict?: string;
  correlationId?: string;
};

export type AdminImpactAnalysis = {
  blastRadius: {
    apps: number;
    devices: number;
    filters: number;
    groups: number;
    policies: number;
    scopeTags: number;
    users: number;
  };
  exclusions: ExclusionSummary;
  findings: AdminFinding[];
  recentChanges: AdminFinding[];
  severityCounts: SeverityCounts;
  summary: string;
};

export const recentChangeWindowDays = 30;

const policyTypes = new Set<TenantNodeType>(policyNodeTypes);
const recentChangeDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const impactNodeTypes = new Set<TenantNodeType>([
  'app',
  'appAssignment',
  'assignmentFilter',
  'compliancePolicy',
  'device',
  'deviceConfigurationProfile',
  'enrollmentProfile',
  'group',
  'scopeTag',
  'settingsCatalogPolicy',
  'user',
]);

export function readEdgeSemanticMetadata(edge: TenantEdge): EdgeSemanticMetadata {
  const maybeMetadata = (edge as TenantEdge & { metadata?: EdgeSemanticMetadata }).metadata;
  return maybeMetadata ?? {};
}

export function isExclusionTargetEdge(edge: TenantEdge): boolean {
  const meta = readEdgeSemanticMetadata(edge);
  const isExcludeLabel = typeof edge.label === 'string' && /exclude/i.test(edge.label);
  return edge.type === 'target' && (meta.targetMode === 'exclude' || isExcludeLabel);
}

export function escapeMarkdown(value: string): string {
  return value
    .replace(/\r?\n/g, ' ')
    .replace(/([\\`*_{}[\]|<>#])/g, '\\$1');
}

function escapeInlineCode(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/`/g, "'");
}

function extractCorrelationId(node: TenantNode | undefined, context?: EvidenceContext): string | undefined {
  return (
    context?.correlationId ??
    (node ? metadataText(node, 'correlationId') ?? graphText(node.raw, 'correlationId') : undefined)
  );
}

export function analyzeAdminImpact(graph: TenantGraph, selectedNode: TenantNode | undefined): AdminImpactAnalysis {
  const blastGraph = selectedNode ? neighborhoodGraph(graph, selectedNode.id, 3, true) : excludeOnlyExcludedTargets(graph);
  const exclusionGraph = selectedNode ? neighborhoodWithAdjacentExclusions(graph, blastGraph) : graph;
  const allFindings = selectedNode
    ? selectedNodeFindings(graph, selectedNode, exclusionGraph)
    : tenantFindings(graph);
  const recentChanges = recentChangeFindings(blastGraph.nodes);
  const blastRadius = blastRadiusForNodes(blastGraph.nodes);
  const exclusions = summarizeExclusions(exclusionGraph);
  const severityCounts = countBySeverity(allFindings);

  return {
    blastRadius,
    exclusions,
    findings: allFindings,
    recentChanges: recentChanges.slice(0, 5),
    severityCounts,
    summary: summaryFor(selectedNode, blastRadius, allFindings.length, exclusions.excludedTargets.length),
  };
}

export function investigationSummaryText(
  graph: TenantGraph,
  selectedNode: TenantNode | undefined,
  analysis: AdminImpactAnalysis,
  context?: EvidenceContext,
): string {
  const generatedAt = context?.generatedAt ?? new Date().toISOString();
  const subject = selectedNode
    ? `${escapeMarkdown(selectedNode.label)} (${selectedNode.type})`
    : 'Current Tenant Graph view';
  const relationshipCount = selectedNode ? relatedEdges(graph, selectedNode.id).length : graph.edges.length;
  const signInVerdict =
    context?.signInVerdict ??
    (selectedNode?.type === 'signInEvent'
      ? [metadataText(selectedNode, 'result'), metadataText(selectedNode, 'ca')].filter(Boolean).join(' / ')
      : undefined);
  const correlationId = extractCorrelationId(selectedNode, context);

  const lines = [
    `# Tenant Graph investigation: ${subject}`,
    `- Generated: ${generatedAt}`,
    `- Relationships reviewed: ${relationshipCount}`,
    `- Severity signals: ${analysis.severityCounts.critical} critical, ${analysis.severityCounts.warning} warning, ${analysis.severityCounts.info} info`,
    '',
    `Blast radius: ${analysis.blastRadius.users} users, ${analysis.blastRadius.devices} devices, ${analysis.blastRadius.groups} groups, ${analysis.blastRadius.apps} apps, ${analysis.blastRadius.policies} policies, ${analysis.blastRadius.filters} filters, ${analysis.blastRadius.scopeTags} scope tags.`,
    '',
    '| Users | Devices | Groups | Apps | Policies | Filters | Scope Tags |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    `| ${analysis.blastRadius.users} | ${analysis.blastRadius.devices} | ${analysis.blastRadius.groups} | ${analysis.blastRadius.apps} | ${analysis.blastRadius.policies} | ${analysis.blastRadius.filters} | ${analysis.blastRadius.scopeTags} |`,
  ];

  if (
    analysis.exclusions.excludedTargets.length > 0 ||
    analysis.exclusions.filterInclusions.length > 0 ||
    analysis.exclusions.filterExclusions.length > 0
  ) {
    lines.push('', '## Exclusions & Assignment Filters');
    if (analysis.exclusions.excludedTargets.length > 0) {
      lines.push(`- Excluded targets: ${analysis.exclusions.excludedTargets.map(escapeMarkdown).join(', ')}`);
    }
    if (analysis.exclusions.filterInclusions.length > 0) {
      lines.push(`- Filter include rules: ${analysis.exclusions.filterInclusions.map(escapeMarkdown).join(', ')}`);
    }
    if (analysis.exclusions.filterExclusions.length > 0) {
      lines.push(`- Filter exclude rules: ${analysis.exclusions.filterExclusions.map(escapeMarkdown).join(', ')}`);
    }
  }

  if (signInVerdict || correlationId) {
    lines.push('', '## Conditional Access & Sign-In Verdict');
    if (signInVerdict) {
      lines.push(`- Verdict: ${escapeMarkdown(signInVerdict)}`);
    }
    if (correlationId) {
      lines.push(`- Correlation ID: \`${escapeInlineCode(correlationId)}\``);
    }
  }

  if (context?.tracedPathSummary) {
    lines.push('', '## Traced Path', escapeMarkdown(context.tracedPathSummary));
    if (context.tracedPathSteps?.length) {
      for (const [index, step] of context.tracedPathSteps.entries()) {
        lines.push(`${index + 1}. ${escapeMarkdown(step)}`);
      }
    }
  }

  lines.push(
    '',
    '## Findings',
    ...listOrNone(
      analysis.findings.map(
        (finding) => `- [${finding.severity}] ${escapeMarkdown(finding.title)}: ${escapeMarkdown(finding.detail)}`,
      ),
    ),
    '',
    `## Recent Change Signals (${recentChangeWindowDays}d)`,
    ...listOrNone(
      analysis.recentChanges.map(
        (finding) => `- ${escapeMarkdown(finding.title)}: ${escapeMarkdown(finding.detail)}`,
      ),
    ),
  );

  return lines.join('\n');
}

export function investigationSummaryJson(
  graph: TenantGraph,
  selectedNode: TenantNode | undefined,
  analysis: AdminImpactAnalysis,
  context?: EvidenceContext,
): string {
  const generatedAt = context?.generatedAt ?? new Date().toISOString();
  const relationshipCount = selectedNode ? relatedEdges(graph, selectedNode.id).length : graph.edges.length;
  const signInVerdict =
    context?.signInVerdict ??
    (selectedNode?.type === 'signInEvent'
      ? [metadataText(selectedNode, 'result'), metadataText(selectedNode, 'ca')].filter(Boolean).join(' / ')
      : undefined);
  const correlationId = extractCorrelationId(selectedNode, context);

  return JSON.stringify(
    {
      schemaVersion: '1.0',
      generatedAt,
      recentChangeWindowDays,
      subject: selectedNode
        ? { id: selectedNode.id, type: selectedNode.type, label: selectedNode.label }
        : { id: null, type: 'tenantView', label: 'Current Tenant Graph view' },
      relationshipsReviewed: relationshipCount,
      severityCounts: analysis.severityCounts,
      blastRadius: analysis.blastRadius,
      exclusions: analysis.exclusions,
      signInVerdict: signInVerdict ?? null,
      correlationId: correlationId ?? null,
      tracedPath: context?.tracedPathSummary
        ? { summary: context.tracedPathSummary, steps: context.tracedPathSteps ?? [] }
        : null,
      findings: analysis.findings,
      recentChanges: analysis.recentChanges,
    },
    null,
    2,
  );
}

function summarizeExclusions(graph: TenantGraph): ExclusionSummary {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const excludedTargets = new Set<string>();
  const filterInclusions = new Set<string>();
  const filterExclusions = new Set<string>();

  for (const edge of graph.edges) {
    const meta = readEdgeSemanticMetadata(edge);
    const targetLabel = nodes.get(edge.target)?.label ?? edge.target;
    const isExcludeLabel = typeof edge.label === 'string' && /exclude/i.test(edge.label);

    if (edge.type === 'target' && (meta.targetMode === 'exclude' || isExcludeLabel)) {
      excludedTargets.add(targetLabel);
    }

    if (edge.type === 'filteredBy') {
      if (meta.filterMode === 'exclude' || isExcludeLabel) {
        filterExclusions.add(targetLabel);
      } else if (meta.filterMode === 'include') {
        filterInclusions.add(targetLabel);
      }
    }
  }

  return {
    excludedTargets: [...excludedTargets],
    filterInclusions: [...filterInclusions],
    filterExclusions: [...filterExclusions],
  };
}

function countBySeverity(findings: AdminFinding[]): SeverityCounts {
  let critical = 0;
  let warning = 0;
  let info = 0;
  for (const finding of findings) {
    if (finding.severity === 'critical') critical += 1;
    else if (finding.severity === 'warning') warning += 1;
    else info += 1;
  }
  return { critical, warning, info };
}

function selectedNodeFindings(graph: TenantGraph, node: TenantNode, reviewGraph: TenantGraph): AdminFinding[] {
  const findings = tenantFindings(reviewGraph);
  const nodeEdges = relatedEdges(graph, node.id);

  if (policyTypes.has(node.type) || node.type === 'app') {
    const assignmentCount = nodeEdges.filter((edge) => edge.type === 'assignment' || edge.type === 'target').length;
    if (assignmentCount === 0) {
      findings.unshift({
        id: `${node.id}:no-assignment`,
        severity: 'warning',
        title: 'No loaded assignment path',
        detail: 'This object has no assignment relationship in the loaded graph. Expand it before changing production policy.',
        nodeId: node.id,
      });
    }
  }

  if (node.type === 'device' && metadataText(node, 'compliance')?.toLowerCase() === 'noncompliant') {
    findings.unshift({
      id: `${node.id}:noncompliant`,
      severity: 'critical',
      title: 'Selected device is noncompliant',
      detail: 'Access or app delivery may fail until compliance is remediated.',
      nodeId: node.id,
    });
  }

  return dedupeFindings(findings);
}

function tenantFindings(graph: TenantGraph): AdminFinding[] {
  const findings: AdminFinding[] = [];
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = incomingCounts(graph);
  const outgoing = outgoingCounts(graph);

  for (const node of graph.nodes) {
    if (node.type === 'group' && isBroadTarget(node)) {
      findings.push({
        id: `${node.id}:broad-target`,
        severity: 'warning',
        title: `${node.label} assignment target`,
        detail: 'Tenant-wide targets deserve extra review because small policy changes can affect many people or devices.',
        nodeId: node.id,
      });
    }

    if (node.type === 'device' && metadataText(node, 'compliance')?.toLowerCase() === 'noncompliant') {
      findings.push({
        id: `${node.id}:noncompliant`,
        severity: 'critical',
        title: `${node.label} is noncompliant`,
        detail: 'Conditional Access and required app flows may block this device.',
        nodeId: node.id,
      });
    }

    if (node.type === 'directoryRole' && (incoming.get(node.id) ?? 0) > 0) {
      findings.push({
        id: `${node.id}:privileged-role`,
        severity: 'info',
        title: `${node.label} has visible members`,
        detail: 'Privileged role memberships should be reviewed before changing admin-scoped policies.',
        nodeId: node.id,
      });
    }

    if ((policyTypes.has(node.type) || node.type === 'app') && (outgoing.get(node.id) ?? 0) === 0 && (incoming.get(node.id) ?? 0) === 0) {
      findings.push({
        id: `${node.id}:unconnected`,
        severity: 'info',
        title: `${node.label} has no loaded relationships`,
        detail: 'Expand or search related objects before assuming this item has no production impact.',
        nodeId: node.id,
      });
    }

    if (node.type === 'appAssignment') {
      const targetEdges = graph.edges.filter((edge) => edge.source === node.id && edge.type === 'target');
      const includedTargetEdges = targetEdges.filter((edge) => edge.metadata?.targetMode !== 'exclude');
      const excludedTargetEdges = targetEdges.filter((edge) => edge.metadata?.targetMode === 'exclude');
      const hasBroadTarget = includedTargetEdges.some((edge) => isBroadTarget(nodes.get(edge.target)));
      const intent = metadataText(node, 'intent') ?? node.label;
      if (excludedTargetEdges.length > 0) {
        findings.push({
          id: `${node.id}:assignment-exclusion`,
          severity: 'info',
          title: `${intent} assignment excludes ${excludedTargetEdges.length} target${excludedTargetEdges.length === 1 ? '' : 's'}`,
          detail: 'Verify exclusion groups so emergency or privileged targets are not unintentionally bypassed.',
          nodeId: node.id,
        });
      }
      if (hasBroadTarget || (includedTargetEdges.length > 0 && intent.toLowerCase() === 'required') || (targetEdges.length === 0 && intent.toLowerCase() === 'required')) {
        findings.push({
          id: `${node.id}:assignment-impact`,
          severity: hasBroadTarget ? 'warning' : 'info',
          title: `${intent} assignment needs review`,
          detail: hasBroadTarget
            ? 'This assignment targets a broad tenant audience.'
            : 'Required assignments install or enforce behavior automatically.',
          nodeId: node.id,
        });
      }
    }
  }

  return dedupeFindings(findings).toSorted((first, second) => severityRank(first.severity) - severityRank(second.severity));
}

function recentChangeFindings(nodes: TenantNode[]): AdminFinding[] {
  return nodes
    .flatMap((node): AdminFinding[] => {
      const modified = metadataText(node, 'modified');
      const created = metadataText(node, 'created');
      const date = modified ?? created;
      if (!date || !isRecentDate(date)) {
        return [];
      }

      return [{
        id: `${node.id}:recent-change`,
        severity: 'info',
        title: `${node.label} changed recently`,
        detail: `${modified ? 'Modified' : 'Created'} ${formatDate(date)}. Check audit logs before editing related assignments.`,
        nodeId: node.id,
      }];
    });
}

function neighborhoodGraph(
  graph: TenantGraph,
  startId: string,
  depth: number,
  skipExclusions = false,
): TenantGraph {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (skipExclusions && isExclusionTargetEdge(edge)) {
      continue;
    }
    addNeighbor(adjacency, edge.source, edge.target);
    addNeighbor(adjacency, edge.target, edge.source);
  }

  const visited = new Set([startId]);
  let frontier = new Set([startId]);
  for (let index = 0; index < depth; index += 1) {
    const next = new Set<string>();
    for (const current of frontier) {
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          next.add(neighbor);
        }
      }
    }
    frontier = next;
  }

  return {
    nodes: [...visited].map((id) => nodes.get(id)).filter((node): node is TenantNode => Boolean(node)),
    edges: graph.edges.filter(
      (edge) =>
        visited.has(edge.source) &&
        visited.has(edge.target) &&
        (!skipExclusions || !isExclusionTargetEdge(edge)),
    ),
  };
}

function neighborhoodWithAdjacentExclusions(graph: TenantGraph, includedGraph: TenantGraph): TenantGraph {
  const includedIds = new Set(includedGraph.nodes.map((node) => node.id));
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]));
  const extraNodes = new Map<string, TenantNode>();
  const extraEdges: TenantEdge[] = [];

  for (const edge of graph.edges) {
    if (!isExclusionTargetEdge(edge)) {
      continue;
    }
    if (includedIds.has(edge.source)) {
      extraEdges.push(edge);
      const targetNode = nodeMap.get(edge.target);
      if (targetNode && !includedIds.has(targetNode.id)) {
        extraNodes.set(targetNode.id, targetNode);
      }
    }
  }

  return {
    nodes: [...includedGraph.nodes, ...extraNodes.values()],
    edges: [...includedGraph.edges, ...extraEdges],
  };
}

function excludeOnlyExcludedTargets(graph: TenantGraph): TenantGraph {
  const excludedTargetIds = new Set<string>();
  const nonExclusionLinkedIds = new Set<string>();

  for (const edge of graph.edges) {
    if (isExclusionTargetEdge(edge)) {
      excludedTargetIds.add(edge.target);
    } else {
      nonExclusionLinkedIds.add(edge.source);
      nonExclusionLinkedIds.add(edge.target);
    }
  }

  const onlyExcludedIds = new Set(
    [...excludedTargetIds].filter((id) => !nonExclusionLinkedIds.has(id)),
  );
  if (onlyExcludedIds.size === 0) {
    return graph;
  }

  return {
    nodes: graph.nodes.filter((node) => !onlyExcludedIds.has(node.id)),
    edges: graph.edges.filter((edge) => !onlyExcludedIds.has(edge.source) && !onlyExcludedIds.has(edge.target)),
  };
}

function blastRadiusForNodes(nodes: TenantNode[]): AdminImpactAnalysis['blastRadius'] {
  const counts = new Map<TenantNodeType, number>();
  for (const node of nodes) {
    if (impactNodeTypes.has(node.type)) {
      counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
    }
  }

  return {
    apps: counts.get('app') ?? 0,
    devices: counts.get('device') ?? 0,
    filters: counts.get('assignmentFilter') ?? 0,
    groups: counts.get('group') ?? 0,
    policies: policyNodeTypes.reduce((total, type) => total + (counts.get(type) ?? 0), 0),
    scopeTags: counts.get('scopeTag') ?? 0,
    users: counts.get('user') ?? 0,
  };
}

function summaryFor(
  selectedNode: TenantNode | undefined,
  blastRadius: AdminImpactAnalysis['blastRadius'],
  findingCount: number,
  excludedTargetCount = 0,
): string {
  const subject = selectedNode ? selectedNode.label : 'This loaded view';
  const excludedClause =
    excludedTargetCount > 0
      ? ` ${excludedTargetCount} excluded target${excludedTargetCount === 1 ? '' : 's'} reported separately.`
      : '';
  return `${subject} currently touches ${blastRadius.users} users, ${blastRadius.devices} devices, ${blastRadius.apps} apps, and ${blastRadius.policies} policies in the loaded graph.${excludedClause} ${findingCount} review signal${findingCount === 1 ? '' : 's'} found.`;
}

function incomingCounts(graph: TenantGraph): Map<string, number> {
  const counts = new Map<string, number>();
  for (const edge of graph.edges) {
    counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1);
  }
  return counts;
}

function outgoingCounts(graph: TenantGraph): Map<string, number> {
  const counts = new Map<string, number>();
  for (const edge of graph.edges) {
    counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1);
  }
  return counts;
}

function isBroadTarget(node: TenantNode | undefined): boolean {
  if (!node) {
    return false;
  }

  const label = node.label.toLowerCase();
  return node.metadata?.virtual === true || label === 'all users' || label === 'all devices';
}

function isRecentDate(value: string): boolean {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return false;
  }

  const days = Math.abs(Date.now() - timestamp) / 86_400_000;
  return days <= recentChangeWindowDays;
}

function formatDate(value: string): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return value;
  }

  return recentChangeDateFormatter.format(timestamp);
}

function addNeighbor(adjacency: Map<string, Set<string>>, source: string, target: string): void {
  const neighbors = adjacency.get(source) ?? new Set<string>();
  neighbors.add(target);
  adjacency.set(source, neighbors);
}

function dedupeFindings(findings: AdminFinding[]): AdminFinding[] {
  return [...new Map(findings.map((finding) => [finding.id, finding])).values()];
}

function severityRank(severity: AdminInsightSeverity): number {
  if (severity === 'critical') {
    return 0;
  }
  if (severity === 'warning') {
    return 1;
  }
  return 2;
}

function listOrNone(lines: string[]): string[] {
  return lines.length > 0 ? lines : ['- None in the loaded graph.'];
}
