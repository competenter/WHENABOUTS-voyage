import { ORIGIN, type Bounds, type EventId } from '../domain/types';
import type { Solution } from './solve';

export type AbsoluteWindow =
  | { status: 'absolute'; bounds: Bounds }
  /** No chain of statements reaches a known time, so no clock time exists. */
  | { status: 'unanchored' }
  | { status: 'conflicted' };

export type RelativeWindow =
  /** bounds may be open on one side, or both when linked but unconstrained. */
  | { status: 'related'; bounds: Bounds }
  /** No chain of statements connects the two events. */
  | { status: 'independent' }
  | { status: 'conflicted' };

function rawBounds(solution: Solution, from: number, to: number): Bounds {
  const n = solution.graph.nodes.length;
  const upper = solution.distances[from * n + to]!;
  const reverse = solution.distances[to * n + from]!;
  return {
    min: reverse === Infinity ? null : 0 - reverse,
    max: upper === Infinity ? null : upper,
  };
}

function nodeOf(solution: Solution, id: string): number {
  const node = solution.graph.index.get(id);
  if (node === undefined) throw new Error(`Unknown event: ${id}`);
  return node;
}

export function absoluteWindow(solution: Solution, eventId: EventId): AbsoluteWindow {
  const node = nodeOf(solution, eventId);
  const component = solution.components[solution.componentOf[node]!]!;
  if (!component.consistent) return { status: 'conflicted' };
  if (!component.anchored) return { status: 'unanchored' };
  return { status: 'absolute', bounds: rawBounds(solution, nodeOf(solution, ORIGIN), node) };
}

/** Tightest bounds on t(target) - t(reference). */
export function relativeWindow(solution: Solution, referenceId: EventId, targetId: EventId): RelativeWindow {
  const reference = nodeOf(solution, referenceId);
  const target = nodeOf(solution, targetId);
  // Undefined for the origin, which is absolute time itself.
  const a = solution.components[solution.componentOf[reference]!];
  const b = solution.components[solution.componentOf[target]!];
  if (a?.consistent === false || b?.consistent === false) return { status: 'conflicted' };
  // Separate groups are comparable only if both have clock times.
  if (a !== b && !((a?.anchored ?? true) && (b?.anchored ?? true))) return { status: 'independent' };
  return { status: 'related', bounds: rawBounds(solution, reference, target) };
}
