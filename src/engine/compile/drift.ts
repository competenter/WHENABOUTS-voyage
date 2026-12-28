// A drifting epoch has no single correction to solve for, so its statements become
// limits directly between the moments it was seen.
import { clockNode, momentNode } from '../domain/clocks';
import { longestGap } from '../domain/drift';
import { allEpochs, epochOf } from '../domain/epochs';
import type { ClockId, DriftRate, Network, StatementId } from '../domain/types';
import type { Edge } from './compile';

/**
 * A moment at which the clock's display is known to be from `low` to `high`. Its
 * node is that of an event, or of a check or given time, where the node is the
 * origin and the true time is from `from` to `to`. Both are 0 for a node of its own.
 */
export interface Sighting {
  statementId: StatementId;
  node: number;
  low: number;
  high: number;
  from: number;
  to: number;
  /** For a check: when it was made. Set even where it has a node of its own. */
  window?: { min: number; max: number };
}

export interface DriftingClock {
  clockId: ClockId;
  /** The epoch's key, which for a clock never reset is the clock's id. */
  key: string;
  node: number;
  rate: DriftRate;
  sightings: Sighting[];
  /** Limits on how far ahead it ever is. */
  standing: { statementId: StatementId; min: number; max: number }[];
  /** Limits on how far ahead it was at the moment of a reset, the node of that reset's event. */
  atReset: { statementId: StatementId; node: number; min: number; max: number }[];
  /** What is said outright of when those resets happened. */
  times: { statementId: StatementId; node: number; min: number; max: number }[];
}

export function driftingClocks(network: Network, index: Map<string, number>): DriftingClock[] {
  const clocks = new Map<string, DriftingClock>();
  const resetNodes = new Map<string, { begin?: number; end?: number }>();
  for (const { key, clockId, drift, begin, end } of allEpochs(network.clocks)) {
    if (!drift) continue;
    const node = index.get(clockNode(key))!;
    clocks.set(key, { clockId, key, node, rate: drift, sightings: [], standing: [], atReset: [], times: [] });
    resetNodes.set(key, { begin: begin ? index.get(begin.event) : undefined, end: end ? index.get(end.event) : undefined });
  }
  if (clocks.size === 0) return [];
  for (const { id: statementId, enabled, relation: r } of network.statements) {
    if (!enabled) continue;
    if (r.kind === 'at' || r.kind === 'within') {
      const node = index.get(r.event)!;
      const [min, max] = r.kind === 'at' ? [r.time, r.time] : [r.min ?? -Infinity, r.max ?? Infinity];
      for (const [key, ends] of resetNodes) {
        if (ends.begin === node || ends.end === node) clocks.get(key)!.times.push({ statementId, node, min, max });
      }
      continue;
    }
    const key = epochOf(r);
    const clock = clocks.get(key ?? '');
    if (!clock) continue;
    if (r.kind === 'reading') {
      clock.sightings.push({ statementId, node: index.get(r.event)!, low: r.shown - r.early, high: r.shown + r.late, from: 0, to: 0 });
    } else if (r.kind === 'calibration') {
      const moment = index.get(momentNode(statementId));
      const window = { min: r.min, max: r.max };
      const at = moment === undefined ? { node: 0, from: r.min, to: r.max } : { node: moment, from: 0, to: 0 };
      clock.sightings.push({ statementId, ...at, low: r.shown - r.early, high: r.shown + r.late, window });
    } else if (r.kind === 'offset') {
      const min = r.min ?? -Infinity;
      const max = r.max ?? Infinity;
      if (r.at === undefined) clock.standing.push({ statementId, min, max });
      else if (typeof r.at === 'number') clock.sightings.push({ statementId, node: 0, low: r.at + min, high: r.at + max, from: r.at, to: r.at });
      else clock.atReset.push({ statementId, node: resetNodes.get(key!)![r.at === 'start' ? 'begin' : 'end']!, min, max });
    }
  }
  return [...clocks.values()];
}

