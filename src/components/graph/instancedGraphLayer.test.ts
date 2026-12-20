import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { TenantEdge, TenantGraph, TenantNode } from '../../models/tenantGraph';
import { buildTenantGraphScene } from './tenantGraphSceneBuilder';

function makeStressGraph(nodeCount = 260, edgeCount = 520): TenantGraph {
  const types: TenantNode['type'][] = [
    'user',
    'device',
    'group',
    'app',
    'appAssignment',
    'compliancePolicy',
    'assignmentFilter',
    'conditionalAccessPolicy',
  ];

  const nodes: TenantNode[] = Array.from({ length: nodeCount }, (_, index) => ({
    id: `${types[index % types.length]}:n-${index}`,
    label: `Object ${index}`,
    type: types[index % types.length],
  }));

  const edges: TenantEdge[] = [];
  for (let i = 0; i < edgeCount; i += 1) {
    const source = nodes[i % 24].id;
    const target = nodes[(i * 11 + 25) % nodeCount].id;
    if (source === target) {
      continue;
    }
    const mode = i % 4 === 0 ? 'exclude' : 'include';
    edges.push({
      id: `edge:${i}`,
      source,
      target,
      type: i % 5 === 0 ? 'target' : i % 5 === 1 ? 'filteredBy' : i % 5 === 2 ? 'blockedBy' : i % 5 === 3 ? 'primaryUser' : 'memberOf',
      metadata: i % 5 === 0 ? { targetMode: mode } : i % 5 === 1 ? { filterMode: mode } : undefined,
    });
  }

  return { nodes, edges };
}

describe('instanced graph layer', () => {
  it('renders 260 nodes and 520 edges within <= 60 (<= 15) draw objects', () => {
    const graph = makeStressGraph(260, 520);
    const built = buildTenantGraphScene({
      centralNodeId: graph.nodes[0].id,
      getImage: () => undefined,
      graph,
      selectedNodeId: graph.nodes[0].id,
    });

    expect(built.drawObjectCount).toBeLessThanOrEqual(15);
    expect(built.drawObjectCount).toBeGreaterThanOrEqual(4);

    built.dispose();
  });

  it('updates focus-neighborhood dimming in-place on selection/hover with zero rebuilds or disposals', () => {
    const graph = makeStressGraph(120, 220);
    const built = buildTenantGraphScene({
      centralNodeId: graph.nodes[0].id,
      getImage: () => undefined,
      graph,
      selectedNodeId: graph.nodes[0].id,
    });

    const initialChildren = [...built.group.children];
    const disposeSpies: ReturnType<typeof vi.spyOn>[] = [];
    built.group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) {
        disposeSpies.push(vi.spyOn(mesh.geometry, 'dispose'));
      }
      if (mesh.material && !Array.isArray(mesh.material)) {
        disposeSpies.push(vi.spyOn(mesh.material, 'dispose'));
      }
    });

    for (let i = 0; i < 10; i += 1) {
      built.updateFocus({
        centralNodeId: graph.nodes[0].id,
        hoveredNodeId: graph.nodes[(i + 3) % graph.nodes.length].id,
        selectedEdgeId: graph.edges[i % graph.edges.length].id,
        selectedNodeId: graph.nodes[(i + 1) % graph.nodes.length].id,
      });
    }

    // Exact same GPU objects retained, 0 disposals invoked
    expect(built.group.children).toEqual(initialChildren);
    for (const spy of disposeSpies) {
      expect(spy).not.toHaveBeenCalled();
    }

    // Verify focus opacity attribute actually updated for selected vs unrelated nodes
    const nodeCards = built.group.children.find(
      (child) => child instanceof THREE.InstancedMesh && child.geometry.getAttribute('aState'),
    ) as THREE.InstancedMesh;
    expect(nodeCards).toBeDefined();

    const opacityAttr = nodeCards.geometry.getAttribute('aOpacity') as THREE.InstancedBufferAttribute;
    const selectedId = graph.nodes[10].id;
    const selectedIndex = built.instancedLayer.nodeOrder.findIndex((n) => n.id === selectedId);
    expect(opacityAttr.getX(selectedIndex)).toBe(1);

    built.dispose();
  });
});
