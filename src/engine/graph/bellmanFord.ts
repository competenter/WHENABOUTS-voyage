import type { Edge } from '../compile/compile';

export type BellmanFordResult =
  | { cycle: null; potentials: number[] }
  | { cycle: Edge[]; potentials: null };

/**
 * Bellman-Ford from a virtual source joined to every node with weight 0.
 *
 * With no negative cycle, `potentials` satisfies every edge, so it is one valid
 * assignment of times. Otherwise `cycle` is a simple negative cycle, in order.
 */
export function bellmanFord(nodeCount: number, edges: readonly Edge[]): BellmanFordResult {
  const dist = new Array<number>(nodeCount).fill(0);
  const pred = new Array<Edge | undefined>(nodeCount).fill(undefined);

  let relaxed = -1;
  for (let pass = 0; pass < nodeCount; pass++) {
    relaxed = -1;
    for (const edge of edges) {
      const candidate = dist[edge.from]! + edge.weight;
      if (candidate < dist[edge.to]!) {
        dist[edge.to] = candidate;
        pred[edge.to] = edge;
        relaxed = edge.to;
      }
    }
    if (relaxed === -1) return { cycle: null, potentials: dist };
  }

  // Still relaxing after nodeCount passes. Stepping back nodeCount predecessors
  // from the last relaxed node is guaranteed to land inside a cycle.
  let node = relaxed;
  for (let i = 0; i < nodeCount; i++) node = pred[node]!.from;

  const cycle: Edge[] = [];
  let current = node;
  do {
    const edge = pred[current]!;
    cycle.push(edge);
    current = edge.from;
  } while (current !== node);
  cycle.reverse();

  return { cycle, potentials: null };
}
