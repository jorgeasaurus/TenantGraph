import { useImperativeHandle, useRef, type Ref } from 'react';
import type { PositionedGraphLabel } from './graphLabelVisibility';

export type PositionedZoneHeader = {
  color: string;
  count?: number;
  id: string;
  label: string;
  x: number;
  y: number;
};

export type GraphLabelLayerHandle = {
  update: (labels: readonly PositionedGraphLabel[], zones: readonly PositionedZoneHeader[]) => void;
};

type GraphLabelLayerProps = {
  ref?: Ref<GraphLabelLayerHandle>;
};

const maxPooledLabels = 90;
const maxPooledZones = 16;

export function GraphLabelLayer({ ref }: GraphLabelLayerProps) {
  const labelHostRef = useRef<HTMLDivElement>(null);
  const zoneHostRef = useRef<HTMLDivElement>(null);
  const labelNodesRef = useRef<HTMLDivElement[]>([]);
  const zoneNodesRef = useRef<HTMLDivElement[]>([]);

  useImperativeHandle(
    ref,
    () => ({
      update: (labels, zones) => {
        syncZoneHeaders(zoneHostRef.current, zoneNodesRef.current, zones);
        syncNodeLabels(labelHostRef.current, labelNodesRef.current, labels);
      },
    }),
    [],
  );

  return (
    <div className="graph-label-layer" aria-hidden="true">
      <div className="graph-zone-label-layer" ref={zoneHostRef} />
      <div className="graph-node-label-layer" ref={labelHostRef} />
    </div>
  );
}

function syncZoneHeaders(
  host: HTMLDivElement | null,
  pool: HTMLDivElement[],
  zones: readonly PositionedZoneHeader[],
): void {
  if (!host) {
    return;
  }

  const count = Math.min(zones.length, maxPooledZones);
  while (pool.length < count) {
    const el = document.createElement('div');
    el.className = 'graph-zone-pill';
    const dot = document.createElement('span');
    dot.className = 'graph-zone-pill-dot';
    const text = document.createElement('span');
    text.className = 'graph-zone-pill-text';
    el.append(dot, text);
    host.appendChild(el);
    pool.push(el);
  }

  for (let i = 0; i < pool.length; i += 1) {
    const el = pool[i];
    if (i >= count) {
      if (el.style.display !== 'none') {
        el.style.display = 'none';
      }
      continue;
    }

    const zone = zones[i];
    const dot = el.firstChild as HTMLSpanElement;
    const text = el.lastChild as HTMLSpanElement;
    const nextText = zone.count !== undefined ? `${zone.label} (${zone.count})` : zone.label;

    if (el.style.display !== 'inline-flex') {
      el.style.display = 'inline-flex';
    }
    el.style.transform = `translate3d(${Math.round(zone.x)}px, ${Math.round(zone.y)}px, 0) translate(-50%, -50%)`;
    el.style.borderColor = zone.color;
    dot.style.backgroundColor = zone.color;
    if (text.textContent !== nextText) {
      text.textContent = nextText;
    }
  }
}

function syncNodeLabels(
  host: HTMLDivElement | null,
  pool: HTMLDivElement[],
  labels: readonly PositionedGraphLabel[],
): void {
  if (!host) {
    return;
  }

  const count = Math.min(labels.length, maxPooledLabels);
  while (pool.length < count) {
    const el = document.createElement('div');
    el.className = 'graph-html-label';

    const row = document.createElement('div');
    row.className = 'graph-html-label-row';

    const dot = document.createElement('span');
    dot.className = 'graph-html-label-dot';

    const title = document.createElement('span');
    title.className = 'graph-html-label-title';

    const badge = document.createElement('span');
    badge.className = 'graph-html-label-badge';

    row.append(dot, title, badge);

    const subtitle = document.createElement('span');
    subtitle.className = 'graph-html-label-subtitle';

    el.append(row, subtitle);
    host.appendChild(el);
    pool.push(el);
  }

  for (let i = 0; i < pool.length; i += 1) {
    const el = pool[i];
    if (i >= count) {
      if (el.style.display !== 'none') {
        el.style.display = 'none';
      }
      continue;
    }

    const label = labels[i];
    const row = el.firstChild as HTMLDivElement;
    const dot = row.children[0] as HTMLSpanElement;
    const title = row.children[1] as HTMLSpanElement;
    const badge = row.children[2] as HTMLSpanElement;
    const subtitle = el.lastChild as HTMLSpanElement;

    if (el.style.display !== 'flex') {
      el.style.display = 'flex';
    }
    el.style.transform = `translate3d(${label.x}px, ${label.y}px, 0)`;
    el.style.maxWidth = `${label.width}px`;
    el.style.opacity = String(label.opacity);
    el.dataset.selected = label.selected ? 'true' : 'false';
    el.dataset.hovered = label.hovered ? 'true' : 'false';
    el.style.borderColor = label.selected
      ? '#f8fbff'
      : label.hovered
        ? label.accentColor
        : 'rgba(148, 163, 184, 0.32)';
    dot.style.backgroundColor = label.accentColor;

    if (title.textContent !== label.text) {
      title.textContent = label.text;
    }

    if (label.badge) {
      if (badge.style.display !== 'inline-flex') {
        badge.style.display = 'inline-flex';
      }
      if (badge.textContent !== label.badge) {
        badge.textContent = label.badge;
      }
      badge.dataset.tone = label.badgeTone ?? 'info';
    } else if (badge.style.display !== 'none') {
      badge.style.display = 'none';
    }

    if (label.subtitle) {
      if (subtitle.style.display !== 'block') {
        subtitle.style.display = 'block';
      }
      if (subtitle.textContent !== label.subtitle) {
        subtitle.textContent = label.subtitle;
      }
    } else if (subtitle.style.display !== 'none') {
      subtitle.style.display = 'none';
    }
  }
}
