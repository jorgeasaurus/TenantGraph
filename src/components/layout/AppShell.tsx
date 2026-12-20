import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Info } from 'lucide-react';
import type { GraphClient } from '../../graph/client';
import { signInLogSubject } from '../../graph/signInLogs';
import type { TenantNode } from '../../models/tenantGraph';
import { investigationSummaryJson, investigationSummaryText } from '../../utils/adminInsights';
import { commandShortcutLabel } from '../../utils/platformShortcut';
import { QuickStartBar, type QuickStartScenarioId } from '../demo/QuickStartBar';
import { SampleTenantGuide } from '../demo/SampleTenantGuide';
import type { SampleGuideStep } from '../demo/sampleGuideSteps';
import { hasSeenWalkthrough, markWalkthroughSeen } from '../demo/walkthroughStorage';
import { InspectorDrawer } from '../details/InspectorDrawer';
import { useSignInInvestigation } from '../details/useSignInInvestigation';
import { GraphOverlays } from '../graph/GraphOverlays';
import {
  TenantGraphCanvas,
  type TenantGraphCanvasHandle,
  type TenantGraphCanvasStats,
} from '../graph/TenantGraphCanvas';
import { CommandOmnibox } from './CommandOmnibox';
import { LeftDrawer } from './LeftDrawer';
import { isTextEntryTarget } from './omniboxItems';
import { Toolbar } from './Toolbar';
import { useTenantGraphWorkspace } from './useTenantGraphWorkspace';
import { useWorkspaceMotion } from './useWorkspaceMotion';

type AppShellProps = {
  accountName: string;
  client: GraphClient;
  disableAutoWalkthrough?: boolean;
  isSampleTenant?: boolean;
  walkthroughStorageKey?: string;
  onSignOut: () => void;
};

type ToastMessage = {
  id: number;
  text: string;
  tone: 'success' | 'info' | 'error';
};

