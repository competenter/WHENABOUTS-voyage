// A second solver for clocks that are reset, written from the rules in
// docs/design/clock-resets.md. It shares no code with the application: every
// part of a clock is treated as a clock of its own, order is added as limits,
// and each question is answered by closing the whole set of limits again.
import { clockNode, greatest, ORIGIN, type Relation } from '../meaning';
import { close, furthest } from '../reference';
import {
  allEpochs,
  clockOfStatement,
  displayOf,
  epochOfStatement,
  epochsOf,
  statedTime,
  unassigned,
  type Answer,
  type Epoch,
  type ResetCase,
  type ResetStatement,
  type Window,
} from './model';

/** t[to] - t[from] <= most */
export interface Limit {
  from: string;
  to: string;
  most: number;
}

const moment = (id: string) => `@moment:${id}`;

/** The limits from stating what one statement means between its two moments. */
function meant(r: Relation, a: string, b: string): Limit[] {
  return [
    { from: a, to: b, most: greatest(r, a, b) },
    { from: b, to: a, most: greatest(r, b, a) },
  ].filter((l) => l.most < Infinity);
}

const between = (node: string, min: number | null, max: number | null): Limit[] =>
  [
    ...(max === null ? [] : [{ from: ORIGIN, to: node, most: max }]),
    ...(min === null ? [] : [{ from: node, to: ORIGIN, most: 0 - min }]),
  ];

function plainLimits({ id, relation: r }: ResetStatement, key: string): Limit[] {
  if (r.kind === 'reading') {
    const reading: Relation = { kind: 'reading', event: r.event, clock: key, shown: r.shown, early: r.early, late: r.late };
    return meant(reading, clockNode(key), r.event);
  }
  if (r.kind === 'offset') {
    const offset: Relation = { kind: 'offset', clock: key, min: r.min, max: r.max };
    return meant(offset, ORIGIN, clockNode(key));
  }
  if (r.kind === 'calibration') {
    const node = moment(id);
    const reading: Relation = { kind: 'reading', event: node, clock: key, shown: r.shown, early: r.early, late: r.late };
    return [...between(node, r.min, r.max), ...meant(reading, clockNode(key), node)];
  }
  if (r.kind === 'within') return between(r.event, r.min, r.max);
  const [a, b] =
    r.kind === 'before'
      ? [r.first, r.second]
      : r.kind === 'after'
        ? [r.reference, r.subject]
        : r.kind === 'at'
          ? [ORIGIN, r.event]
          : [r.reference, r.target];
  return meant(r, a, b);
}

/** Everything one drifting part of a clock says about true times. */
function driftLimits(c: ResetCase, epoch: Epoch, statements: readonly ResetStatement[], stated: ReadonlySet<string>): Limit[] {
  const rate = epoch.rate!;
  const limits: Limit[] = [];
  const seen: { node: string; low: number; high: number }[] = [];
  const always: { min: number; max: number }[] = [];
  /** An error said to hold at the reset that begins or ends this part. */
  const atReset: { event: string; min: number; max: number }[] = [];
  for (const { id, relation: r } of statements) {
    if (r.kind === 'reading') seen.push({ node: r.event, low: r.shown - r.early, high: r.shown + r.late });
    if (r.kind === 'calibration') {
      seen.push({ node: moment(id), low: r.shown - r.early, high: r.shown + r.late });
      limits.push(...between(moment(id), r.min, r.max));
    }
    if (r.kind === 'offset') {
      const min = r.min ?? -Infinity;
      const max = r.max ?? Infinity;
      if (r.at === undefined) always.push({ min, max });
      else if (typeof r.at === 'number') {
        seen.push({ node: moment(id), low: r.at + min, high: r.at + max });
        limits.push(...between(moment(id), r.at, r.at));
      } else {
        const reset = r.at === 'start' ? epoch.begin : epoch.end;
        atReset.push({ event: reset!.event, min, max });
      }
    }
  }
  const add = (from: string, to: string, most: number) => {
    if (most < Infinity) limits.push({ from, to, most });
  };
  for (const a of seen) {
    for (const { min, max } of always) {
      add(ORIGIN, a.node, a.high - min);
      add(a.node, ORIGIN, max - a.low);
    }
    for (const b of seen) {
      if (a === b) continue;
      const shown = b.high - a.low;
      add(a.node, b.node, a.node === b.node ? shown : furthest(shown, rate, 'whole'));
    }
    for (const fact of atReset) {
      if (a.node === fact.event) {
        // Seen at the very moment the error is stated for.
        add(ORIGIN, a.node, a.high - fact.min);
        add(a.node, ORIGIN, fact.max - a.low);
        continue;
      }
      const { min, max } = statedTime(c, fact.event, stated);
      if (min === -Infinity || max === Infinity || min > max) continue;
      // As a check at either end of the stated time, whichever allows more.
      const later = Math.max(...[min, max].map((s) => s + furthest(a.high - s - fact.min, rate, 'whole')));
      const earlier = Math.max(...[min, max].map((s) => furthest(s + fact.max - a.low, rate, 'whole') - s));
      add(ORIGIN, a.node, later);
      add(a.node, ORIGIN, earlier);
    }
  }
  for (const a of always) {
    for (const b of always) add(ORIGIN, ORIGIN, b.max - a.min);
    for (const b of atReset) {
      add(ORIGIN, ORIGIN, a.max - b.min);
      add(ORIGIN, ORIGIN, b.max - a.min);
    }
  }
  for (const a of atReset) for (const b of atReset) if (a.event === b.event) add(ORIGIN, ORIGIN, b.max - a.min);
  return limits;
}

