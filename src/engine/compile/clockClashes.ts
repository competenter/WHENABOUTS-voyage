// Which epochs contradict themselves. An epoch's statements link its clock only to
// the origin and to the events it read, so it is consistent exactly when the ranges
// it is given for each of those overlap. No other statement is looked at, apart
// from the stated times of resets where an error is given for one.
import { allEpochs, displayAt, epochOf } from '../domain/epochs';
import { normalForm } from '../domain/relations';
import { ORIGIN, type ClockId, type Network, type Statement, type StatementId } from '../domain/types';
import { bellmanFord } from '../graph/bellmanFord';
import { findConflict, type Conflict } from '../explain/conflict';
import type { Edge } from './compile';
import { driftEdges, limitBetween, type DriftingClock } from './drift';

export interface ClockClash {
  clockId: ClockId;
  /** The epoch's key, which for a clock never reset is the clock's id. */
  epoch: string;
  /** Statements at odds with others about the same thing. */
  contested: StatementId[];
  /** Those of them that no one other statement disagrees with, only several together. */
  joint: StatementId[];
  /** Every enabled statement of this epoch: none of them is used. */
  unused: StatementId[];
  /** One minimal contradiction for each thing its statements disagree about. */
  conflicts: Conflict[];
}

interface Ranged {
  id: StatementId;
  low: number;
  high: number;
  edges: Edge[];
}

interface Disagreement {
  contested: StatementId[];
  conflict: Conflict;
}

/** Ranges that all describe the same value. */
function overlapClash(nodes: readonly string[], ranges: readonly Ranged[]): Disagreement | null {
  const latestStart = ranges.reduce((a, b) => (b.low > a.low ? b : a));
  const earliestEnd = ranges.reduce((a, b) => (b.high < a.high ? b : a));
  if (latestStart.low <= earliestEnd.high) return null;
  return {
    contested: ranges.filter((r) => r.low > earliestEnd.high || r.high < latestStart.low).map((r) => r.id),
    conflict: findConflict(nodes, [...earliestEnd.edges, ...latestStart.edges])!,
  };
}

/**
 * What is said of a drifting clock's error. Two checks need not agree, as long as
 * the clock could have drifted from one to the other in the time between them.
 */
function driftClash(nodes: readonly string[], ranges: readonly Ranged[], clock: DriftingClock): Disagreement | null {
  const checks = new Map(
    clock.sightings.flatMap((s) => {
      // As the check stands alone, whether or not it has a node of its own.
      if (s.window) return [[s.statementId, { ...s, node: 0, from: s.window.min, to: s.window.max }] as const];
      return s.node === 0 ? [[s.statementId, s] as const] : [];
    }),
  );
  const contested = new Set<StatementId>();
  let worst: { short: number; conflict: () => Conflict } | null = null;
  const clash = (a: Ranged, b: Ranged, short: number, conflict: () => Conflict) => {
    contested.add(a.id).add(b.id);
    if (!worst || short < worst.short) worst = { short, conflict };
  };
  for (const a of ranges) {
    for (const b of ranges) {
      if (a === b) continue;
      const [first, second] = [checks.get(a.id), checks.get(b.id)];
      if (first && second) {
        const edge = limitBetween(first, second, clock);
        if (edge.weight >= 0) continue;
        clash(a, b, edge.weight, () => ({
          statementIds: [a.id, b.id],
          cycle: [edge],
          total: edge.weight,
          eventIds: [],
          clockIds: [clock.clockId],
        }));
      } else if (a.high < b.low) {
        clash(a, b, a.high - b.low, () => findConflict(nodes, [...a.edges, ...b.edges])!);
      }
    }
  }
  const found = worst as { conflict: () => Conflict } | null;
  return found && { contested: [...contested], conflict: found.conflict() };
}

/** Errors stated at a reset are tested with the stated times of the resets, as limits on what was seen. */
function resetClash(nodes: readonly string[], own: ReadonlySet<StatementId>, clock: DriftingClock): Disagreement | null {
  if (!clock.atReset.some((f) => own.has(f.statementId))) return null;
  const times = new Set(clock.times.map((t) => t.statementId));
  const edges = driftEdges([clock], own, times);
  if (!bellmanFord(nodes.length, edges).cycle) return null;
  const conflict = findConflict(nodes, edges, [clock])!;
  return { contested: conflict.statementIds.filter((id) => own.has(id)), conflict };
}

/**
 * The statements that an error stated at a reset disagrees with, and that error,
 * taken two at a time. It is no range on the error in general, so the ranges above
 * never try it. A reading of an event cannot disagree with it alone.
 */
