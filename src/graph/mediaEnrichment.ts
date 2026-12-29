import type { TenantGraph, TenantGraphResult, TenantNode } from '../models/tenantGraph';
import { nodeApiId } from '../utils/graphUtils';
import type { GraphClient } from './client';

type MediaSpec = {
  concurrency: number;
  fetch: (client: GraphClient, node: TenantNode) => Promise<string | undefined>;
  limit: number;
  matches: (node: TenantNode) => boolean;
};

const userPhotoSize = '48x48';
const userPhotoLimit = 32;
const userPhotoConcurrency = 6;

export async function hydrateResultMedia(
  client: GraphClient,
  result: TenantGraphResult,
): Promise<TenantGraphResult> {
  return {
    ...result,
    graph: await hydrateGraphMedia(client, result.graph),
  };
}

async function hydrateGraphMedia(client: GraphClient, graph: TenantGraph): Promise<TenantGraph> {
  return hydrateNodeMedia(client, graph, userPhotoSpec());
}

function userPhotoSpec(): MediaSpec {
  return {
    concurrency: userPhotoConcurrency,
    limit: userPhotoLimit,
    matches: (node) => node.type === 'user' && !node.iconDataUrl,
    fetch: async (client, node) => {
      const photo = await client.getDataUrl(
        `/users/${encodeURIComponent(nodeApiId(node))}/photos/${userPhotoSize}/$value`,
      );
      return isImageSource(photo) ? photo : undefined;
    },
  };
}

async function hydrateNodeMedia(
  client: GraphClient,
  graph: TenantGraph,
  spec: MediaSpec,
): Promise<TenantGraph> {
  const nodes = graph.nodes.filter(spec.matches).slice(0, spec.limit);
  if (nodes.length === 0) {
    return graph;
  }

  const mediaByNodeId = new Map<string, string>();
  const workerCount = Math.min(Math.max(1, spec.concurrency), nodes.length);
  let nextIndex = 0;

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < nodes.length) {
        const node = nodes[nextIndex];
        nextIndex += 1;
        try {
          const media = await spec.fetch(client, node);
          if (media) {
            mediaByNodeId.set(node.id, media);
          }
        } catch {
          // Optional media hydration failures must never fail graph loading.
        }
      }
    }),
  );

  if (mediaByNodeId.size === 0) {
    return graph;
  }

  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      const iconDataUrl = mediaByNodeId.get(node.id);
      return iconDataUrl ? { ...node, iconDataUrl } : node;
    }),
  };
}

function isImageSource(value: string): boolean {
  return value.startsWith('data:image/') || /^\/[\w./-]+\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(value);
}