export function AppShell({
  accountName,
  client,
  disableAutoWalkthrough = false,
  isSampleTenant = false,
  walkthroughStorageKey,
  onSignOut,
}: AppShellProps) {
  const canvasRef = useRef<TenantGraphCanvasHandle>(null);
  const [sampleGuideOpen, setSampleGuideOpen] = useState(false);
  const autoWalkthroughKeyRef = useRef<string | null>(null);
  const effectiveWalkthroughKey = walkthroughStorageKey ?? (isSampleTenant ? 'sample' : accountName);
  const [quickStartDismissed, setQuickStartDismissed] = useState(false);
  const [canvasStats, setCanvasStats] = useState<TenantGraphCanvasStats | null>(null);
  const [resetVersion, setResetVersion] = useState(0);
  const [isDesktopViewport, setIsDesktopViewport] = useState(
    () => typeof window === 'undefined' || window.innerWidth > 980,
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const { actions, derived, state } = useTenantGraphWorkspace(client);
  const activePathNodeIds = useMemo(() => {
    if ((!state.pathTargetId && !state.pinnedPathSourceId) || !derived.readablePath || derived.readablePath.steps.length === 0) {
      return undefined;
    }
    return [
      derived.readablePath.steps[0].from.id,
      ...derived.readablePath.steps.map((step) => step.to.id),
    ];
  }, [derived.readablePath, state.pathTargetId, state.pinnedPathSourceId]);
  const effectiveLayoutMode =
    state.viewMode === 'flow' ? 'causalFlow' : state.layoutMode;
  const hasInspectorTarget = Boolean(derived.selectedNode || derived.selectedEdge);
  const effectiveInspectorOpen = state.inspectorOpen && hasInspectorTarget;
  const signInInvestigation = useSignInInvestigation(
    client,
    derived.selectedEdge ? undefined : derived.selectedNode,
    {
      autoLoad:
        effectiveInspectorOpen &&
        state.inspectorTab === 'signins' &&
        (!sampleGuideOpen || isSampleTenant),
    },
  );
  const shortcutHint = commandShortcutLabel();
  const shellRef = useWorkspaceMotion({
    inspectorOpen: effectiveInspectorOpen,
    loading: Boolean(state.loading || state.busyNodeId),
    selectedNodeId: state.selectedNodeId,
  });

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const onResize = () => setIsDesktopViewport(window.innerWidth > 980);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (state.inspectorOpen && !hasInspectorTarget) {
      actions.closeInspector();
    }
  }, [actions, hasInspectorTarget, state.inspectorOpen]);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimerRef.current !== undefined) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = undefined;
    }, 2400);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== undefined) {
        window.clearTimeout(toastTimerRef.current);
      }
    },
    [],
  );

  const copyToClipboard = useCallback(
    async (text: string, label: string): Promise<boolean> => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const input = document.createElement('textarea');
          input.value = text;
          input.style.position = 'fixed';
          input.style.opacity = '0';
          document.body.appendChild(input);
          input.select();
          const copied = document.execCommand('copy');
          input.remove();
          if (!copied) {
            throw new Error('Copy command was rejected');
          }
        }
        showToast(`${label} copied to clipboard`, 'success');
        return true;
      } catch {
        showToast(`Could not copy ${label.toLowerCase()} to clipboard`, 'error');
        return false;
      }
    },
    [showToast],
  );

  const copyEvidence = useCallback(() => {
    const markdown = investigationSummaryText(
      state.graph,
      derived.selectedNode,
      derived.adminImpact,
      derived.evidenceContext,
    );
    return copyToClipboard(markdown, 'Investigation evidence (Markdown)');
  }, [copyToClipboard, derived.adminImpact, derived.evidenceContext, derived.selectedNode, state.graph]);

  const copyEvidenceJson = useCallback(() => {
    const json = investigationSummaryJson(
      state.graph,
      derived.selectedNode,
      derived.adminImpact,
      derived.evidenceContext,
    );
    return copyToClipboard(json, 'Investigation evidence (JSON)');
  }, [copyToClipboard, derived.adminImpact, derived.evidenceContext, derived.selectedNode, state.graph]);

  const copyTenantEvidence = useCallback(() => {
    const markdown = investigationSummaryText(state.graph, undefined, derived.tenantHygiene);
    return copyToClipboard(markdown, 'Tenant hygiene evidence (Markdown)');
  }, [copyToClipboard, derived.tenantHygiene, state.graph]);

  const copyTenantEvidenceJson = useCallback(() => {
    const json = investigationSummaryJson(state.graph, undefined, derived.tenantHygiene);
    return copyToClipboard(json, 'Tenant hygiene evidence (JSON)');
  }, [copyToClipboard, derived.tenantHygiene, state.graph]);

  const runQuickStartScenario = useCallback(
    (scenario: QuickStartScenarioId) => {
      setQuickStartDismissed(true);

      if (scenario === 'broadAssignments') {
        const targetNode =
          state.graph.nodes.find((node) => /kier keeper/i.test(node.label)) ??
          state.graph.nodes.find((node) => node.type === 'group' && /all users|all devices/i.test(node.label)) ??
          state.graph.nodes.find((node) => node.type === 'app') ??
          state.graph.nodes[0];

        if (targetNode) {
          actions.selectNode(targetNode.id, { openInspector: true, tab: 'overview', expandDepth: 2 });
        } else {
          actions.setViewMode('hygiene');
        }
        return;
      }

      if (scenario === 'blockedSignIn') {
        const userNode =
          state.graph.nodes.find((node) => node.type === 'user' && /mark/i.test(node.label)) ??
          state.graph.nodes.find((node) => node.type === 'user') ??
          state.graph.nodes[0];

        actions.setViewMode('flow');
        if (userNode) {
          actions.selectNode(userNode.id, { openInspector: true, tab: 'signins' });
        } else {
          actions.openInspector('signins');
        }
        return;
      }

      // tracePolicyPath
      const sourceNode =
        state.graph.nodes.find((node) => node.type === 'user' && /mark/i.test(node.label)) ??
        state.graph.nodes.find((node) => node.type === 'user') ??
        state.graph.nodes[0];

      actions.setDepth(2);
      actions.setViewMode('flow');
      if (sourceNode) {
        actions.selectNode(sourceNode.id, { openInspector: true, tab: 'path', expandDepth: 2 });
      } else {
        actions.openInspector('path');
      }
    },
    [actions, state.graph.nodes],
  );

  const triggerNodeExpand = useCallback(
    (node: TenantNode) => {
      if (canvasRef.current) {
        canvasRef.current.expandNode(node.id);
      } else {
        void actions.expandNode(node);
      }
    },
    [actions],
  );

  const resetGraph = useCallback(() => {
    setResetVersion((current) => current + 1);
    void actions.loadGraph().finally(() => {
      canvasRef.current?.resetView();
    });
  }, [actions]);

  useEffect(() => {
    if (
      disableAutoWalkthrough ||
      state.loading ||
      state.graph.nodes.length === 0 ||
      state.omniboxOpen ||
      autoWalkthroughKeyRef.current === effectiveWalkthroughKey
    ) {
      return undefined;
    }

    if (hasSeenWalkthrough(effectiveWalkthroughKey)) {
      autoWalkthroughKeyRef.current = effectiveWalkthroughKey;
      return undefined;
    }

    const frame = window.requestAnimationFrame(() => {
      if (state.omniboxOpen || hasOpenModalDialog()) {
        return;
      }
      autoWalkthroughKeyRef.current = effectiveWalkthroughKey;
      markWalkthroughSeen(effectiveWalkthroughKey);
      setSampleGuideOpen(true);
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [
    disableAutoWalkthrough,
    effectiveWalkthroughKey,
    state.graph.nodes.length,
    state.loading,
    state.omniboxOpen,
  ]);

  const closeWalkthrough = useCallback(() => {
    markWalkthroughSeen(effectiveWalkthroughKey);
    setSampleGuideOpen(false);
  }, [effectiveWalkthroughKey]);

  const handleGuideStepChange = useCallback(
    (stepId: SampleGuideStep['id']) => {
      if (stepId === 'orientation' || stepId === 'search' || stepId === 'return') {
        if (state.leftDrawerTab) {
          actions.closeLeftDrawer();
        }
        if (effectiveInspectorOpen) {
          actions.closeInspector();
        }
        return;
      }

      if (stepId === 'filters' || stepId === 'relationships') {
        if (state.leftDrawerTab !== 'filters') {
          actions.toggleLeftDrawer('filters');
        }
        return;
      }

      if (stepId === 'details' || stepId === 'path' || stepId === 'signins') {
        const targetTab =
          stepId === 'details' ? 'overview' : stepId === 'path' ? 'path' : 'signins';
        const currentSelected = derived.selectedNode;
        const needsSignInSubject = stepId === 'signins' && !signInLogSubject(currentSelected);
        if (!currentSelected || needsSignInSubject) {
          const fallbackNode =
            (stepId === 'signins'
              ? state.graph.nodes.find((node) => node.type === 'user' && /mark/i.test(node.label)) ??
                state.graph.nodes.find((node) => Boolean(signInLogSubject(node)))
              : undefined) ?? state.graph.nodes[0];
          if (fallbackNode) {
            actions.selectNode(fallbackNode.id, { openInspector: true, tab: targetTab });
            return;
          }
        }
        actions.openInspector(targetTab);
      }
    },
    [actions, derived.selectedNode, effectiveInspectorOpen, state.graph.nodes, state.leftDrawerTab],
  );

  // Global keyboard shortcuts (Cmd/Ctrl+K, /, Esc layered dismiss, history, inspector tabs, copy evidence)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (event.repeat) {
          return;
        }
        event.preventDefault();
        actions.setOmniboxOpen(!state.omniboxOpen);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'c') {
        if (event.repeat) {
          return;
        }
        event.preventDefault();
        void copyEvidence();
        return;
      }

      if (event.key === 'Escape') {
        if (state.omniboxOpen) {
          event.preventDefault();
          actions.setOmniboxOpen(false);
          return;
        }
        if (sampleGuideOpen) {
          event.preventDefault();
          closeWalkthrough();
          return;
        }
        if (effectiveInspectorOpen) {
          event.preventDefault();
          actions.closeInspector();
          return;
        }
        if (state.leftDrawerTab) {
          event.preventDefault();
          actions.closeLeftDrawer();
          return;
        }
        if (state.legendOpen) {
          event.preventDefault();
          actions.toggleLegend();
          return;
        }
        if (state.focusDepth > 0) {
          event.preventDefault();
          actions.setFocusDepth(0);
          return;
        }
        return;
      }

      if (
        event.repeat ||
        state.omniboxOpen ||
        sampleGuideOpen ||
        hasOpenModalDialog() ||
        isTextEntryTarget(target)
      ) {
        return;
      }

      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        actions.navigateBack();
        return;
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        actions.navigateForward();
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const key = event.key.toLowerCase();
      if (event.key === '/') {
        event.preventDefault();
        actions.setOmniboxOpen(true);
      } else if (event.key === '[') {
        event.preventDefault();
        actions.navigateBack();
      } else if (event.key === ']') {
        event.preventDefault();
        actions.navigateForward();
      } else if (key === 'f') {
        event.preventDefault();
        canvasRef.current?.fitView();
      } else if (key === 'r') {
        event.preventDefault();
        canvasRef.current?.resetView();
      } else if (key === 'l') {
        event.preventDefault();
        actions.toggleLegend();
      } else if (key === 'e' && derived.selectedNode) {
        event.preventDefault();
        actions.openInspector('overview');
        triggerNodeExpand(derived.selectedNode);
      } else if (key === 'p' && derived.selectedNode) {
        event.preventDefault();
        actions.openInspector('path');
      } else if (key === 's' && derived.selectedNode) {
        event.preventDefault();
        actions.openInspector('signins');
      } else if (key === 'c') {
        event.preventDefault();
        void copyEvidence();
      } else if (effectiveInspectorOpen && !derived.selectedEdge && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault();
        const tabs = ['overview', 'relationships', 'path', 'signins'] as const;
        actions.setInspectorTab(tabs[Number(event.key) - 1]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    actions,
    closeWalkthrough,
    copyEvidence,
    derived.selectedEdge,
    derived.selectedNode,
    effectiveInspectorOpen,
    sampleGuideOpen,
    state.focusDepth,
    state.leftDrawerTab,
    state.legendOpen,
    state.omniboxOpen,
    triggerNodeExpand,
  ]);

  const inspectorExpansion = useMemo(() => {
    const base = derived.selectedExpansion;
    if (
      derived.selectedNode &&
      !base.canExpand &&
      canvasStats &&
      !canvasStats.selectedCanvasExpanded &&
      derived.uncappedVisibleGraph.edges.some(
        (edge) => edge.source === derived.selectedNode?.id || edge.target === derived.selectedNode?.id,
      )
    ) {
      return {
        canExpand: true,
        label: 'Expand on canvas',
      };
    }
    return base;
  }, [canvasStats, derived.selectedExpansion, derived.selectedNode, derived.uncappedVisibleGraph.edges]);

  return (
    <div className="app-shell canvas-first-shell" ref={shellRef}>
      <Toolbar
        accountName={accountName}
        activeFilterCount={derived.activeFilterCount}
        breadcrumbs={derived.breadcrumbs}
        breadcrumbStartIndex={derived.breadcrumbStartIndex}
        canGoBack={derived.canGoBack}
        canGoForward={derived.canGoForward}
        hygieneCriticalCount={derived.hygieneCounts.critical}
        hygieneWarningCount={derived.hygieneCounts.warning}
        inspectorOpen={effectiveInspectorOpen}
        isSampleTenant={isSampleTenant}
        leftDrawerTab={state.leftDrawerTab}
        loading={Boolean(state.loading || state.busyNodeId)}
        searchTerm={state.searchTerm}
        viewMode={state.viewMode}
        onJumpHistory={actions.jumpHistory}
        onNavigateBack={actions.navigateBack}
        onNavigateForward={actions.navigateForward}
        onOpenGuide={() => setSampleGuideOpen(true)}
        onOpenOmnibox={() => actions.setOmniboxOpen(true)}
        onSetViewMode={actions.setViewMode}
        onSignOut={onSignOut}
        onToggleInspector={() =>
          effectiveInspectorOpen ? actions.closeInspector() : actions.openInspector()
        }
        onToggleLeftDrawer={actions.toggleLeftDrawer}
      />

      <main className="graph-stage canvas-first-stage">
        <div className="graph-viewport">
          <div className="graph-selection-wave" aria-hidden="true">
            <span />
          </div>
          {state.permissionError && (
            <div className="state-banner permission-state" role="status">
              Missing permission or Intune access: {state.permissionError}
            </div>
          )}
          {state.error && (
            <div className="state-banner error-state" role="alert">
              {state.error}
            </div>
          )}
          {!state.loading && derived.uncappedVisibleGraph.nodes.length === 0 && (
            <div className="empty-state">
              <h2>No graph data</h2>
              <p>Press {shortcutHint} to search for an Intune object or reset active filters.</p>
              {derived.activeFilterCount > 0 && (
                <button type="button" className="secondary-action compact-action" onClick={actions.resetFilters}>
                  Reset Filters
                </button>
              )}
            </div>
          )}
          <TenantGraphCanvas
            ref={canvasRef}
            activePathNodeIds={activePathNodeIds}
            centralNodeId={state.centralNodeId}
            data-guide="graph-canvas"
            graph={derived.uncappedVisibleGraph}
            layoutMode={effectiveLayoutMode}
            resetVersion={resetVersion}
            rightInsetPx={effectiveInspectorOpen && isDesktopViewport ? 360 : 0}
            seedNodeIds={state.seedNodeIds}
            seedVersion={state.seedVersion}
            selectedEdgeId={state.selectedEdgeId}
            selectedNodeId={state.selectedNodeId}
            onCanvasNotice={(message) => showToast(message, 'info')}
            onCanvasStatsChange={setCanvasStats}
            onClearSelection={actions.clearSelection}
            onExpandNode={(nodeId) => {
              const target = state.graph.nodes.find((candidate) => candidate.id === nodeId);
              if (target) {
                void actions.expandNode(target);
              }
            }}
            onOpenInspector={() => actions.openInspector()}
            onSelectEdge={actions.selectEdge}
            onSelectNode={(nodeId, options) =>
              actions.selectNode(nodeId, { openInspector: options?.openInspector })
            }
          />
          <GraphOverlays
            activeFilterCount={derived.activeFilterCount}
            canCenterSelected={Boolean(state.selectedNodeId && state.selectedNodeId !== state.centralNodeId)}
            edgeCount={canvasStats?.edgeCount ?? derived.uncappedVisibleGraph.edges.length}
            hygieneCriticalCount={derived.hygieneCounts.critical}
            hygieneWarningCount={derived.hygieneCounts.warning}
            legendOpen={state.legendOpen}
            loading={Boolean(state.loading || state.busyNodeId)}
            nodeCount={canvasStats?.nodeCount ?? derived.uncappedVisibleGraph.nodes.length}
            totalNodeCount={derived.uncappedVisibleGraph.nodes.length}
            onCenterSelected={() => state.selectedNodeId && actions.centerOnNode(state.selectedNodeId)}
            onFitGraph={() => canvasRef.current?.fitView()}
            onOpenHygiene={() => actions.toggleLeftDrawer('hygiene')}
            onRelayout={() => canvasRef.current?.relayout()}
            onResetFilters={actions.resetFilters}
            onResetGraph={resetGraph}
            onResetView={() => canvasRef.current?.resetView()}
            onToggleLegend={actions.toggleLegend}
            onZoomIn={() => canvasRef.current?.zoomBy(1.25)}
            onZoomOut={() => canvasRef.current?.zoomBy(0.8)}
          />
          {isSampleTenant && (
            <QuickStartBar
              visible={
                !quickStartDismissed &&
                !sampleGuideOpen &&
                !state.loading &&
                !effectiveInspectorOpen &&
                !state.leftDrawerTab
              }
              onDismiss={() => setQuickStartDismissed(true)}
              onRunScenario={runQuickStartScenario}
            />
          )}
          {state.loading && (
            <div className="loading-state" role="status">
              {state.loading}
            </div>
          )}
        </div>

        <LeftDrawer
          activeLens={state.activeLens}
          activeTab={state.leftDrawerTab}
          clusterSummaries={derived.readableClusterSummaries}
          depth={state.depth}
          focusDepth={state.focusDepth}
          permissionError={state.permissionError}
          relationshipFilter={state.relationshipFilter}
          tenantHygiene={derived.tenantHygiene}
          typeFilter={state.typeFilter}
          viewMode={state.viewMode}
          warnings={state.warnings}
          onApplyLens={actions.applyQuickLens}
          onClose={actions.closeLeftDrawer}
          onCopyTenantEvidence={() => void copyTenantEvidence()}
          onCopyTenantEvidenceJson={() => void copyTenantEvidenceJson()}
          onResetFilters={actions.resetFilters}
          onSelectCluster={actions.selectCluster}
          onSelectFindingNode={(nodeId) => actions.selectNode(nodeId, { openInspector: true, tab: 'overview' })}
          onSetDepth={actions.setDepth}
          onSetFocusDepth={actions.setFocusDepth}
          onSetViewMode={actions.setViewMode}
          onSwitchTab={(tab) => {
            if (state.leftDrawerTab !== tab) {
              actions.toggleLeftDrawer(tab);
            }
          }}
          onToggleRelationship={actions.toggleRelationship}
          onToggleType={actions.toggleType}
        />

        {effectiveInspectorOpen && (
          <InspectorDrawer
            activeTab={state.inspectorTab}
            adminImpact={derived.adminImpact}
            busy={derived.selectedNode?.id === state.busyNodeId}
            client={client}
            depth={state.depth}
            edge={derived.selectedEdge}
            expansion={inspectorExpansion}
            graph={derived.uncappedVisibleGraph}
            impactMetrics={derived.selectedImpact}
            path={derived.readablePath}
            pathCandidates={derived.readablePathTargetCandidates}
            pathSourceNode={derived.pathSourceNode}
            readableSummary={derived.selectedReadableSummary}
            selectedNode={derived.selectedNode}
            selectedPathTargetId={derived.resolvedPathTargetId}
            signInInvestigation={signInInvestigation}
            onClearPath={actions.clearPath}
            onClose={actions.closeInspector}
            onCopyEvidence={copyEvidence}
            onCopyEvidenceJson={copyEvidenceJson}
            onCopyText={(value, label) => copyToClipboard(value, label)}
            onExpand={() => {
              if (derived.selectedNode) {
                triggerNodeExpand(derived.selectedNode);
              }
            }}
            onFocusPathStep={actions.focusPathStep}
            onPathTargetChange={actions.setPathTarget}
            onProjectSignInEvent={actions.projectSignInEvent}
            onSelectNode={(nodeId) => actions.selectNode(nodeId, { openInspector: true })}
            onSetDepth={actions.setDepth}
            onTabChange={actions.setInspectorTab}
          />
        )}
      </main>

      <CommandOmnibox
        allNodes={state.graph.nodes}
        depth={state.depth}
        focusDepth={state.focusDepth}
        open={state.omniboxOpen}
        relationshipFilter={state.relationshipFilter}
        results={derived.searchResults}
        searchTerm={state.searchTerm}
        searching={state.searching}
        selectedNode={derived.selectedNode}
        typeFilter={state.typeFilter}
        viewMode={state.viewMode}
        onApplyLens={actions.applyQuickLens}
        onClose={() => actions.setOmniboxOpen(false)}
        onCopyEvidence={() => void copyEvidence()}
        onFitGraph={() => canvasRef.current?.fitView()}
        onOpenSignIns={() => actions.openInspector('signins')}
        onPinPath={actions.pinPath}
        onResetFilters={actions.resetFilters}
        onResetGraph={resetGraph}
        onResetView={() => canvasRef.current?.resetView()}
        onRunSearch={actions.runSearch}
        onSearchTermChange={actions.setSearchTerm}
        onSelectNode={actions.selectNode}
        onSetDepth={actions.setDepth}
        onSetFocusDepth={actions.setFocusDepth}
        onSetViewMode={actions.setViewMode}
        onToggleRelationship={actions.toggleRelationship}
        onToggleZoneTypes={actions.toggleZoneTypes}
      />

      <SampleTenantGuide
        isSampleTenant={isSampleTenant}
        open={sampleGuideOpen}
        onClose={closeWalkthrough}
        onStepChange={handleGuideStepChange}
      />

      <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
        {toast && (
          <div key={toast.id} className={`shell-toast tone-${toast.tone}`}>
            {toast.tone === 'success' ? <Check size={15} aria-hidden="true" /> : <Info size={15} aria-hidden="true" />}
            <span>{toast.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function hasOpenModalDialog(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}