const nodesIn = (limits: readonly Limit[]) => [...new Set([ORIGIN, ...limits.flatMap((l) => [l.from, l.to])])];

/** The limits these statements make, with nothing about order. `stated` are those whose stated times may be relied on. */
export function limitsFrom(c: ResetCase, ids: ReadonlySet<string>, stated: ReadonlySet<string> = ids): Limit[] {
  const placed = c.statements.filter((s) => s.enabled && !unassigned(s));
  return [
    ...placed.filter((s) => ids.has(s.id) && clockOfStatement(s) === null).flatMap((s) => plainLimits(s, '')),
    ...allEpochs(c).flatMap((epoch) => {
      const statements = placed.filter((s) => ids.has(s.id) && epochOfStatement(s) === epoch.key);
      return epoch.rate ? driftLimits(c, epoch, statements, stated) : statements.flatMap((s) => plainLimits(s, epoch.key));
    }),
  ];
}

/** Whether the limits can all hold. */
export const fits = (limits: readonly Limit[]) => close(nodesIn(limits), limits) !== null;

/** Why a statement was put in doubt, in the words docs/design/what-if.md uses for the kinds. */
export type Doubt = 'contested' | 'misdated' | 'filed' | 'part' | 'time' | 'error' | 'alone' | 'beside' | 'display';

function unionFind() {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const up = parent.get(x) ?? x;
    if (up === x) return x;
    const root = find(up);
    parent.set(x, root);
    return root;
  };
  return { find, join: (a: string, b: string) => void parent.set(find(a), find(b)) };
}

interface Tie {
  /** The statement whose side of the reset this is. Null for the order of two resets. */
  id: string | null;
  limit: Limit;
}

interface Unit {
  key: string;
  reset: string;
  kind: 'before' | 'after' | 'order';
  ties: Tie[];
  /** Readings of the moment of the reset on this side. */
  displays: string[];
  /** The part of the clock on this side. */
  epoch: string | null;
  clock: string;
  /** The reset events whose times this is measured against. */
  events: string[];
}

export interface Analysis {
  answer: Answer;
  /** The largest t[b] - t[a] in what was used, over events, moments and clock nodes. */
  most(a: string, b: string): number;
  nodes: string[];
  /** What was not used, for testing a history against the rest. */
  left: { statements: Set<string>; ties: Set<string>; resets: Set<string> };
  /** Every reason each statement was marked for, over all the contradictions. */
  doubts: Map<string, Set<Doubt>>;
}

export const reference = (c: ResetCase): Answer => analyse(c).answer;