function atResetDisagreements(nodes: readonly string[], own: ReadonlySet<StatementId>, clock: DriftingClock): StatementId[] {
  const facts = clock.atReset.filter((f) => own.has(f.statementId));
  if (facts.length === 0) return [];
  const times = new Set(clock.times.map((t) => t.statementId));
  const none = { ...clock, sightings: [], standing: [], atReset: [] };
  const checks = clock.sightings.filter((s) => own.has(s.statementId) && (s.window || s.node === 0));
  const standing = clock.standing.filter((s) => own.has(s.statementId));
  const others = [
    ...checks.map((s) => ({ id: s.statementId, only: { ...none, sightings: [s] } })),
    ...standing.map((s) => ({ id: s.statementId, only: { ...none, standing: [s] } })),
    ...facts.map((f) => ({ id: f.statementId, only: { ...none, atReset: [f] } })),
  ];
  // One side of an error at one reset at a time, the most demanding first. What
  // disagrees with one disagrees with all before it, so not every pair is tried.
  const sides = [...new Set(facts.map((f) => f.node))].flatMap((node) => {
    const at = facts.filter((f) => f.node === node);
    return [
      at.map((f) => ({ ...f, max: Infinity })).sort((a, b) => b.min - a.min),
      at.map((f) => ({ ...f, min: -Infinity })).sort((a, b) => a.max - b.max),
    ];
  });
  const found = new Set<StatementId>();
  for (const side of sides) {
    let marked = 0;
    for (const { id, only } of others) {
      const disagrees = (i: number) =>
        bellmanFord(nodes.length, driftEdges([{ ...only, atReset: [side[i]!, ...only.atReset] }], undefined, times)).cycle !== null;
      if (!disagrees(0)) continue;
      found.add(id);
      if (marked === side.length || !disagrees(marked)) continue;
      let last = side.length - 1;
      while (marked < last) {
        const middle = Math.ceil((marked + last) / 2);
        if (disagrees(middle)) marked = middle;
        else last = middle - 1;
      }
      marked++;
    }
    for (const fact of side.slice(0, marked)) found.add(fact.statementId);
  }
  return [...found];
}

export function clockClashes(
  network: Network,
  nodes: readonly string[],
  compiled: readonly { statement: Statement; edges: Edge[] }[],
  drifting: readonly DriftingClock[],
): ClockClash[] {
  if (network.clocks.length === 0) return [];
  const clocks = new Map(network.clocks.map((c) => [c.id, c]));
  const driftingBy = new Map(drifting.map((d) => [d.key, d]));
  // Per epoch: what it says, leaving out the displays at its resets, and per thing
  // spoken of (the origin, or an event it read) the ranges given.
  const said = new Map<string, { own: StatementId[]; subjects: Map<string, Ranged[]> }>();
  for (const { statement, edges } of compiled) {
    const { relation } = statement;
    const key = epochOf(relation);
    if (key === null || !statement.enabled || !('clock' in relation)) continue;
    if (displayAt(clocks.get(relation.clock)!, relation)) continue;
    let epoch = said.get(key);
    if (!epoch) said.set(key, (epoch = { own: [], subjects: new Map() }));
    epoch.own.push(statement.id);
    // An error at a reset holds only then, so for a drifting clock it is no range on the error in general.
    if (relation.kind === 'offset' && typeof relation.at === 'string' && driftingBy.has(key)) continue;
    const { reference, target, min, max } = normalForm(relation);
    const about = reference === ORIGIN ? ORIGIN : target;
    let ranges = epoch.subjects.get(about);
    if (!ranges) epoch.subjects.set(about, (ranges = []));
    ranges.push({ id: statement.id, low: min ?? -Infinity, high: max ?? Infinity, edges });
  }

  return allEpochs(network.clocks).flatMap(({ clockId, key }): ClockClash[] => {
    const epoch = said.get(key);
    if (!epoch) return [];
    const drifts = driftingBy.get(key);
    const found = [...epoch.subjects].flatMap(
      ([about, ranges]) => (drifts && about === ORIGIN ? driftClash(nodes, ranges, drifts) : overlapClash(nodes, ranges)) ?? [],
    );
    const apart = new Set(found.flatMap((f) => f.contested));
    if (drifts && found.length === 0) found.push(...[resetClash(nodes, new Set(epoch.own), drifts) ?? []].flat());
    if (found.length === 0) return [];
    if (drifts) for (const id of atResetDisagreements(nodes, new Set(epoch.own), drifts)) apart.add(id);
    const contested = new Set([...found.flatMap((f) => f.contested), ...apart]);
    const named = epoch.own.filter((id) => contested.has(id));
    const joint = named.filter((id) => !apart.has(id));
    return [{ clockId, epoch: key, contested: named, joint, unused: epoch.own, conflicts: found.map((f) => f.conflict) }];
  });
}
