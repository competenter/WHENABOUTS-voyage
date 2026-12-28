// What each clock reading adds, kept apart from everything else about its event.
import { statementsOf, type Edge } from '../compile/compile';
import { driftEdges, mostBetween, originLimits, resetLimits, tightestByEvent, type DriftingClock, type Sighting } from '../compile/drift';
import { clockNode, flip } from '../domain/clocks';
import { epochOf, isUnassigned } from '../domain/epochs';
import { normalForm } from '../domain/relations';
import { ORIGIN, type Bounds, type ClockId, type EventId, type Network, type StatementId } from '../domain/types';
import { edgeGroup } from '../graph/components';
import { denseDistances, distancesFrom } from '../graph/shortestPath';
import type { Solution } from '../solve/solve';

export interface ReadingRange {
  statementId: StatementId;
  clockId: ClockId;
  /** The key of the epoch it was taken in. Null if that is not known. */
  epoch: string | null;
  eventId: EventId;
  shown: number;
  early: number;
  late: number;
  /**
   * Its clock contradicts itself, a reset leaves it out, or it is not known which
   * part of the clock's history it is from. It is not used and has no range.
   */
  setAside: boolean;
  /** Why it is set aside: its part of the history clashes, a reset leaves it out, or it is in no part. */
  aside?: 'clash' | 'reset' | 'unplaced';
  /**
   * Where the clock's error comes from: what is said of the clock itself, or else
   * every other statement linked to it, never this reading. Null when that leaves
   * the error open, so the reading gives no time.
   */
  basis: 'own' | 'linked' | null;
  bounds: Bounds | null;
}

const finite = (n: number) => (Math.abs(n) === Infinity ? null : n);

/** Statements that are enabled but not part of the sums. */
export function unusedStatements({ graph }: Pick<Solution, 'graph'>): Set<StatementId> {
  return new Set([...graph.withheld, ...graph.unassigned, ...graph.clashes.flatMap((c) => c.unused)]);
}

/**
 * The correction for a clock epoch by its own enabled statements alone, measured
 * from true time, or from an event that it also read. Null if they say nothing or
 * clash. `skip` are statements set aside.
 */
export function ownCorrection(network: Network, key: string, referenceId: EventId = ORIGIN, skip?: ReadonlySet<StatementId>): Bounds | null {
  let low = -Infinity;
  let high = Infinity;
  for (const { id, enabled, relation } of network.statements) {
    if (!enabled || skip?.has(id) || epochOf(relation) !== key) continue;
    const form = normalForm(relation);
    if (referenceId === ORIGIN ? form.reference !== ORIGIN : form.target !== referenceId) continue;
    const { min, max } = referenceId === ORIGIN ? form : flip(form);
    low = Math.max(low, min ?? -Infinity);
    high = Math.min(high, max ?? Infinity);
  }
  if (low > high || (low === -Infinity && high === Infinity)) return null;
  return { min: finite(low), max: finite(high) };
}

/**
 * The correction for a clock as it would be without any one of its readings.
 * A shortest path meets the clock only at its end, so paths that avoid the clock
 * are found once and then joined to it by each of its other edges.
 */
function correctionWithout(solution: Solution, key: string, referenceId: EventId): (reading: StatementId) => Bounds | null {
  const { nodes, index, edges } = solution.graph;
  const clock = index.get(clockNode(key))!;
  const reference = index.get(referenceId)!;
  const sound = edges.filter((e) => solution.components[edgeGroup(solution.componentOf, e)]!.consistent);
  const touching = sound.filter((e) => e.from === clock || e.to === clock);
  const elsewhere = sound.filter((e) => e.from !== clock && e.to !== clock);
  const turned = (some: Edge[]) => some.map((e): Edge => ({ ...e, from: e.to, to: e.from }));
  const there = distancesFrom(nodes.length, elsewhere, reference);
  const back = distancesFrom(nodes.length, turned(elsewhere), reference);
  // Where a reading places its event against a reset, that order goes when the
  // reading does, which matters only if some shortest path runs along it.
  const ties = elsewhere.filter((e) => e.tie && e.statementId);
  const tight = new Set(
    ties
      .filter((e) => there[e.from]! + e.weight === there[e.to]! || back[e.to]! + e.weight === back[e.from]!)
      .map((e) => e.statementId),
  );

  return (reading) => {
    let [out, home] = [there, back];
    if (tight.has(reading)) {
      const rest = elsewhere.filter((e) => !statementsOf(e).includes(reading));
      [out, home] = [distancesFrom(nodes.length, rest, reference), distancesFrom(nodes.length, turned(rest), reference)];
    }
    let up = Infinity;
    let down = Infinity;
    for (const { from, to, weight, statementId } of touching) {
      if (statementId === reading) continue;
      if (to === clock) up = Math.min(up, out[from]! + weight);
      else down = Math.min(down, weight + home[to]!);
    }
    return up === Infinity && down === Infinity ? null : { min: finite(0 - down), max: finite(up) };
  };
}

type Distance = (node: number) => number;

