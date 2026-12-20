export type TopologyNodeKind = 'user' | 'device' | 'group' | 'app' | 'policy' | 'ca';

export type TopologyNode = {
  id: string;
  x: number;
  y: number;
  r: number;
  kind: TopologyNodeKind;
  layer: 'back' | 'front';
  hub?: boolean;
  hollowDashed?: boolean;
  label?: string;
  labelAlign?: 'center' | 'left' | 'right';
  labelDy?: number;
  pulseDelay?: string;
};

export type TopologyEdge = {
  id: string;
  from: string;
  to: string;
  layer: 'back' | 'front';
  bend?: number;
  tone: 'blue' | 'emerald' | 'violet' | 'cyan' | 'amber' | 'crimson';
  dashed?: boolean;
  flow?: boolean;
  flowDuration?: string;
  flowDelay?: string;
};

export type TopologyPill = {
  id: string;
  x: number;
  y: number;
  width: number;
  text: string;
  kind: TopologyNodeKind;
  anchorId: string;
  layer: 'back' | 'front';
};

export const TOPOLOGY_KIND_COLOR: Record<TopologyNodeKind, string> = {
  user: '#f59e0b',
  device: '#38bdf8',
  group: '#10b981',
  app: '#a855f7',
  policy: '#22d3ee',
  ca: '#f43f5e',
};

/**
 * 28 curated Tenant Graph constellation nodes arranged around the left, right, top, and bottom
 * flanks of the centered Sign-In card (viewBox 1440x900), keeping a calm halo behind the card.
 */
export const TOPOLOGY_NODES: readonly TopologyNode[] = [
  // ---- Left flank: Entra identity + Users + Groups + Devices ----
  { id: 'u-entra', x: 196, y: 214, r: 15, kind: 'user', layer: 'front', hub: true, label: 'Entra ID', labelDy: 28, pulseDelay: '0s' },
  { id: 'u-2', x: 96, y: 126, r: 9, kind: 'user', layer: 'back' },
  { id: 'u-3', x: 108, y: 318, r: 10, kind: 'user', layer: 'front' },
  { id: 'g-corp', x: 356, y: 292, r: 14, kind: 'group', layer: 'front', hub: true, label: 'All Corporate Users', labelDy: 27, pulseDelay: '1.8s' },
  { id: 'g-mdr', x: 254, y: 432, r: 11, kind: 'group', layer: 'front' },
  { id: 'g-left-far', x: 84, y: 468, r: 8.5, kind: 'group', layer: 'back' },
  { id: 'd-mdm', x: 224, y: 586, r: 14, kind: 'device', layer: 'front', hub: true, label: 'Intune MDM', labelDy: 27, pulseDelay: '3.2s' },
  { id: 'd-2', x: 112, y: 668, r: 9.5, kind: 'device', layer: 'back' },
  { id: 'd-3', x: 374, y: 544, r: 10.5, kind: 'device', layer: 'front' },
  { id: 'p-left', x: 342, y: 132, r: 10, kind: 'policy', layer: 'back' },
  { id: 'a-left', x: 422, y: 718, r: 10, kind: 'app', layer: 'front' },
  { id: 'u-low', x: 198, y: 786, r: 9, kind: 'user', layer: 'back' },

  // ---- Top arch (visible on both desktop 1440x900 and mobile 390x844) ----
  { id: 'g-top', x: 562, y: 116, r: 11.5, kind: 'group', layer: 'front' },
  { id: 'p-zt', x: 724, y: 84, r: 13.5, kind: 'policy', layer: 'front', hub: true, label: 'Zero Trust', labelDy: 26, pulseDelay: '2.4s' },
  { id: 'a-top', x: 886, y: 124, r: 11, kind: 'app', layer: 'front' },
  { id: 'd-top-back', x: 642, y: 186, r: 8, kind: 'device', layer: 'back' },

  // ---- Bottom arch (visible on both desktop 1440x900 and mobile 390x844) ----
  { id: 'd-bot', x: 576, y: 792, r: 11, kind: 'device', layer: 'front' },
  { id: 'p-bot', x: 734, y: 822, r: 12, kind: 'policy', layer: 'front' },
  { id: 'g-bot', x: 888, y: 774, r: 11, kind: 'group', layer: 'front' },
  { id: 'a-bot-back', x: 806, y: 732, r: 8, kind: 'app', layer: 'back' },

  // ---- Right flank: CA Policy + Exclusions + Apps + Policies ----
  { id: 'ca-main', x: 1106, y: 244, r: 15, kind: 'ca', layer: 'front', hub: true, hollowDashed: true, label: 'CA Policy', labelDy: 28, pulseDelay: '0.9s' },
  { id: 'ca-excl', x: 1268, y: 162, r: 11.5, kind: 'ca', layer: 'front', hollowDashed: true, label: 'Exclude', labelDy: 24 },
  { id: 'a-right', x: 1244, y: 368, r: 13.5, kind: 'app', layer: 'front' },
  { id: 'p-right', x: 1084, y: 454, r: 12.5, kind: 'policy', layer: 'front' },
  { id: 'd-right', x: 1344, y: 286, r: 9, kind: 'device', layer: 'back' },
  { id: 'g-right', x: 1326, y: 508, r: 10, kind: 'group', layer: 'back' },
  { id: 'a-low-r', x: 1178, y: 618, r: 12, kind: 'app', layer: 'front' },
  { id: 'p-low-r', x: 1044, y: 694, r: 10, kind: 'policy', layer: 'front' },
  { id: 'u-right', x: 1322, y: 726, r: 9.5, kind: 'user', layer: 'back' },
];