/** An edge's statements, the first apart from the rest, and the drift it comes through. */
const restingOn = ({ clockId, key }: DriftingClock, statementId: StatementId, ...others: StatementId[]) => {
  const also = [...new Set(others)].filter((id) => id !== statementId);
  if (also.length === 0) return { statementId, drift: { clockId, key } };
  return { statementId, also, drift: { clockId, key, withId: also[0] } };
};

/** The most t(b's node) - t(a's node) can be, by two sightings. */
export const mostBetween = (a: Sighting, b: Sighting, rate: DriftRate) => a.to + longestGap(b.high - a.low, rate) - b.from;

/** The same as an edge. */
export function limitBetween(a: Sighting, b: Sighting, clock: DriftingClock): Edge {
  const shown = b.high - a.low;
  const gap = longestGap(shown, clock.rate);
  const resting = restingOn(clock, a.statementId, b.statementId);
  return { from: a.node, to: b.node, weight: mostBetween(a, b, clock.rate), ...resting, drift: { ...resting.drift, shown, gap } };
}

/** The two readings that limit an event most: the highest low end and the lowest high end. */
export interface Tightest {
  low: Sighting;
  high: Sighting;
}

/** An event read more than once is as tightly limited as the narrowest of its displays. */
export function tightestByEvent(sightings: readonly Sighting[]): Map<number, Tightest> {
  const events = new Map<number, Tightest>();
  for (const s of sightings) {
    if (s.node === 0) continue;
    const known = events.get(s.node);
    if (!known) events.set(s.node, { low: s, high: s });
    else events.set(s.node, { low: s.low > known.low.low ? s : known.low, high: s.high < known.high.high ? s : known.high });
  }
  return events;
}

/** Each way, the tightest limit that checks and standing limits put on one event. */
export function originLimits(low: Sighting, high: Sighting, clock: DriftingClock): Edge[] {
  const later: Edge[] = [];
  const earlier: Edge[] = [];
  for (const check of clock.sightings) {
    if (check.node !== 0) continue;
    later.push(limitBetween(check, high, clock));
    earlier.push(limitBetween(low, check, clock));
  }
  for (const { statementId, min, max } of clock.standing) {
    later.push({ from: 0, to: high.node, weight: high.high - min, ...restingOn(clock, statementId, high.statementId) });
    earlier.push({ from: low.node, to: 0, weight: max - low.low, ...restingOn(clock, low.statementId, statementId) });
  }
  return [later, earlier].flatMap((edges) => (edges.length === 0 ? [] : [edges.reduce((a, b) => (b.weight < a.weight ? b : a))]));
}

type Allowed = Pick<ReadonlySet<StatementId>, 'has'>;

/**
 * What an error stated at a reset says of the moments seen. It reaches them through
 * the stated time of the reset, at whichever end of that time allows more.
 */
