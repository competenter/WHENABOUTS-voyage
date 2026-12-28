import type { ClockClash } from '../compile/clockClashes';
import { compile, compileStatement, type CompiledGraph } from '../compile/compile';
import { clockKeyOf, isClockNode, isMomentNode } from '../domain/clocks';
import { relationClock, relationEvents } from '../domain/relations';
import { ORIGIN, type ClockId, type EventId, type Network, type Statement } from '../domain/types';
import { findConflict, type Conflict } from '../explain/conflict';
import { edgeGroup, eventGroups } from '../graph/components';
import { floydWarshall, tightenEdge, type DistanceMatrix } from '../graph/floydWarshall';

/**
 * Events and clocks linked to each other by statements. Sharing true time does
 * not link them.
 */
export interface Component {
  eventIds: EventId[];
  /** Keys of clock epochs, which for a clock never reset are clock ids. */
  clockIds: ClockId[];
  /** Linked to absolute time: a known time, or an offset or check on a clock. */
  anchored: boolean;
  consistent: boolean;
  /** Present exactly when the component is inconsistent. */
  conflict: Conflict | null;
}

export interface Solution {
  graph: CompiledGraph;
  components: Component[];
  /** componentOf[node] indexes into components; -1 for the origin. */
  componentOf: number[];
  /**
   * Tightest bounds: t[b] - t[a] <= distances[a * n + b].
   * Entries within an inconsistent component are meaningless and never read.
   */
  distances: DistanceMatrix;
  /** Clock epochs that contradict themselves, whose statements are all left out. */
  clashes: ClockClash[];
  /** No group, epoch or reset holds a contradiction. */
  consistent: boolean;
}

function buildComponents(graph: CompiledGraph): { components: Component[]; componentOf: number[] } {
  const joins = [...graph.edges, ...graph.links];
  const componentOf = eventGroups(graph.nodes.length, joins);
  const components: Component[] = [];
  graph.nodes.forEach((id, node) => {
    if (node === 0) return;
    const label = componentOf[node]!;
    components[label] ??= { eventIds: [], clockIds: [], anchored: false, consistent: true, conflict: null };
    if (isClockNode(id)) components[label].clockIds.push(clockKeyOf(id));
    else if (!isMomentNode(id)) components[label].eventIds.push(id);
  });
  // Any edge touching node 0 says something about true time.
  for (const edge of joins) {
    if (edge.from === 0 || edge.to === 0) components[edgeGroup(componentOf, edge)]!.anchored = true;
  }
  return { components, componentOf };
}

/** Full solve: feasibility per component, then all-pairs bounds. */
export function solve(network: Network): Solution {
  const graph = compile(network);
  const { components, componentOf } = buildComponents(graph);

  const edgesByComponent = components.map(() => [] as typeof graph.edges);
  for (const edge of graph.edges) edgesByComponent[edgeGroup(componentOf, edge)]!.push(edge);

  components.forEach((component, i) => {
    const edges = edgesByComponent[i]!;
    if (edges.length === 0) return;
    component.conflict = findConflict(graph.nodes, edges, graph.drifting);
    component.consistent = component.conflict === null;
  });

  const sound = graph.edges.filter((e) => components[edgeGroup(componentOf, e)]!.consistent);
  return {
    graph,
    components,
    componentOf,
    distances: floydWarshall(graph.nodes.length, sound),
    clashes: graph.clashes,
    consistent: graph.clashes.length === 0 && graph.breaks.length === 0 && components.every((c) => c.consistent),
  };
}

/**
 * Incremental fast path for adding one statement to a solved network, O(n^2).
 *
 * Returns null when it cannot be applied (the statement causes or touches a
 * contradiction, is about a clock that drifts or was reset, bears on when a reset
 * was, or mentions an unknown event);
 * the caller then runs solve().
 * The previous solution is not modified. Removing or disabling a statement can
 * loosen bounds, which this cannot undo, so those also need solve().
 */
export function tighten(previous: Solution, statement: Statement): Solution | null {
  const { nodes, index, clashes, drifting, epochs, breaks } = previous.graph;
  const clock = relationClock(statement.relation);
  // What a reset leaves out is decided by looking at everything at once.
  const resets = epochs.flatMap((e) => (e.begin ? [e.begin] : []));
  if (breaks.length > 0 || relationEvents(statement.relation).some((id) => resets.some((r) => r.event === id))) return null;
  if (clock !== null && epochs.some((e) => e.clockId === clock && e.begin)) return null;
  // A set-aside clock stays set aside. A statement that would make a sound
  // clock contradict itself closes a negative cycle, which is refused below.
  // One about a drifting clock is not a single constraint.
  if (clock !== null && [...clashes, ...drifting].some((c) => c.clockId === clock)) return null;
  let added;
  try {
    added = compileStatement(statement, index);
  } catch {
    return null;
  }
  for (const edge of added) {
    for (const node of [edge.from, edge.to]) {
      if (node !== 0 && !previous.components[previous.componentOf[node]!]!.consistent) return null;
    }
  }

  const distances = previous.distances.slice();
  for (const edge of added) {
    if (!tightenEdge(distances, nodes.length, edge)) return null;
  }

  const graph = { ...previous.graph, edges: [...previous.graph.edges, ...added] };
  const { components, componentOf } = buildComponents(graph);
  previous.components.forEach((old) => {
    if (old.consistent) return;
    const node = index.get(old.eventIds[0]!)!;
    const same = components[componentOf[node]!]!;
    same.consistent = false;
    same.conflict = old.conflict;
  });

  return { graph, components, componentOf, distances, clashes, consistent: previous.consistent };
}
