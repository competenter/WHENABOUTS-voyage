// Reasons as routes along an axis: where each statement moves you, and by how
// much. Every number is the engine's own. No React.
import {
  clockNode,
  describeAhead,
  formatDuration,
  formatTime,
  isClockNode,
  ORIGIN,
  statementsOf,
  type BoundChain,
  type BoundStep,
  type Conflict,
  type EventId,
  type Network,
  type Side,
  type StatementId,
} from '../engine';

type Name = (id: string) => string;

/** One move, from the last event reached to the next. Steps through a clock are joined into it. */
export interface Hop {
  /** Where it starts, or null where it is placed on the clock directly. */
  from: { nodeId: string; at: number } | null;
  to: { nodeId: string; at: number };
  ids: StatementId[];
  /** Clocks, or other nodes with no row of their own, passed on the way. */
  through: string[];
  drift: boolean;
}

export interface Route {
  side: Side;
  startId: string;
  hops: Hop[];
  end: { nodeId: string; at: number };
}

/** Event ids cannot contain '@', which marks every other sort of node. */
const isEvent = (node: string) => !node.startsWith('@');

export function routeOf({ side, steps, value }: Pick<BoundChain, 'side' | 'steps' | 'value'>, startId: string): Route {
  const hops: Hop[] = [];
  let from: Hop['from'] = startId === ORIGIN ? null : { nodeId: startId, at: 0 };
  let ids: StatementId[] = [];
  let through: string[] = [];
  let drift = false;
  steps.forEach((step, i) => {
    ids.push(...statementsOf(step));
    if (step.drift) {
      drift = true;
      through.push(clockNode(step.drift.key));
    }
    if (!isEvent(step.nodeId) && i < steps.length - 1) {
      if (isClockNode(step.nodeId)) through.push(step.nodeId);
      return;
    }
    const to = { nodeId: step.nodeId, at: step.limit };
    hops.push({ from, to, ids: [...new Set(ids)], through: [...new Set(through)], drift });
    from = to;
    ids = [];
    through = [];
    drift = false;
  });
  return { side, startId, hops, end: hops.at(-1)?.to ?? { nodeId: startId, at: value } };
}

/** What a hop allows, in words that follow on from the event before it. */
export function hopText({ from, to, through }: Hop, side: Side, name: Name, exact = false): string {
  if (isClockNode(to.nodeId)) return limitText(to.nodeId, side, to.at, name, ORIGIN);
  const event = name(to.nodeId);
  if (!from) return `${event} at ${formatTime(to.at)}${exact ? '' : side === 'earliest' ? ' or later' : ' or earlier'}`;
  const moved = to.at - from.at;
  const least = (side === 'earliest') === moved > 0;
  const size = formatDuration(Math.abs(moved));
  const clock = through.length === 1 ? name(through[0]!) : null;
  if (clock && moved !== 0) {
    return `${event} ${least ? 'at least' : 'at most'} ${size} ${moved > 0 ? 'later' : 'earlier'}, by the same ${clock}`;
  }
  if (moved === 0) return `${event} no ${side === 'earliest' ? 'earlier' : 'later'}`;
  return `${event} ${least ? 'at least' : 'at most'} ${size} ${moved > 0 ? 'after' : 'before'}`;
}

/** One limit by itself, measured from the clock, from an event, or of a clock's error. */
export function limitText(nodeId: string, side: Side, at: number, name: Name, startId: string): string {
  if (isClockNode(nodeId)) {
    // What is worked out for a clock is a correction, so its sign turns over.
    return `${name(nodeId)} ${describeAhead(side === 'latest' ? { min: 0 - at, max: null } : { min: null, max: 0 - at })}`;
  }
  if (startId === ORIGIN) return `${name(nodeId)} at ${formatTime(at)} ${side === 'earliest' ? 'or later' : 'or earlier'}`;
  if (at === 0) return `${name(nodeId)} no ${side === 'earliest' ? 'earlier' : 'later'} than ${name(startId)}`;
  const least = (side === 'earliest') === at > 0;
  return `${name(nodeId)} ${least ? 'at least' : 'at most'} ${formatDuration(Math.abs(at))} ${at > 0 ? 'after' : 'before'} ${name(startId)}`;
}

export interface TwoRoutes {
  startId: string;
  meetId: string;
  earliest: Route;
  latest: Route;
  /** How far the two sides miss by, always above nothing. */
  short: number;
  /** True time, minutes from an event, or minutes a clock is ahead. */
  axis: 'time' | 'gap' | 'error';
}

/**
 * A contradiction as two routes to one event that miss each other. Null where
 * that would not be the whole of it: drift, resets, or a clock against itself.
 */
export function twoRoutes(conflict: Conflict, nodes: readonly string[]): TwoRoutes | null {
  const edges = conflict.cycle.map((e) => ({ ...e, from: nodes[e.from]!, to: nodes[e.to]! }));
  if (edges.some((e) => e.tie || e.drift || !e.statementId)) return null;
  const around = edges.map((e) => e.from);
  const startId = around.includes(ORIGIN) ? ORIGIN : around.find(isEvent);
  if (startId === undefined) return null;
  const first = around.indexOf(startId);
  const loop = [...edges.slice(first), ...edges.slice(0, first)];

  const places = loop.slice(0, -1).map((e, i) => ({ i, node: e.to, balance: Math.min(i + 1, loop.length - 1 - i) }));
  const events = places.filter((p) => isEvent(p.node));
  const choices = events.length > 0 ? events : startId === ORIGIN ? places.filter((p) => isClockNode(p.node)) : [];
  const meet = choices.reduce<(typeof places)[number] | null>((best, p) => (best && best.balance >= p.balance ? best : p), null);
  if (!meet) return null;

  let at = 0;
  const up = loop.slice(0, meet.i + 1).map((e): BoundStep => {
    at += e.weight;
    return { ...e, nodeId: e.to, limit: at };
  });
  at = 0;
  const down = loop.slice(meet.i + 1).reverse().map((e): BoundStep => {
    at -= e.weight;
    return { ...e, nodeId: e.from, limit: at };
  });
  const latest = routeOf({ side: 'latest', steps: up, value: up.at(-1)!.limit }, startId);
  const earliest = routeOf({ side: 'earliest', steps: down, value: down.at(-1)!.limit }, startId);
  return {
    startId,
    meetId: meet.node,
    earliest,
    latest,
    short: earliest.end.at - latest.end.at,
    axis: isClockNode(meet.node) ? 'error' : startId === ORIGIN ? 'time' : 'gap',
  };
}

/** Whether a hop rests on one statement of one exact time. */
export const isExact = (network: Network, { ids }: Hop) =>
  ids.length === 1 && network.statements.some((s) => s.id === ids[0] && s.relation.kind === 'at');

/** Every place a route reaches, for making sure an axis covers it. */
export const reaches = (routes: readonly Route[]): number[] =>
  routes.flatMap((r) => r.hops.flatMap((h) => [...(h.from ? [h.from.at] : []), h.to.at]));

export const eventsOn = (route: Route): EventId[] => route.hops.map((h) => h.to.nodeId).filter(isEvent);