export function resetLimits(clock: DriftingClock, events: ReadonlyMap<number, Tightest>, timed: Allowed | undefined): Edge[] {
  const { rate, atReset, times, standing, node: own } = clock;
  const edges: Edge[] = [];
  const add = (from: number, to: number, weight: number, [first, ...others]: StatementId[]) => {
    if (weight < Infinity) edges.push({ from, to, weight, ...restingOn(clock, first!, ...others) });
  };
  for (const fact of atReset) {
    let from = -Infinity;
    let to = Infinity;
    let fromTime: DriftingClock['times'][number] | undefined;
    let toTime: DriftingClock['times'][number] | undefined;
    for (const time of times) {
      if (time.node !== fact.node || (timed && !timed.has(time.statementId))) continue;
      if (time.min > from) [from, fromTime] = [time.min, time];
      if (time.max < to) [to, toTime] = [time.max, time];
    }
    const known = from > -Infinity && to < Infinity && from <= to;
    type When = { min: number; max: number };
    /** The latest a display up to `high` can be, and how long before the origin one from `low` can be. */
    const latest = (high: number, { min, max }: When) =>
      Math.max(min + longestGap(high - min - fact.min, rate), max + longestGap(high - max - fact.min, rate));
    const before = (low: number, { min, max }: When) =>
      Math.max(longestGap(min + fact.max - low, rate) - min, longestGap(max + fact.max - low, rate) - max);
    /** The limit the times give together, and the statements of them it takes: one, where one is enough. */
    const dated = (limit: (when: When) => number): [number, StatementId[]] => {
      const weight = limit({ min: from, max: to });
      if (fromTime === toTime) return [weight, [fromTime!.statementId]];
      const alone = [fromTime!, toTime!].find((t) => t.min > -Infinity && t.max < Infinity && t.min <= t.max && limit(t) <= weight);
      return [weight, alone ? [alone.statementId] : [fromTime!.statementId, toTime!.statementId]];
    };
    // A check at a stated time has no node, so a miss is a limit from the clock to itself.
    for (const check of known ? clock.sightings : []) {
      if (check.node !== 0) continue;
      const [spare, when] = dated((w) =>
        Math.min(
          fact.min > -Infinity ? latest(check.high, w) - check.from : Infinity,
          fact.max < Infinity ? check.to + before(check.low, w) : Infinity,
        ),
      );
      if (spare < 0) add(own, own, spare, [fact.statementId, check.statementId, ...when]);
    }
    for (const [node, { low, high }] of events) {
      if (node === fact.node) {
        // Seen at the very moment the error is stated for.
        add(0, node, high.high - fact.min, [fact.statementId, high.statementId]);
        add(node, 0, fact.max - low.low, [fact.statementId, low.statementId]);
        continue;
      }
      if (!known) continue;
      if (fact.min > -Infinity) {
        const [weight, when] = dated((w) => latest(high.high, w));
        add(0, node, weight, [fact.statementId, high.statementId, ...when]);
      }
      if (fact.max < Infinity) {
        const [weight, when] = dated((w) => before(low.low, w));
        add(node, 0, weight, [fact.statementId, low.statementId, ...when]);
      }
    }
  }
  // Errors that cannot both hold: a limit from the clock to itself that nothing satisfies.
  for (const a of atReset) {
    for (const b of [...standing, ...atReset.filter((other) => other.node === a.node)]) {
      const spare = Math.min(b.max - a.min, a.max - b.min);
      if (spare < 0) add(own, own, spare, [a.statementId, b.statementId]);
    }
  }
  return edges;
}

/**
 * Every pair of events the clock read is limited directly, so that rounding does
 * not build up from one reading to the next. `timed` are the statements whose
 * stated reset times may be relied on.
 */
export function driftEdges(clocks: readonly DriftingClock[], allowed?: Allowed, timed: Allowed | undefined = allowed): Edge[] {
  return clocks.flatMap((whole) => {
    const kept = (s: { statementId: StatementId }) => !allowed || allowed.has(s.statementId);
    const clock = { ...whole, sightings: whole.sightings.filter(kept), standing: whole.standing.filter(kept), atReset: whole.atReset.filter(kept) };
    const events = tightestByEvent(clock.sightings);
    const edges: Edge[] = [];
    for (const { statementId, node, window, from } of clock.sightings) {
      // A check with a node of its own: when it was made.
      if (!window || node === 0 || from !== 0) continue;
      edges.push({ from: 0, to: node, weight: window.max, statementId });
      edges.push({ from: node, to: 0, weight: 0 - window.min, statementId });
    }
    for (const [node, a] of events) {
      edges.push(...originLimits(a.low, a.high, clock));
      for (const b of events.values()) if (a !== b) edges.push(limitBetween(a.low, b.high, clock));
      // Two displays of one moment that share nothing, as two readings at a reset may.
      const spare = a.high.high - a.low.low;
      if (spare < 0) edges.push({ from: node, to: node, weight: spare, ...restingOn(clock, a.high.statementId, a.low.statementId) });
    }
    edges.push(...resetLimits(clock, events, timed));
    return edges.filter((e) => e.weight < Infinity);
  });
}

/** What each drifting epoch belongs with. These say nothing about times. */
export function driftLinks(clocks: readonly DriftingClock[]): Edge[] {
  return clocks.flatMap(({ node, sightings, standing }) => [
    ...sightings.map((s) => ({ from: s.node, to: node, weight: Infinity, statementId: s.statementId })),
    ...standing.map((s) => ({ from: 0, to: node, weight: Infinity, statementId: s.statementId })),
  ]);
}
