/// <reference types="vite/client" />

interface TenantGraphDebugTelemetry {
  readonly aggregateCount: number;
  readonly canvasMode: 'svg-d3-force';
  readonly edgeCount: number;
  readonly layoutMode: 'auto' | 'hopRing' | 'causalFlow';
  readonly nodeCount: number;
  readonly pinnedCount: number;
  readonly totalLoadedNodes: number;
  readonly visibleLabelCount: number;
  readonly zoom: number;
}

interface Window {
  __TENANT_GRAPH_DEBUG__?: TenantGraphDebugTelemetry;
}
