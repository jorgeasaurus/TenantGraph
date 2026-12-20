/// <reference types="vite/client" />

interface TenantGraphDebugLabelBox {
  readonly faded: boolean;
  readonly height: number;
  readonly nodeId: string;
  readonly opacity: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

interface TenantGraphDebugTelemetry {
  readonly cameraDistance: number;
  readonly cameraZoom?: number;
  readonly canvasHeight: number;
  readonly canvasWidth: number;
  readonly edgeCount: number;
  readonly fadedLabelCount: number;
  readonly frameCount: number;
  readonly geometries: number;
  readonly labelBoxes: readonly TenantGraphDebugLabelBox[];
  readonly labelOverlapCount?: number;
  readonly layoutMode?: 'hopRing' | 'causalFlow';
  readonly lines: number;
  readonly maxExistingDisplacement?: number;
  readonly medianExistingDisplacement?: number;
  readonly nodeCount: number;
  readonly points: number;
  readonly rebuildCount?: number;
  readonly renderCalls: number;
  readonly renderer: {
    readonly info: {
      readonly memory: {
        readonly geometries: number;
        readonly textures: number;
      };
      readonly render: {
        readonly calls: number;
        readonly frame: number;
        readonly lines: number;
        readonly points: number;
        readonly triangles: number;
      };
    };
  };
  readonly textures: number;
  readonly tilt25D?: boolean;
  readonly totalLabelCount: number;
  readonly triangles: number;
  readonly visibleLabelCount: number;
}

interface Window {
  __TENANT_GRAPH_DEBUG__?: TenantGraphDebugTelemetry;
}