export function analyse(c: ResetCase): Analysis {
  const epochs = allEpochs(c);
  const enabled = c.statements.filter((s) => s.enabled);
  const byId = new Map(enabled.map((s) => [s.id, s]));
  const unplaced = enabled.filter(unassigned).map((s) => s.id);
  const placed = enabled.filter((s) => !unassigned(s));
  const own = (key: string) => placed.filter((s) => epochOfStatement(s) === key);
  const isDisplay = (s: ResetStatement) => displayOf(c, s) !== null;
  const allIds = new Set(placed.map((s) => s.id));

  const build = (ids: ReadonlySet<string>, stated: ReadonlySet<string>) => limitsFrom(c, ids, stated);
  const doubts = new Map<string, Set<Doubt>>();
  const mark = (ids: Iterable<string>, why: Doubt) => {
    for (const id of ids) doubts.set(id, (doubts.get(id) ?? new Set<Doubt>()).add(why));
  };
  const kind = (ids: readonly string[]) => {
    for (const id of ids) mark([id], ['at', 'within'].includes(byId.get(id)!.relation.kind) ? 'time' : 'error');
  };

  // Each part of a clock alone, with nothing about order or the displays at its resets.
  const clashing = epochs.filter((epoch) => !fits(build(new Set(own(epoch.key).filter((s) => !isDisplay(s)).map((s) => s.id)), allIds))).map((e) => e.key);

  // A part that is only impossible beside a stated reset time puts that time in doubt.
  const misdated = new Set<string>();
  for (const epoch of epochs) {
    if (!clashing.includes(epoch.key)) continue;
    const ends = [epoch.begin?.event, epoch.end?.event];
    const times = placed.filter((s) => (s.relation.kind === 'at' || s.relation.kind === 'within') && ends.includes(s.relation.event)).map((s) => s.id);
    const mine = own(epoch.key).filter((s) => !isDisplay(s)).map((s) => s.id);
    if (times.length > 0 && fits(build(new Set(mine), new Set([...allIds].filter((id) => !times.includes(id)))))) for (const id of times) misdated.add(id);
  }

  mark(misdated, 'misdated');
  // A statement of a clashing part that cannot be true beside some one other statement of it.
  for (const key of clashing) {
    const mine = own(key).filter((s) => !isDisplay(s));
    for (const a of mine) {
      if (mine.some((b) => b !== a && !fits(build(new Set([a.id, b.id]), allIds)))) mark([a.id], 'contested');
    }
  }

  // Groups without any ties.
  const basic = placed.filter((s) => !clashing.includes(epochOfStatement(s) ?? '') && !isDisplay(s) && !misdated.has(s.id));
  const nodeOf = (s: ResetStatement): string => {
    const r = s.relation;
    if (r.kind === 'reading' || r.kind === 'at' || r.kind === 'within') return r.event;
    if (r.kind === 'calibration') return moment(s.id);
    if (r.kind === 'offset') return clockNode(epochOfStatement(s)!);
    return r.kind === 'before' ? r.first : r.kind === 'after' ? r.subject : r.target;
  };
  const grouped = (ids: ReadonlySet<string>, limits: readonly Limit[]) => {
    const groups = unionFind();
    for (const { from, to } of limits) if (from !== ORIGIN && to !== ORIGIN) groups.join(from, to);
    for (const s of placed) {
      if (!ids.has(s.id)) continue;
      const r = s.relation;
      if (r.kind === 'reading') groups.join(clockNode(epochOfStatement(s)!), r.event);
      if (r.kind === 'calibration') groups.join(clockNode(epochOfStatement(s)!), moment(s.id));
    }
    return groups;
  };
  const together = new Set(basic.map((s) => s.id));
  const joined = build(together, together);
  const component = grouped(together, joined);
  const bad = new Set<string>();
  for (const root of new Set(nodesIn(joined).filter((n) => n !== ORIGIN).map(component.find))) {
    const inside = joined.filter((l) => component.find(l.from === ORIGIN ? l.to : l.from) === root && (l.from !== ORIGIN || l.to !== ORIGIN));
    if (!fits(inside)) bad.add(root);
  }
  // A drifting part has no limits on its own node, but its readings still join it to them.
  const names = [...nodesIn(joined), ...basic.map(nodeOf), ...c.events, ...epochs.map((e) => clockNode(e.key))];
  const conflictedNodes = new Set(names.filter((n) => n !== ORIGIN && bad.has(component.find(n))));
  const sound = (node: string) => !conflictedNodes.has(node);
  const base = new Set(basic.filter((s) => sound(nodeOf(s))).map((s) => s.id));

  // The ties: what exists only because of a reset.
  const units: Unit[] = [];
  for (const clock of c.clocks) {
    const parts = epochsOf(c, clock);
    let previous: string | null = null;
    parts.slice(1).forEach((after, i) => {
      const reset = after.begin!;
      const before = parts[i]!;
      if (!sound(reset.event)) return;
      const R = reset.event;
      if (previous !== null) {
        const ties = [{ id: null, limit: { from: R, to: previous, most: 0 } }];
        units.push({ key: `${reset.id} order`, reset: reset.id, kind: 'order', ties, displays: [], epoch: null, clock, events: [previous, R] });
      }
      previous = R;
      for (const [side, epoch] of [['before', before], ['after', after]] as const) {
        const ties: Tie[] = [];
        const displays: string[] = [];
        for (const s of own(epoch.key)) {
          const r = s.relation;
          const display = displayOf(c, s);
          if (display) {
            // A part caught in a contradiction says nothing by its display either.
            if (display.reset.id === reset.id && display.side === side && sound(clockNode(epoch.key))) displays.push(s.id);
            continue;
          }
          if (!base.has(s.id)) continue;
          if (r.kind === 'reading' || r.kind === 'calibration') {
            const x = r.kind === 'reading' ? r.event : moment(s.id);
            ties.push({ id: s.id, limit: side === 'before' ? { from: R, to: x, most: 0 } : { from: x, to: R, most: 0 } });
          } else if (r.kind === 'offset' && typeof r.at === 'number') {
            ties.push({ id: s.id, limit: side === 'before' ? { from: R, to: ORIGIN, most: 0 - r.at } : { from: ORIGIN, to: R, most: r.at } });
          }
        }
        if (ties.length + displays.length > 0) {
          units.push({ key: `${reset.id} ${side}`, reset: reset.id, kind: side, ties, displays, epoch: epoch.key, clock, events: [R] });
        }
      }
    });
  }

  const possible = (ids: Iterable<string>, ties: readonly Limit[] = []) => {
    const set = new Set(ids);
    return fits([...build(set, set), ...ties]);
  };

  const withheld = new Set<string>(misdated);
  const setAside = new Set<string>();
  const kept = () => new Set([...base].filter((id) => !withheld.has(id)));
  const aside = (unit: Unit) => {
    setAside.add(unit.key);
    for (const id of unit.displays) withheld.add(id);
    mark(unit.displays, 'display');
  };

  /** The readings and checks that cannot be on the side they were filed, for these ties. */
  const suspects = (from: ReadonlySet<string>, failed: readonly Unit[]) => {
    const found = new Set<string>();
    const displays = [[], ...failed.map((u) => u.displays), failed.flatMap((u) => u.displays)].map((d) => [...from, ...d]).filter((ids) => possible(ids));
    for (const unit of failed) {
      const partners = [null, ...failed.filter((u) => u !== unit).flatMap((u) => u.ties)];
      for (const x of unit.ties) {
        if (x.id === null) continue;
        const clash = displays.some((ids) =>
          partners.some((y) => (y ? possible(ids, [y.limit]) && !possible(ids, [x.limit, y.limit]) : !possible(ids, [x.limit]))),
        );
        if (clash) found.add(x.id);
      }
    }
    return found;
  };

  /** A display that cannot be true beside its own part of the clock takes that part with it. */
  const quarantine = (from: ReadonlySet<string>, failed: readonly Unit[], parts: readonly string[]) => {
    const displays = failed.flatMap((u) => u.displays);
    if (displays.length === 0 || possible([...from, ...displays])) return [];
    const theirs = new Set(parts.flatMap((key) => own(key).filter((s) => !isDisplay(s)).map((s) => s.id)));
    const rest = [...from].filter((id) => !theirs.has(id));
    return possible([...rest, ...displays]) ? [...theirs] : [];
  };

  /**
   * Whatever else these sides need in order to clash is in doubt with them. The
   * errors stated for their parts of the clock are withheld. So is a stated time
   * of the reset, or both its sides are set aside if something else fixes it.
   */
  const doubt = (from: ReadonlySet<string>, failed: readonly Unit[]) => {
    const events = new Set(failed.flatMap((u) => u.events));
    const outside = [...from].filter((id) => {
      const s = byId.get(id)!;
      return clockOfStatement(s) !== failed[0]!.clock && Object.values(s.relation).some((v) => typeof v === 'string' && events.has(v));
    });
    const times = outside.filter((id) => ['at', 'within'].includes(byId.get(id)!.relation.kind));
    const fitsWithout = (ids: readonly string[]) =>
      possible(
        [...from, ...failed.flatMap((u) => u.displays)].filter((id) => !ids.includes(id)),
        failed.flatMap((u) => u.ties.map((t) => t.limit)),
      );
    const parts = new Set(failed.map((u) => u.epoch));
    const errors = [...from].filter((id) => {
      const s = byId.get(id)!;
      return (s.relation.kind === 'offset' || s.relation.kind === 'calibration') && parts.has(epochOfStatement(s));
    });
    const also = errors.length > 0 && fitsWithout(errors) ? errors : [];
    if (times.length > 0 && fitsWithout(times)) return { times: [...times, ...also], sides: [] as Unit[] };
    const sides = outside.length > 0 && fitsWithout(outside) ? units.filter((u) => u.kind !== 'order' && events.has(u.events[0]!)) : [];
    return { times: also, sides };
  };

  /** Every statement without which these ties would fit, wherever in the case it is. */
  const causes = (from: ReadonlySet<string>, failed: readonly Unit[]) => {
    const shown = [...from, ...failed.flatMap((u) => u.displays)];
    const ties = failed.flatMap((u) => u.ties.map((t) => t.limit));
    return [...from].filter((id) => possible(shown.filter((x) => x !== id), ties));
  };

  /** The causes, or if no one statement is enough, all that is said in the parts beside the reset. */
  const distrust = (from: ReadonlySet<string>, failed: readonly Unit[]) => {
    const alone = causes(from, failed);
    if (alone.length > 0) {
      mark(alone, 'alone');
      return alone;
    }
    const beside = (epoch: Epoch, unit: Unit) =>
      unit.kind === 'order'
        ? epoch.clock === unit.clock && [epoch.begin, epoch.end].some((r) => r && unit.events.includes(r.event))
        : epoch.key === unit.epoch;
    const all = epochs
      .filter((epoch) => failed.some((unit) => beside(epoch, unit)))
      .flatMap((epoch) => own(epoch.key).filter((s) => !isDisplay(s) && from.has(s.id)).map((s) => s.id));
    mark(all, 'beside');
    return all;
  };

  const everything = units.flatMap((u) => u.ties.map((t) => t.limit));
  if (!possible([...base, ...units.flatMap((u) => u.displays)], everything)) {
    // a: each side of a reset, and the order of two resets, alone.
    const first = units.filter((u) => !possible([...base, ...u.displays], u.ties.map((t) => t.limit)));
    const found: string[] = [];
    const doubted: Unit[] = [];
    for (const unit of first) {
      const misfiled = suspects(base, [unit]);
      found.push(...misfiled);
      mark(misfiled, 'filed');
      const part = unit.epoch ? quarantine(new Set([...base].filter((id) => !misfiled.has(id))), [unit], [unit.epoch]) : [];
      found.push(...part);
      mark(part, 'part');
      const { times, sides } = doubt(base, [unit]);
      kind(times);
      found.push(...times, ...distrust(base, [unit]));
      doubted.push(...sides);
    }
    [...first, ...doubted].forEach(aside);
    for (const id of found) withheld.add(id);

    // b: each reset whose two sides do not fit together.
    const after = kept();
    const second: Unit[][] = [];
    const more: string[] = [];
    const also: Unit[] = [];
    for (const reset of new Set(units.map((u) => u.reset))) {
      const sides = units.filter((u) => u.reset === reset && u.kind !== 'order' && !setAside.has(u.key));
      if (sides.length < 2) continue;
      const live = sides.map((u) => ({ ...u, ties: u.ties.filter((t) => !withheld.has(t.id!)), displays: u.displays.filter((id) => !withheld.has(id)) }));
      if (possible([...after, ...live.flatMap((u) => u.displays)], live.flatMap((u) => u.ties.map((t) => t.limit)))) continue;
      second.push(live);
      const misfiled = suspects(after, live);
      more.push(...misfiled);
      mark(misfiled, 'filed');
      const part = quarantine(new Set([...after].filter((id) => !misfiled.has(id))), live, live.map((u) => u.epoch!));
      more.push(...part);
      mark(part, 'part');
      const { times, sides: others } = doubt(after, live);
      kind(times);
      more.push(...times, ...distrust(after, live));
      also.push(...others);
    }
    [...second.flat(), ...also].forEach(aside);
    for (const id of more) withheld.add(id);

    // c: every tie in any linked group that still does not fit.
    const live = units
      .filter((u) => !setAside.has(u.key))
      .map((u) => ({ ...u, ties: u.ties.filter((t) => t.id === null || !withheld.has(t.id)), displays: u.displays.filter((id) => !withheld.has(id)) }));
    const ids = new Set([...kept(), ...live.flatMap((u) => u.displays)]);
    const limits = [...build(ids, ids), ...live.flatMap((u) => u.ties.map((t) => t.limit))];
    const groups = grouped(ids, limits);
    const rootOf = (l: Limit) => groups.find(l.from === ORIGIN ? l.to : l.from);
    const broken = new Set<string>();
    for (const root of new Set(limits.map(rootOf))) if (!fits(limits.filter((l) => rootOf(l) === root))) broken.add(root);
    if (broken.size > 0) {
      const parts = new Set<string>();
      const inside = live.filter(
        (unit) => unit.ties.some((t) => broken.has(rootOf(t.limit))) || unit.displays.some((id) => broken.has(groups.find(nodeOf(byId.get(id)!)))),
      );
      const events = new Set(inside.flatMap((u) => u.events));
      const times = [...ids].filter((id) => {
        const r = byId.get(id)!.relation;
        return (r.kind === 'at' || r.kind === 'within') && events.has(r.event);
      });
      const rest = new Set([...ids].filter((id) => !times.includes(id)));
      // Found before anything is taken away here, or everything would seem a cause.
      const blamed = causes(kept(), live);
      if (times.length > 0 && possible(rest, live.flatMap((u) => u.ties.map((t) => t.limit)))) {
        for (const id of times) withheld.add(id);
        mark(times, 'time');
      }
      for (const id of blamed) withheld.add(id);
      mark(blamed, 'alone');
      for (const unit of inside) {
        aside(unit);
        if (unit.epoch) parts.add(unit.epoch);
      }
      for (const key of parts) {
        for (const s of own(key)) {
          if (isDisplay(s)) continue;
          withheld.add(s.id);
          mark([s.id], 'beside');
        }
      }
    }
  }

  const live = units.filter((u) => !setAside.has(u.key));
  const used = new Set([...kept(), ...live.flatMap((u) => u.displays).filter((id) => !withheld.has(id))]);
  const limits = [
    ...build(used, used),
    ...live.flatMap((u) => u.ties.filter((t) => t.id === null || !withheld.has(t.id)).map((t) => t.limit)),
  ];
  const clockNodes = epochs.map((e) => clockNode(e.key));
  const nodes = [...new Set([...nodesIn(limits), ...c.events, ...clockNodes])];
  const matrix = close(nodes, limits);
  if (!matrix) throw new Error(`What is left still does not fit\n${JSON.stringify(c)}`);

  const linked = grouped(used, limits);
  const anchored = new Set(limits.filter((l) => (l.from === ORIGIN) !== (l.to === ORIGIN)).map((l) => linked.find(l.from === ORIGIN ? l.to : l.from)));
  const most = (a: string, b: string) => matrix.get(a)!.get(b)!;
  const finite = (n: number) => (Math.abs(n) === Infinity ? null : n + 0);
  const bounds = (a: string, b: string) => ({ min: finite(0 - most(b, a)), max: finite(most(a, b)) });
  const none = { min: null, max: null };
  const absolute = (node: string): Window =>
    !sound(node)
      ? { status: 'conflicted', ...none }
      : !anchored.has(linked.find(node))
        ? { status: 'unanchored', ...none }
        : { status: 'absolute', ...bounds(ORIGIN, node) };

  const gaps: Answer['gaps'] = {};
  for (const a of c.events) {
    for (const b of c.events) {
      if (a === b) continue;
      gaps[`${a}>${b}`] =
        !sound(a) || !sound(b)
          ? { status: 'conflicted', ...none }
          : linked.find(a) !== linked.find(b) && !(anchored.has(linked.find(a)) && anchored.has(linked.find(b)))
            ? { status: 'independent', ...none }
            : { status: 'related', ...bounds(a, b) };
    }
  }
  const answer: Answer = {
    windows: Object.fromEntries(c.events.map((id) => [id, absolute(id)])),
    gaps,
    corrections: Object.fromEntries(epochs.filter((e) => !e.rate).map((e) => [e.key, absolute(clockNode(e.key))])),
    clashing: clashing.sort(),
    withheld: [...withheld].sort(),
    setAside: [...setAside].sort(),
    conflicted: c.events.filter((id) => !sound(id)),
    unassigned: unplaced,
  };
  const resets = c.clocks.flatMap((clock) => c.resets?.[clock] ?? []);
  return {
    answer,
    most,
    nodes,
    left: {
      statements: new Set(enabled.filter((s) => !used.has(s.id)).map((s) => s.id)),
      ties: setAside,
      resets: new Set(resets.filter((r) => !sound(r.event)).map((r) => r.id)),
    },
    doubts,
  };
}