/**
 * Distances from the reference and back to it, as they would be without any one
 * reading of a drifting clock. Only the limits on that reading's own event can
 * change, so the graph is laid out once and that event's row and column replaced.
 */
function distancesWithout(solution: Solution, clock: DriftingClock, reference: number): (own: Sighting) => { there: Distance; back: Distance } {
  const { graph, distances, components, componentOf } = solution;
  const n = graph.nodes.length;
  const events = tightestByEvent(clock.sightings);

  // Raising each node by its potential leaves no weight negative.
  let layout: { whole: Float64Array; others: Float64Array; raise: Float64Array } | null = null;
  const laidOut = () => {
    if (layout) return layout;
    const raise = new Float64Array(n);
    for (let i = 0; i < n * n; i++) raise[i % n] = Math.min(raise[i % n]!, distances[i]!);
    const whole = new Float64Array(n * n).fill(Infinity);
    const others = new Float64Array(n * n).fill(Infinity);
    for (const e of graph.edges) {
      if (!components[edgeGroup(componentOf, e)]!.consistent) continue;
      const cell = e.from * n + e.to;
      const weight = e.weight + raise[e.from]! - raise[e.to]!;
      whole[cell] = Math.min(whole[cell]!, weight);
      if (e.drift?.key !== clock.key) others[cell] = Math.min(others[cell]!, weight);
    }
    return (layout = { whole, others, raise });
  };

  const solvedThere = (node: number) => distances[reference * n + node]!;
  const solvedBack = (node: number) => distances[node * n + reference]!;
  /** Whether any shortest path from the reference, or back to it, uses this clock's limits on an event. */
  const usedAt = (event: number): { there: boolean; back: boolean } => {
    const { whole, others, raise } = laidOut();
    const used = { there: false, back: false };
    for (let i = 0; i < n; i++) {
      for (const [from, to] of [[event, i], [i, event]] as const) {
        const weight = whole[from * n + to]!;
        if (weight >= others[from * n + to]!) continue;
        const real = weight - raise[from]! + raise[to]!;
        used.there ||= solvedThere(from) < Infinity && solvedThere(from) + real === solvedThere(to);
        used.back ||= solvedBack(to) < Infinity && real + solvedBack(to) === solvedBack(from);
      }
    }
    return used;
  };

  return (own) => {
    const tight = events.get(own.node);
    // A narrower reading of the same event may hide this one, or it may not be among these at all. Then nothing changes.
    const used = tight && (own === tight.low || own === tight.high) ? usedAt(own.node) : { there: false, back: false };
    if (!used.there && !used.back) return { there: solvedThere, back: solvedBack };
    const { whole, others, raise } = laidOut();
    const event = own.node;
    const saved = { row: whole.slice(event * n, event * n + n), column: Float64Array.from(raise, (_, i) => whole[i * n + event]!) };
    for (let i = 0; i < n; i++) {
      whole[event * n + i] = others[event * n + i]!;
      whole[i * n + event] = others[i * n + event]!;
    }
    const allow = (from: number, to: number, weight: number) => {
      const cell = from * n + to;
      whole[cell] = Math.min(whole[cell]!, weight + raise[from]! - raise[to]!);
    };
    const left = tightestByEvent(clock.sightings.filter((s) => s.node === event && s !== own)).get(event);
    if (left) {
      for (const e of originLimits(left.low, left.high, clock)) allow(e.from, e.to, e.weight);
      for (const [node, other] of events) {
        if (node === event) continue;
        allow(event, node, mostBetween(left.low, other.high, clock.rate));
        allow(node, event, mostBetween(other.low, left.high, clock.rate));
      }
    }
    const there = used.there && denseDistances(whole, n, reference, false);
    const back = used.back && denseDistances(whole, n, reference, true);
    for (let i = 0; i < n; i++) whole[i * n + event] = saved.column[i]!;
    whole.set(saved.row, event * n);
    return {
      there: there ? (node) => there[node]! - raise[reference]! + raise[node]! : solvedThere,
      back: back ? (node) => back[node]! + raise[reference]! - raise[node]! : solvedBack,
    };
  };
}

/**
 * The range each reading of a drifting clock gives, from what is said of the clock
 * at the reference itself, or else from its other sightings as they would be
 * without this one. Another reading of the same event says nothing about its time.
 */
