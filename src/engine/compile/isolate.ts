// What to use when resets make some statements impossible together. A reset adds
// order: what was seen before it, what after. Those limits and the displays at
// the reset are "ties", and are put in last, so that one wrong date cannot take
// every epoch of a clock with it. The rules are in docs/design/clock-resets.md.
import { clockNode, momentNode } from '../domain/clocks';
import { displayAt, epochOf, epochsOf, isUnassigned } from '../domain/epochs';
import { normalForm, relationClock, relationEvents } from '../domain/relations';
import type { ClockId, EventId, Network, Relation, ResetId, Statement, StatementId } from '../domain/types';
import { bellmanFord } from '../graph/bellmanFord';
import { edgeGroup, eventGroups } from '../graph/components';
import { distancesFrom } from '../graph/shortestPath';
import { findConflict, type Conflict } from '../explain/conflict';
import { clockClashes, type ClockClash } from './clockClashes';
import { statementsOf, type Edge, type ResetSide } from './compile';
import { driftEdges, driftLinks, type DriftingClock } from './drift';

export interface ResetPart {
  clockId: ClockId;
  resetId: ResetId;
  /** One side of the reset, or its order with the reset before it. */
  side: ResetSide;
}

/** Why a statement was left unused when something about a reset did not fit. */
export type Ground =
  /** A reading or check that cannot be on the side of the reset it is filed on. */
  | 'filed'
  /** Said of a part of the clock that its display at the reset cannot be true with. */
  | 'part'
  /** A stated time of a reset that takes part. */
  | 'time'
  /** An error stated for a part of the clock that takes part. */
  | 'error'
  /** Without it alone, the limits at the reset could all hold. */
  | 'alone'
  /** Said beside a reset, where the clash is not put down to single statements. */
  | 'beside'
  /** What the clock showed at a reset, on a side set aside. */
  | 'display';

type Reason = readonly [Ground, readonly StatementId[]];

export interface ResetBreak {
  /** What was set aside. */
  parts: ResetPart[];
  /** The statements not used on this account. */
  statementIds: StatementId[];
  /** Why each of those is among them. One may be there for several reasons. */
  grounds: Reason[];
  /** One minimal reason it could not all be true. */
  conflict: Conflict;
}

/** A stated time of a reset that a part of a clock cannot be true with. */
export interface Misdated {
  statementId: StatementId;
  epoch: string;
}

interface Unit extends ResetPart {
  key: string;
  /** The epoch on this side. */
  epoch: string | null;
  /** The reset events whose times this is measured against. */
  events: EventId[];
  ties: Edge[];
  /** Readings of the moment of the reset on this side. */
  displays: StatementId[];
}

interface Input {
  network: Network;
  nodes: string[];
  index: Map<string, number>;
  compiled: readonly { statement: Statement; edges: Edge[] }[];
  drifting: readonly DriftingClock[];
  clashes: readonly ClockClash[];
}

const isTime = (r: Relation) => r.kind === 'at' || r.kind === 'within';

