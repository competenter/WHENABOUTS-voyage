import { compile, statementsOf, type CompiledGraph, type DriftSource, type Edge, type Tie } from '../compile/compile';
import { driftEdges } from '../compile/drift';
import { clockStepSentence, isClockNode } from '../domain/clocks';
import { orderSentence } from './conflict';
import { formatDuration, formatOffset, formatTime } from '../domain/time';
import { ORIGIN, type Bounds, type EventId, type Network, type StatementId } from '../domain/types';
import { edgeGroup, eventGroups } from '../graph/components';
import { shortestDistance, shortestPath } from '../graph/shortestPath';
import type { Solution } from '../solve/solve';

export type Side = 'earliest' | 'latest';

export interface BoundStep {
  /** Empty for the order of two resets. */
  statementId: StatementId;
  also?: StatementId[];
  drift?: DriftSource;
  tie?: Tie;
  from: string;
  to: string;
  weight: number;
  nodeId: string;
  limit: number;
}

export interface BoundChain {
  side: Side;
  value: number;
  steps: BoundStep[];
}

/**
 * The chain of constraints that adds up to one bound on
 * t(event) - t(reference). Pass ORIGIN as the reference for clock times.
 * Null when there is no such bound, or nothing to explain.
 */
export function boundChain(solution: Solution, referenceId: string, eventId: EventId, side: Side): BoundChain | null {
  const { nodes, index, edges } = solution.graph;
  const reference = index.get(referenceId);
  const event = index.get(eventId);
  if (reference === undefined || event === undefined || reference === event) return null;
  // Two groups are connected only through the origin, so no other group's
  // statements, contradictory or not, can take part in the chain.
  const groups = [event, reference].filter((node) => node !== 0).map((node) => solution.componentOf[node]!);
  if (!groups.every((label) => solution.components[label]!.consistent)) return null;

  const local = edges.filter((e) => groups.includes(edgeGroup(solution.componentOf, e)));
  const path =
    side === 'latest'
      ? shortestPath(nodes.length, local, reference, event)
      : shortestPath(nodes.length, local, event, reference);
  if (!path) return null;

  const walk = side === 'latest' ? path : [...path].reverse();
  let total = 0;
  const steps = walk.map((edge): BoundStep => {
    total += edge.weight;
    return {
      statementId: edge.statementId,
      ...(edge.also && { also: edge.also }),
      ...(edge.drift && { drift: edge.drift }),
      ...(edge.tie && { tie: edge.tie }),
      from: nodes[edge.from]!,
      to: nodes[edge.to]!,
      weight: edge.weight,
      nodeId: nodes[side === 'latest' ? edge.to : edge.from]!,
      limit: side === 'latest' ? total : 0 - total,
    };
  });
  return { side, value: steps.at(-1)!.limit, steps };
}

export type Without =
  | { status: 'bounded'; bounds: Bounds }
  /** Nothing links the two any more. Against ORIGIN this means no clock time. */
  | { status: 'disconnected' };

export function boundsWithout(network: Network, referenceId: string, eventId: EventId, statementId: StatementId): Without {
  return boundsWithoutEach(network, referenceId, eventId, [statementId])[0]!;
}

/**
 * The bounds left when each of these statements is dropped on its own. The network
 * is compiled only once, unless a clock that drifts has to do without a statement,
 * or something was set aside at a reset. Dropping a statement may then bring back
 * others, so each case is compiled again.
 */
export function boundsWithoutEach(
  network: Network,
  referenceId: string,
  eventId: EventId,
  statementIds: readonly StatementId[],
): Without[] {
  const graph = compile(network);
  if (graph.breaks.length === 0) {
    const left = remaining(graph, referenceId, eventId);
    return statementIds.map((id) => left(id));
  }
  return statementIds.map((id) => {
    const statements = network.statements.map((s) => (s.id === id ? { ...s, enabled: false } : s));
    return remaining(compile({ ...network, statements }), referenceId, eventId)(null);
  });
}

/** The bounds left in a compiled graph without one statement, or with all of them. */
function remaining(graph: CompiledGraph, referenceId: string, eventId: EventId): (statementId: StatementId | null) => Without {
  const { nodes, index, edges, links, drifting } = graph;
  const reference = index.get(referenceId)!;
  const event = index.get(eventId)!;

  // Groups as they stand with everything in; dropping a statement can only split them.
  const whole = eventGroups(nodes.length, [...edges, ...links]);
  const around = [whole[reference], whole[event]];
  const near = (e: Edge) => around.includes(edgeGroup(whole, e));
  const nearby = edges.filter(near);
  const nearbyLinks = links.filter(near);
  const paired = new Set([...links.map((e) => e.statementId), ...drifting.flatMap((d) => [...d.atReset, ...d.times].map((s) => s.statementId))]);

  return (statementId): Without => {
    const others = (e: Edge) => statementId === null || !statementsOf(e).includes(statementId);
    const rest =
      statementId !== null && paired.has(statementId)
        ? [...nearby.filter((e) => !e.drift && others(e)), ...driftEdges(drifting, { has: (id) => id !== statementId }).filter(near)]
        : nearby.filter(others);
    const linked = [...rest, ...nearbyLinks.filter(others)];
    const groups = eventGroups(nodes.length, linked);
    const clocked = (node: number) =>
      node === 0 || linked.some((e) => (e.from === 0 || e.to === 0) && edgeGroup(groups, e) === groups[node]);
    if (groups[reference] !== groups[event] && !(clocked(reference) && clocked(event))) return { status: 'disconnected' };

    const upper = shortestDistance(nodes.length, rest, reference, event);
    const reverse = shortestDistance(nodes.length, rest, event, reference);
    return { status: 'bounded', bounds: { min: reverse === null ? null : 0 - reverse, max: upper } };
  };
}

type Name = (id: string) => string;

export function stepSentence({ from, to, weight, tie }: BoundStep, side: Side, name: Name): string {
  if (isClockNode(from) || isClockNode(to)) return clockStepSentence(from, to, weight, name);
  if (tie && from !== ORIGIN && to !== ORIGIN) return orderSentence(tie, name(from), name(to));
  if (from === ORIGIN) return `${name(to)} is no later than ${formatTime(weight)}`;
  if (to === ORIGIN) return `${name(from)} is no earlier than ${formatTime(0 - weight)}`;
  if (side === 'latest') {
    return weight >= 0
      ? `${name(to)} is no more than ${formatDuration(weight)} after ${name(from)}`
      : `${name(to)} is at least ${formatDuration(-weight)} before ${name(from)}`;
  }
  return weight <= 0
    ? `${name(from)} is at least ${formatDuration(0 - weight)} after ${name(to)}`
    : `${name(from)} is no more than ${formatDuration(weight)} before ${name(to)}`;
}

export function limitSentence(step: BoundStep, side: Side, referenceId: string, name: Name): string | null {
  if (step.nodeId === ORIGIN) return null;
  if (isClockNode(step.nodeId)) {
    return side === 'latest'
      ? clockStepSentence(referenceId, step.nodeId, step.limit, name)
      : clockStepSentence(step.nodeId, referenceId, 0 - step.limit, name);
  }
  const node = name(step.nodeId);
  if (referenceId === ORIGIN) {
    return `${node} is ${side === 'earliest' ? 'no earlier' : 'no later'} than ${formatTime(step.limit)}`;
  }
  return `${node} is ${side === 'earliest' ? 'at least' : 'at most'} ${formatOffset(step.limit)} from ${name(referenceId)}`;
}