export const TOPOLOGY_EDGES: readonly TopologyEdge[] = [
  // Left flank cluster
  { id: 'e-1', from: 'u-2', to: 'u-entra', layer: 'back', tone: 'amber' },
  { id: 'e-2', from: 'u-3', to: 'u-entra', layer: 'front', tone: 'amber' },
  { id: 'e-3', from: 'u-entra', to: 'g-corp', layer: 'front', bend: -18, tone: 'emerald', flow: true, flowDuration: '7.5s', flowDelay: '0s' },
  { id: 'e-4', from: 'u-entra', to: 'p-left', layer: 'back', bend: -22, tone: 'cyan' },
  { id: 'e-5', from: 'u-3', to: 'g-mdr', layer: 'front', tone: 'emerald' },
  { id: 'e-6', from: 'g-corp', to: 'g-mdr', layer: 'front', tone: 'emerald' },
  { id: 'e-7', from: 'g-left-far', to: 'g-mdr', layer: 'back', tone: 'emerald' },
  { id: 'e-8', from: 'g-mdr', to: 'd-mdm', layer: 'front', bend: 14, tone: 'blue', flow: true, flowDuration: '8.2s', flowDelay: '1.1s' },
  { id: 'e-9', from: 'g-corp', to: 'd-3', layer: 'front', bend: 24, tone: 'blue' },
  { id: 'e-10', from: 'd-mdm', to: 'd-3', layer: 'front', tone: 'blue' },
  { id: 'e-11', from: 'd-mdm', to: 'd-2', layer: 'back', tone: 'blue' },
  { id: 'e-12', from: 'd-2', to: 'u-low', layer: 'back', tone: 'amber' },
  { id: 'e-13', from: 'd-mdm', to: 'a-left', layer: 'front', bend: 18, tone: 'violet' },
  { id: 'e-14', from: 'd-3', to: 'a-left', layer: 'front', tone: 'violet' },
  { id: 'e-15', from: 'g-left-far', to: 'd-2', layer: 'back', tone: 'blue', dashed: true },

  // Top arch & bridges
  { id: 'e-16', from: 'p-left', to: 'g-top', layer: 'back', bend: -16, tone: 'cyan' },
  { id: 'e-17', from: 'g-corp', to: 'g-top', layer: 'front', bend: -26, tone: 'emerald', flow: true, flowDuration: '9.4s', flowDelay: '0.6s' },
  { id: 'e-18', from: 'g-top', to: 'p-zt', layer: 'front', bend: -14, tone: 'cyan', flow: true, flowDuration: '6.8s', flowDelay: '2.0s' },
  { id: 'e-19', from: 'p-zt', to: 'a-top', layer: 'front', bend: -14, tone: 'violet', flow: true, flowDuration: '7.2s', flowDelay: '0.4s' },
  { id: 'e-20', from: 'g-top', to: 'd-top-back', layer: 'back', tone: 'blue' },
  { id: 'e-21', from: 'p-zt', to: 'd-top-back', layer: 'back', tone: 'cyan' },
  { id: 'e-22', from: 'a-top', to: 'ca-main', layer: 'front', bend: -22, tone: 'crimson', dashed: true, flow: true, flowDuration: '6.4s', flowDelay: '1.5s' },

  // Right flank cluster (CA Policy + Exclusions + Apps + Policies)
  { id: 'e-23', from: 'ca-main', to: 'ca-excl', layer: 'front', bend: -22, tone: 'crimson', dashed: true, flow: true, flowDuration: '5.6s', flowDelay: '0.2s' },
  { id: 'e-24', from: 'ca-main', to: 'a-right', layer: 'front', bend: 16, tone: 'violet', flow: true, flowDuration: '8.4s', flowDelay: '1.8s' },
  { id: 'e-25', from: 'ca-main', to: 'p-right', layer: 'front', bend: -14, tone: 'cyan' },
  { id: 'e-26', from: 'ca-excl', to: 'd-right', layer: 'back', tone: 'crimson', dashed: true },
  { id: 'e-27', from: 'a-right', to: 'd-right', layer: 'back', tone: 'blue' },
  { id: 'e-28', from: 'a-right', to: 'p-right', layer: 'front', tone: 'cyan' },
  { id: 'e-29', from: 'a-right', to: 'g-right', layer: 'back', tone: 'emerald' },
  { id: 'e-30', from: 'p-right', to: 'a-low-r', layer: 'front', bend: 18, tone: 'violet', flow: true, flowDuration: '8.8s', flowDelay: '2.6s' },
  { id: 'e-31', from: 'g-right', to: 'a-low-r', layer: 'back', tone: 'emerald' },
  { id: 'e-32', from: 'a-low-r', to: 'p-low-r', layer: 'front', tone: 'cyan' },
  { id: 'e-33', from: 'a-low-r', to: 'u-right', layer: 'back', tone: 'amber' },
  { id: 'e-34', from: 'p-right', to: 'p-low-r', layer: 'back', bend: -16, tone: 'cyan', dashed: true },

  // Bottom arch & bridges
  { id: 'e-35', from: 'a-left', to: 'd-bot', layer: 'front', bend: 18, tone: 'blue' },
  { id: 'e-36', from: 'd-bot', to: 'p-bot', layer: 'front', bend: 16, tone: 'cyan', flow: true, flowDuration: '7.8s', flowDelay: '0.9s' },
  { id: 'e-37', from: 'p-bot', to: 'g-bot', layer: 'front', bend: 16, tone: 'emerald' },
  { id: 'e-38', from: 'g-bot', to: 'p-low-r', layer: 'front', bend: 18, tone: 'cyan' },
  { id: 'e-39', from: 'p-bot', to: 'a-bot-back', layer: 'back', tone: 'violet' },
  { id: 'e-40', from: 'g-bot', to: 'a-bot-back', layer: 'back', tone: 'emerald' },
];

