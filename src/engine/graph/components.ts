import type { Edge } from '../compile/compile';

/** Weakly connected components: a component label for every node. */
export function componentLabels(nodeCount: number, edges: readonly Edge[]): number[] {
  const parent = Array.from({ length: nodeCount }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  for (const { from, to } of edges) parent[find(from)] = find(to);

  const labels = new Map<number, number>();
  return parent.map((_, i) => {
    const root = find(i);
    let label = labels.get(root);
    if (label === undefined) {
      label = labels.size;
      labels.set(root, label);
    }
    return label;
  });
}

/**
 * Groups of events that depend on each other. Node 0 is absolute time, which is
 * a fixed value and not something two events can disagree through, so edges to
 * it join nothing: it gets group -1.
 *
 * A contradiction is a simple negative cycle. One that passes through node 0
 * visits it once, so the rest of it lies inside a single group.
 */
export function eventGroups(nodeCount: number, edges: readonly Edge[]): number[] {
  const between = edges.filter((e) => e.from !== 0 && e.to !== 0);
  return componentLabels(nodeCount, between).map((label) => label - 1);
}

/** The group an edge belongs to: that of whichever end is an event. */
export const edgeGroup = (groups: readonly number[], { from, to }: Edge) => groups[from || to]!;
