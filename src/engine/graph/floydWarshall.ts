import type { Edge } from '../compile/compile';

/**
 * A square matrix stored row-major: d[from * n + to] is the shortest distance,
 * Infinity when there is no path. All finite values are exact integers.
 */
export type DistanceMatrix = Float64Array;

/** All-pairs shortest paths. The edges must contain no negative cycle. */
export function floydWarshall(n: number, edges: readonly Edge[]): DistanceMatrix {
  const d = new Float64Array(n * n).fill(Infinity);
  for (let i = 0; i < n; i++) d[i * n + i] = 0;
  for (const { from, to, weight } of edges) {
    const cell = from * n + to;
    if (weight < d[cell]!) d[cell] = weight;
  }

  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      const ik = d[i * n + k]!;
      if (ik === Infinity) continue;
      for (let j = 0; j < n; j++) {
        const through = ik + d[k * n + j]!;
        if (through < d[i * n + j]!) d[i * n + j] = through;
      }
    }
  }
  return d;
}

/**
 * Adds one edge to an already-closed matrix in O(n^2), in place.
 *
 * Returns false, leaving the matrix untouched, if the edge would close a
 * negative cycle. A shortest path never needs the new edge twice, so checking
 * every (i, j) through it once is enough.
 */
export function tightenEdge(d: DistanceMatrix, n: number, { from, to, weight }: Edge): boolean {
  if (d[to * n + from]! + weight < 0) return false;
  if (weight >= d[from * n + to]!) return true;

  for (let i = 0; i < n; i++) {
    const head = d[i * n + from]!;
    if (head === Infinity) continue;
    for (let j = 0; j < n; j++) {
      const through = head + weight + d[to * n + j]!;
      if (through < d[i * n + j]!) d[i * n + j] = through;
    }
  }
  return true;
}
