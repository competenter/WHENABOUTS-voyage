import type { Edge } from '../compile/compile';

/**
 * Bellman-Ford from one node, returning the edges of a shortest path, preferring
 * fewer edges among equal weights. Edges reachable from `from` must contain no
 * negative cycle. Returns null when there is no path.
 */
export function shortestPath(nodeCount: number, edges: readonly Edge[], from: number, to: number): Edge[] | null {
  const dist = new Array<number>(nodeCount).fill(Infinity);
  const hops = new Array<number>(nodeCount).fill(Infinity);
  const pred = new Array<Edge | undefined>(nodeCount).fill(undefined);
  dist[from] = 0;
  hops[from] = 0;

  for (let changed = true, pass = 0; changed && pass < nodeCount; pass++) {
    changed = false;
    for (const edge of edges) {
      const weight = dist[edge.from]! + edge.weight;
      const length = hops[edge.from]! + 1;
      if (weight < dist[edge.to]! || (weight === dist[edge.to]! && length < hops[edge.to]!)) {
        dist[edge.to] = weight;
        hops[edge.to] = length;
        pred[edge.to] = edge;
        changed = true;
      }
    }
  }
  if (dist[to] === Infinity) return null;

  const path: Edge[] = [];
  for (let node = to; node !== from; node = pred[node]!.from) path.push(pred[node]!);
  return path.reverse();
}

/**
 * Only the length of the shortest path, or null. It revisits just the nodes whose
 * distance changed, which is far quicker than repeated passes over every edge.
 * The edges must contain no negative cycle.
 */
export function shortestDistance(nodeCount: number, edges: readonly Edge[], from: number, to: number): number | null {
  const distance = distancesFrom(nodeCount, edges, from)[to]!;
  return distance === Infinity ? null : distance;
}

/**
 * Dijkstra over a full matrix of weights, none of them negative, laid out as in
 * DistanceMatrix. With `back`, the distances run to the node instead of from it.
 */
export function denseDistances(weights: Float64Array, n: number, node: number, back: boolean): Float64Array {
  const dist = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  dist[node] = 0;
  for (;;) {
    let near = -1;
    let least = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && dist[i]! < least) {
        near = i;
        least = dist[i]!;
      }
    }
    if (near === -1) return dist;
    done[near] = 1;
    const [start, stride] = back ? [near, n] : [near * n, 1];
    for (let i = 0; i < n; i++) {
      const through = least + weights[start + i * stride]!;
      if (through < dist[i]!) dist[i] = through;
    }
  }
}

/** As `shortestDistance`, to every node at once. Infinity where there is no path. */
export function distancesFrom(nodeCount: number, edges: readonly Edge[], from: number): number[] {
  const leaving = Array.from({ length: nodeCount }, () => [] as Edge[]);
  for (const edge of edges) leaving[edge.from]!.push(edge);

  const dist = new Array<number>(nodeCount).fill(Infinity);
  const queued = new Array<boolean>(nodeCount).fill(false);
  dist[from] = 0;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]!;
    queued[node] = false;
    for (const edge of leaving[node]!) {
      const weight = dist[node]! + edge.weight;
      if (weight >= dist[edge.to]!) continue;
      dist[edge.to] = weight;
      if (!queued[edge.to]) {
        queued[edge.to] = true;
        queue.push(edge.to);
      }
    }
  }
  return dist;
}