export function isolate({ network, nodes, index, compiled, drifting, clashes }: Input) {
  const clocks = new Map(network.clocks.map((c) => [c.id, c]));
  const placed = compiled.filter((c) => c.statement.enabled && !isUnassigned(c.statement.relation));
  const byId = new Map(placed.map((c) => [c.statement.id, c.statement.relation]));
  const own = (key: string) => placed.filter((c) => epochOf(c.statement.relation) === key);
  const isDisplay = (r: Relation) => 'clock' in r && displayAt(clocks.get(r.clock)!, r) !== null;
  const driftKeys = new Set(drifting.map((d) => d.key));

  /** The limits of statements that are not about a drifting clock. */
  const plain = (ids: ReadonlySet<StatementId>): Edge[] =>
    placed.flatMap((c) => (ids.has(c.statement.id) && !driftKeys.has(epochOf(c.statement.relation) ?? '') ? c.edges : []));
  /** The limits these statements make. */
  const build = (ids: ReadonlySet<StatementId>): Edge[] => [...plain(ids), ...driftEdges(drifting, ids)];

  const linksFor = (ids: ReadonlySet<StatementId>): Edge[] =>
    [...ids].flatMap((id) => {
      const r = byId.get(id)!;
      if (r.kind !== 'reading' && r.kind !== 'calibration') return [];
      const seen = r.kind === 'reading' ? index.get(r.event)! : (index.get(momentNode(id)) ?? 0);
      return [{ from: seen, to: index.get(clockNode(epochOf(r)!))!, weight: Infinity, statementId: id }];
    });
  const nodeOf = (id: StatementId): number => {
    const r = byId.get(id)!;
    if (r.kind === 'reading' || r.kind === 'at' || r.kind === 'within') return index.get(r.event)!;
    if (r.kind === 'calibration') return index.get(momentNode(id)) ?? index.get(clockNode(epochOf(r)!))!;
    if (r.kind === 'offset') return index.get(clockNode(epochOf(r)!))!;
    return index.get(normalForm(r).target)!;
  };

  // A part that is only impossible beside a stated reset time puts that time in doubt.
  const misdated = new Set<StatementId>();
  const datedWrong: Misdated[] = [];
  for (const clock of drifting) {
    if (clock.times.length === 0 || !clashes.some((c) => c.epoch === clock.key)) continue;
    const undated = drifting.map((d) => (d === clock ? { ...d, times: [] } : d));
    if (clockClashes(network, nodes, compiled, undated).some((c) => c.epoch === clock.key)) continue;
    for (const { statementId } of clock.times) if (byId.has(statementId)) misdated.add(statementId);
    for (const { statementId } of clock.times) if (misdated.has(statementId)) datedWrong.push({ statementId, epoch: clock.key });
  }

  // Groups without any ties.
  const clashing = new Set(clashes.map((c) => c.epoch));
  const basic = placed
    .map((c) => c.statement)
    .filter((s) => !clashing.has(epochOf(s.relation) ?? '') && !isDisplay(s.relation) && !misdated.has(s.id));
  const basicIds = new Set(basic.map((s) => s.id));
  const together = build(basicIds);
  const groups = eventGroups(nodes.length, [...together, ...linksFor(basicIds)]);
  const inGroup = new Map<number, Edge[]>();
  for (const edge of together) {
    const group = edgeGroup(groups, edge);
    const list = inGroup.get(group);
    if (list) list.push(edge);
    else inGroup.set(group, [edge]);
  }
  const broken = new Set<number>();
  /** Every statement in a group found impossible, the reset times it leaned on among them. */
  const condemned = new Set<StatementId>();
  for (const [group, list] of inGroup) {
    if (group < 0 || !bellmanFord(nodes.length, list).cycle) continue;
    broken.add(group);
    for (const id of list.flatMap(statementsOf)) condemned.add(id);
  }
  const bad = new Set(nodes.map((_, i) => i).filter((i) => i > 0 && broken.has(groups[i]!)));
  const sound = (event: EventId) => !bad.has(index.get(event)!);
  const base = new Set([...basicIds].filter((id) => !bad.has(nodeOf(id))));

  // The ties.
  const units: Unit[] = [];
  for (const clock of network.clocks) {
    const parts = epochsOf(clock);
    let previous: EventId | null = null;
    for (let i = 1; i < parts.length; i++) {
      const reset = parts[i]!.begin!;
      if (!sound(reset.event)) continue;
      const R = index.get(reset.event)!;
      const at = { clockId: clock.id, resetId: reset.id };
      if (previous !== null) {
        const tie: Edge = { from: R, to: index.get(previous)!, weight: 0, statementId: '', tie: { ...at, side: 'order' } };
        units.push({ ...at, side: 'order', key: `${clock.id} ${reset.id} order`, epoch: null, events: [previous, reset.event], ties: [tie], displays: [] });
      }
      previous = reset.event;
      for (const [side, epoch] of [['before', parts[i - 1]!], ['after', parts[i]!]] as const) {
        const ties: Edge[] = [];
        const displays: StatementId[] = [];
        const tie = (from: number, to: number, weight: number, id: StatementId) =>
          ties.push({ from, to, weight, statementId: id, tie: { ...at, side } });
        for (const { statement: { id, relation: r } } of own(epoch.key)) {
          const display = displayAt(clock, r);
          if (display) {
            // A part caught in a contradiction says nothing by its display, and must
            // not draw the event of the reset into that contradiction.
            if (display.reset.id === reset.id && display.side === side && !bad.has(index.get(clockNode(epoch.key))!)) displays.push(id);
            continue;
          }
          if (!base.has(id)) continue;
          if (r.kind === 'reading' || r.kind === 'calibration') {
            const seen = r.kind === 'reading' ? index.get(r.event)! : index.get(momentNode(id))!;
            if (side === 'before') tie(R, seen, 0, id);
            else tie(seen, R, 0, id);
          } else if (r.kind === 'offset' && typeof r.at === 'number') {
            if (side === 'before') tie(R, 0, 0 - r.at, id);
            else tie(0, R, r.at, id);
          }
        }
        if (ties.length + displays.length > 0) {
          units.push({ ...at, side, key: `${clock.id} ${reset.id} ${side}`, epoch: epoch.key, events: [reset.event], ties, displays });
        }
      }
    }
  }

  const limitsOf = (ids: Iterable<StatementId>) => build(new Set(ids));
  const possible = (ids: Iterable<StatementId>, ties: readonly Edge[] = []) =>
    !bellmanFord(nodes.length, [...limitsOf(ids), ...ties]).cycle;

  const withheld = new Set<StatementId>(misdated);
  const aside = new Set<string>();
  const breaks: ResetBreak[] = [];
  const kept = () => new Set([...base].filter((id) => !withheld.has(id)));
  const tiesOf = (some: readonly Unit[]) => some.flatMap((u) => u.ties);
  const displaysOf = (some: readonly Unit[]) => some.flatMap((u) => u.displays);

  const setAside = (some: readonly Unit[]) => {
    for (const unit of some) {
      aside.add(unit.key);
      for (const id of unit.displays) withheld.add(id);
    }
  };

  /** A reason these could not all be true, noted before any of them is taken away. */
  const note = (from: ReadonlySet<StatementId>, some: readonly Unit[]) => {
    const conflict = findConflict(nodes, [...limitsOf([...from, ...displaysOf(some)]), ...tiesOf(some)], drifting);
    const record = (parts: readonly Unit[], reasons: readonly Reason[]) => {
      if (!conflict) return;
      const grounds = [...reasons, ['display', displaysOf(parts)] as const].filter(([, ids]) => ids.length > 0);
      breaks.push({
        parts: parts.map(({ clockId, resetId, side }) => ({ clockId, resetId, side })),
        statementIds: [...new Set(grounds.flatMap(([, ids]) => ids))],
        grounds,
        conflict,
      });
    };
    return { conflict, record };
  };

  /**
   * What is wrong need not be beside the reset where it shows: another clock may
   * have carried it there. So each statement that would by itself let these ties
   * fit is in doubt, wherever it is. Such a statement is part of every reason
   * they cannot, so only those of the reason found need trying.
   */
  const causes = (from: ReadonlySet<StatementId>, failed: readonly Unit[], conflict: Conflict | null) => {
    const named = new Set(conflict?.statementIds);
    const shown = [...from, ...displaysOf(failed)];
    return [...from].filter((id) => named.has(id) && possible(shown.filter((x) => x !== id), tiesOf(failed)));
  };

  /** The causes, or if none is found to be enough, everything said in the parts beside the reset. */
  const distrust = (from: ReadonlySet<StatementId>, failed: readonly Unit[], conflict: Conflict | null): Reason => {
    const alone = causes(from, failed, conflict);
    if (alone.length > 0) return ['alone', alone];
    const keys = new Set(failed.flatMap((u) => u.epoch ?? []));
    for (const unit of failed.filter((u) => u.side === 'order')) {
      for (const e of epochsOf(clocks.get(unit.clockId)!)) {
        if ([e.begin, e.end].some((r) => r && unit.events.includes(r.event))) keys.add(e.key);
      }
    }
    const beside = [...keys].flatMap((key) =>
      own(key).filter((c) => !isDisplay(c.statement.relation) && from.has(c.statement.id)).map((c) => c.statement.id),
    );
    return ['beside', beside];
  };

  /** What `doubt` found, told apart by what kind of thing each says. */
  const byKind = (ids: readonly StatementId[]): Reason[] => [
    ['time', ids.filter((id) => isTime(byId.get(id)!))],
    ['error', ids.filter((id) => !isTime(byId.get(id)!))],
  ];
  const all = (reasons: readonly Reason[]) => reasons.flatMap(([, ids]) => ids);

  /** The readings and checks that cannot be on the side they were filed, for these ties. */
  const suspects = (from: ReadonlySet<StatementId>, failed: readonly Unit[]) => {
    const found = new Set<StatementId>();
    for (const extra of [[], ...failed.map((u) => u.displays), displaysOf(failed)]) {
      const edges = limitsOf([...from, ...extra]);
      if (bellmanFord(nodes.length, edges).cycle) continue;
      const known = new Map<number, number[]>();
      const distance = (a: number, b: number) => {
        let row = known.get(a);
        if (!row) known.set(a, (row = distancesFrom(nodes.length, edges, a)));
        return row[b]!;
      };
      const alone = (x: Edge) => distance(x.to, x.from) + x.weight >= 0;
      for (const unit of failed) {
        const partners = [null, ...tiesOf(failed.filter((u) => u !== unit))];
        for (const x of unit.ties) {
          const id = x.statementId;
          if (!id || found.has(id)) continue;
          const clash = partners.some((y) => {
            if (!y) return !alone(x);
            if (!alone(y)) return false;
            return !alone(x) || x.weight + distance(x.to, y.from) + y.weight + distance(y.to, x.from) < 0;
          });
          if (clash) found.add(id);
        }
      }
    }
    return found;
  };

  /** A display that cannot be true beside its own epoch takes that epoch with it. */
  const quarantine = (from: ReadonlySet<StatementId>, failed: readonly Unit[]): StatementId[] => {
    const displays = displaysOf(failed);
    if (displays.length === 0 || possible([...from, ...displays])) return [];
    const theirs = new Set(failed.flatMap((u) => own(u.epoch ?? '').filter((c) => !isDisplay(c.statement.relation)).map((c) => c.statement.id)));
    return possible([...[...from].filter((id) => !theirs.has(id)), ...displays]) ? [...theirs] : [];
  };

  /**
   * Whatever else these sides need in order to clash is in doubt with them. The
   * errors stated for their epochs are withheld. So is a stated time of the reset,
   * or both its sides are set aside if something else fixes that time.
   */
  const doubt = (from: ReadonlySet<StatementId>, failed: readonly Unit[]) => {
    const events = new Set(failed.flatMap((u) => u.events));
    const epochs = new Set(failed.map((u) => u.epoch));
    const fitsWithout = (ids: readonly StatementId[]) => {
      const gone = new Set(ids);
      return possible([...from, ...displaysOf(failed)].filter((id) => !gone.has(id)), tiesOf(failed));
    };
    const errors = [...from].filter((id) => {
      const r = byId.get(id)!;
      return (r.kind === 'offset' || r.kind === 'calibration') && epochs.has(epochOf(r));
    });
    const also = errors.length > 0 && fitsWithout(errors) ? errors : [];
    const outside = [...from].filter((id) => {
      const r = byId.get(id)!;
      return relationClock(r) !== failed[0]!.clockId && relationEvents(r).some((e) => events.has(e));
    });
    const times = outside.filter((id) => isTime(byId.get(id)!));
    if (times.length > 0 && fitsWithout(times)) return { statements: [...times, ...also], sides: [] as Unit[] };
    const sides = outside.length > 0 && fitsWithout(outside) ? units.filter((u) => u.side !== 'order' && events.has(u.events[0]!)) : [];
    return { statements: also, sides };
  };

  if (!possible([...base, ...displaysOf(units)], tiesOf(units))) {
    // Each side of a reset, and the order of two resets, alone.
    const first = units.filter((u) => !possible([...base, ...u.displays], u.ties));
    const found: StatementId[] = [];
    const doubted: Unit[] = [];
    for (const unit of first) {
      const { conflict, record } = note(base, [unit]);
      const misfiled = suspects(base, [unit]);
      const epoch = unit.epoch ? quarantine(new Set([...base].filter((id) => !misfiled.has(id))), [unit]) : [];
      const { statements, sides } = doubt(base, [unit]);
      const reasons: Reason[] = [['filed', [...misfiled]], ['part', epoch], ...byKind(statements), distrust(base, [unit], conflict)];
      record([unit, ...sides], reasons);
      found.push(...all(reasons));
      doubted.push(...sides);
    }
    setAside([...first, ...doubted]);
    for (const id of found) withheld.add(id);

    // Each reset whose two sides do not fit together.
    const after = kept();
    const second: Unit[] = [];
    const more: StatementId[] = [];
    for (const reset of new Set(units.map((u) => `${u.clockId} ${u.resetId}`))) {
      const sides = units.filter((u) => `${u.clockId} ${u.resetId}` === reset && u.side !== 'order' && !aside.has(u.key));
      if (sides.length < 2) continue;
      const live = sides.map((u) => ({
        ...u,
        ties: u.ties.filter((t) => !withheld.has(t.statementId)),
        displays: u.displays.filter((id) => !withheld.has(id)),
      }));
      if (possible([...after, ...displaysOf(live)], tiesOf(live))) continue;
      const { conflict, record } = note(after, live);
      const misfiled = suspects(after, live);
      const epochs = quarantine(new Set([...after].filter((id) => !misfiled.has(id))), live);
      const { statements, sides: others } = doubt(after, live);
      const reasons: Reason[] = [['filed', [...misfiled]], ['part', epochs], ...byKind(statements), distrust(after, live, conflict)];
      record([...live, ...others], reasons);
      second.push(...live, ...others);
      more.push(...all(reasons));
    }
    setAside(second);
    for (const id of more) withheld.add(id);

    // Every tie in any linked group that still does not fit.
    const live = units
      .filter((u) => !aside.has(u.key))
      .map((u) => ({
        ...u,
        ties: u.ties.filter((t) => !withheld.has(t.statementId)),
        displays: u.displays.filter((id) => !withheld.has(id)),
      }));
    const ids = new Set([...kept(), ...displaysOf(live)]);
    const limits = [...limitsOf(ids), ...tiesOf(live)];
    const groups = eventGroups(nodes.length, [...limits, ...linksFor(ids)]);
    const broken = new Set<number>();
    for (const group of new Set(limits.map((e) => edgeGroup(groups, e)))) {
      if (bellmanFord(nodes.length, limits.filter((e) => edgeGroup(groups, e) === group)).cycle) broken.add(group);
    }
    if (broken.size > 0) {
      const inside = live.filter(
        (u) => u.ties.some((t) => broken.has(edgeGroup(groups, t))) || u.displays.some((id) => broken.has(groups[nodeOf(id)]!)),
      );
      const { conflict, record } = note(kept(), inside);
      const events = new Set(inside.flatMap((u) => u.events));
      const times = [...ids].filter((id) => {
        const r = byId.get(id)!;
        return (r.kind === 'at' || r.kind === 'within') && events.has(r.event);
      });
      const rest = [...ids].filter((id) => !times.includes(id));
      const epochs = new Set(inside.map((u) => u.epoch));
      const theirs = [...epochs].flatMap((key) =>
        own(key ?? '').filter((c) => !isDisplay(c.statement.relation)).map((c) => c.statement.id),
      );
      const reasons: Reason[] = [
        ['time', times.length > 0 && possible(rest, tiesOf(live)) ? times : []],
        ['beside', theirs],
        ['alone', causes(kept(), live, conflict)],
      ];
      record(inside, reasons);
      setAside(inside);
      for (const id of all(reasons)) withheld.add(id);
    }
  }

  const live = units.filter((u) => !aside.has(u.key));
  // Statements caught in a contradiction of their own stay, for the solver to report.
  const used = new Set([...kept(), ...[...basicIds].filter((id) => !base.has(id)), ...displaysOf(live).filter((id) => !withheld.has(id))]);
  // A doubted time still counts inside its own contradicted group, or that group would look sound.
  const doubted = [...basicIds].filter((id) => !base.has(id) && isTime(byId.get(id)!));
  const timed = new Set([...used, ...doubted]);
  const inUse = (s: { statementId: StatementId }) => used.has(s.statementId);
  const usedDrifting = drifting.map((d) => ({
    ...d,
    sightings: d.sightings.filter(inUse),
    standing: d.standing.filter(inUse),
    atReset: d.atReset.filter(inUse),
    // An impossible part keeps the times that showed it so, even if a tie later put them in doubt.
    times: d.times.filter((t) => timed.has(t.statementId) || (bad.has(d.node) && condemned.has(t.statementId))),
  }));
  const edges = [
    ...plain(used),
    ...driftEdges(usedDrifting, used, { has: () => true }),
    ...tiesOf(live).filter((t) => !withheld.has(t.statementId)),
  ];
  return { edges, drifting: usedDrifting, links: driftLinks(usedDrifting), breaks, misdated: datedWrong, withheld: [...withheld] };
}