export const TOPOLOGY_PILLS: readonly TopologyPill[] = [
  { id: 'pill-devices', x: 350, y: 652, width: 92, text: '+24 Devices', kind: 'device', anchorId: 'd-3', layer: 'front' },
  { id: 'pill-policies', x: 1188, y: 746, width: 92, text: '+18 Policies', kind: 'policy', anchorId: 'p-low-r', layer: 'front' },
  { id: 'pill-apps', x: 1044, y: 118, width: 78, text: '+12 Apps', kind: 'app', anchorId: 'a-top', layer: 'front' },
];

const NODE_BY_ID = new Map(TOPOLOGY_NODES.map((node) => [node.id, node]));

export function edgePathD(edge: TopologyEdge): string {
  const from = NODE_BY_ID.get(edge.from);
  const to = NODE_BY_ID.get(edge.to);
  if (!from || !to) {
    return '';
  }
  if (!edge.bend) {
    return `M${from.x} ${from.y} L${to.x} ${to.y}`;
  }
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const cx = mx - (dy / len) * edge.bend;
  const cy = my + (dx / len) * edge.bend;
  return `M${from.x} ${from.y} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x} ${to.y}`;
}

export function pillAnchorPath(pill: TopologyPill): string {
  const anchor = NODE_BY_ID.get(pill.anchorId);
  if (!anchor) {
    return '';
  }
  return `M${anchor.x} ${anchor.y} L${pill.x} ${pill.y}`;
}