function driftingRanges(solution: Solution, clock: DriftingClock, reference: number): (reading: Sighting) => Pick<ReadingRange, 'basis' | 'bounds'> {
  const { rate, standing } = clock;
  // A check with a node of its own stands here as it does anywhere else: at its own time.
  const sightings = clock.sightings.map((s) => (s.window ? { ...s, node: 0, from: s.window.min, to: s.window.max } : s));
  const events = [...tightestByEvent(sightings)];
  const checks = sightings.filter((s) => s.node === 0);
  const byId = new Map(sightings.map((s) => [s.statementId, s]));
  const without = distancesWithout(solution, clock, reference);
  const { graph } = solution;
  const tied = new Set(graph.edges.filter((e) => e.tie).map((e) => e.statementId));

  /** Distances worked out again without a reading that places its event against a reset. */
  const untied = (reading: StatementId): { there: Distance; back: Distance } => {
    const rest = [
      ...graph.edges.filter((e) => !e.drift && !statementsOf(e).includes(reading)),
      ...driftEdges(graph.drifting, { has: (id) => id !== reading }),
    ].filter((e) => solution.components[edgeGroup(solution.componentOf, e)]!.consistent);
    const there = distancesFrom(graph.nodes.length, rest, reference);
    const back = distancesFrom(graph.nodes.length, rest.map((e) => ({ ...e, from: e.to, to: e.from })), reference);
    return { there: (node) => there[node]!, back: (node) => back[node]! };
  };
  const usable = (node: number) => node === 0 || solution.components[solution.componentOf[node]!]!.consistent;
  const linked = usable(clock.node) && usable(reference);

  return (reading) => {
    // A reading of the moment of a reset is not among the sightings while that reset is in a contradiction.
    const own = byId.get(reading.statementId) ?? reading;
    const range = (there: Distance, back: Distance): Bounds | null => {
      let max = Infinity;
      let min = -Infinity;
      const by = (low: Sighting, high: Sighting) => {
        max = Math.min(max, there(low.node) + mostBetween(low, own, rate));
        min = Math.max(min, 0 - (back(high.node) + mostBetween(own, high, rate)));
      };
      for (const [node, { low, high }] of events) {
        if (node !== own.node && (there(node) < Infinity || back(node) < Infinity)) by(low, high);
      }
      if (there(0) < Infinity || back(0) < Infinity) {
        for (const check of checks) by(check, check);
        for (const always of standing) {
          max = Math.min(max, there(0) + own.high - always.min);
          min = Math.max(min, own.low - always.max - back(0));
        }
      }
      // An error stated at a reset reaches this reading through the stated time of the reset.
      if (there(0) === 0) {
        const alone = new Map([[own.node, { low: own, high: own }]]);
        for (const e of own.node === 0 ? [] : resetLimits({ ...clock, standing: [] }, alone, undefined)) {
          if (e.to === own.node && e.from === 0) max = Math.min(max, e.weight);
          if (e.from === own.node && e.to === 0) min = Math.max(min, 0 - e.weight);
        }
      }
      return max === Infinity && min === -Infinity ? null : { min: finite(min), max: finite(max) };
    };

    const here = (node: number) => (node === reference ? 0 : Infinity);
    const direct = range(here, here);
    if (direct) return { basis: 'own', bounds: direct };
    if (!linked) return { basis: null, bounds: null };
    const { there, back } = tied.has(own.statementId) ? untied(own.statementId) : without(own);
    return { basis: 'linked', bounds: range(there, back) };
  };
}

const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

/** Every reading in use or set aside, with the range it gives measured from `referenceId`. */
export function readingRanges(network: Network, solution: Solution, referenceId: EventId = ORIGIN): ReadingRange[] {
  const skip = unusedStatements(solution);
  type Correction = (reading: StatementId) => Pick<ReadingRange, 'basis' | 'bounds'>;
  const corrections = new Map<string, Correction>();
  const drifting = new Map<string, ReturnType<typeof driftingRanges>>();
  const correctionOf = (key: string): Correction => {
    const own = ownCorrection(network, key, referenceId, skip);
    if (own) return () => ({ basis: 'own', bounds: own });
    const linked = correctionWithout(solution, key, referenceId);
    return (reading) => ({ basis: 'linked', bounds: linked(reading) });
  };

  return network.statements.flatMap(({ id, enabled, relation }): ReadingRange[] => {
    if (!enabled || relation.kind !== 'reading') return [];
    const { clock: clockId, event: eventId, shown, early, late } = relation;
    const epoch = isUnassigned(relation) ? null : epochOf(relation);
    const setAside = skip.has(id);
    const why = epoch === null ? 'unplaced' : solution.graph.withheld.includes(id) ? 'reset' : 'clash';
    const reading = { statementId: id, clockId, epoch, eventId, shown, early, late, setAside, ...(setAside && { aside: why }) } as ReadingRange;
    const nothing = { ...reading, basis: null, bounds: null };
    // An event measured from itself is at zero whatever the clock showed.
    if (setAside || epoch === null || eventId === referenceId) return [nothing];
    const clock = solution.graph.drifting.find((d) => d.key === epoch);
    if (clock) {
      if (!drifting.has(epoch)) drifting.set(epoch, driftingRanges(solution, clock, solution.graph.index.get(referenceId)!));
      const seen = { statementId: id, node: solution.graph.index.get(eventId)!, low: shown - early, high: shown + late, from: 0, to: 0 };
      const found = drifting.get(epoch)!(seen);
      return [found.bounds ? { ...reading, ...found } : nothing];
    }
    if (!corrections.has(epoch)) corrections.set(epoch, correctionOf(epoch));
    const { basis, bounds } = corrections.get(epoch)!(id);
    if (!bounds) return [nothing];
    const form = normalForm(relation);
    const range = { min: sum(form.min, bounds.min), max: sum(form.max, bounds.max) };
    return [range.min === null && range.max === null ? nothing : { ...reading, basis, bounds: range }];
  });
}
