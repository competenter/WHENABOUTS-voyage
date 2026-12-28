// A second solver to compare the application with. It shares no code with it and
// works differently: statements become limits by asking what they allow, every
// check on a clock keeps its own unknown moment, and paths are found by doubling.
import { clockNode, clockOf, greatest, last, nodesOf, ORIGIN, shownApart, type Case, type Rate, type Statement } from './meaning';

/** t[to] - t[from] <= most */
interface Limit {
  from: string;
  to: string;
  most: number;
}

/**
 * 'whole' keeps to whole minutes, rounded outwards, as the application does.
 * 'real' lets every time and display take any value.
 */
export type Precision = 'whole' | 'real';

/** A moment at which a drifting clock showed something from `low` to `high`. */
export interface Sighting {
  id: string;
  node: string;
  low: number;
  high: number;
  /** The true time of a moment that is not an event. */
  moment: [number, number] | null;
}

export interface Reference {
  usable: Statement[];
  /** Clocks that contradict themselves, with the statements that clash with another. */
  contested: Map<string, string[]>;
  sameGroup(a: string, b: string): boolean;
  anchored(node: string): boolean;
  sound(node: string): boolean;
  /** The largest t[to] - t[from]. NaN in a group with a contradiction. */
  greatest(from: string, to: string): number;
}

const EPSILON = 1e-6;
const furthestKnown = new Map<string, number>();

/** The longest true gap between two moments, if the clock moved on by at most `shown` between them. */
export function furthest(shown: number, rate: Rate, precision: Precision): number {
  if (shown === Infinity) return Infinity;
  const key = `${shown} ${rate.seconds} ${rate.per} ${precision}`;
  const known = furthestKnown.get(key);
  if (known !== undefined) return known;
  const could = (gap: number) => {
    const { least, scale } = shownApart(gap, rate);
    return least - shown * scale;
  };
  let result: number;
  if (precision === 'whole') {
    // Whole minutes T stand for any real gap strictly between T - 1 and T + 1.
    result = last((gap) => could(gap - 1) < 0, shown);
  } else {
    let low = shown - 1;
    while (could(low) > 0) low -= 2 * Math.abs(shown) + 1;
    let step = 1;
    while (could(low + step) <= 0) step *= 2;
    let high = low + step;
    for (let i = 0; i < 100; i++) {
      const middle = (low + high) / 2;
      if (could(middle) <= 0) low = middle;
      else high = middle;
    }
    result = high;
  }
  if (furthestKnown.size > 200_000) furthestKnown.clear();
  furthestKnown.set(key, result);
  return result;
}

/** What these statements say of one drifting clock: moments it was seen, and limits that always hold. */
export function sightings(statements: readonly Statement[], clock: string) {
  const seen: Sighting[] = [];
  const always: { id: string; min: number; max: number }[] = [];
  for (const { id, relation: r } of statements) {
    if (clockOf(r) !== clock) continue;
    if (r.kind === 'reading') seen.push({ id, node: r.event, low: r.shown - r.early, high: r.shown + r.late, moment: null });
    if (r.kind === 'calibration') {
      seen.push({ id, node: `@moment:${id}`, low: r.shown - r.early, high: r.shown + r.late, moment: [r.min, r.max] });
    }
    if (r.kind === 'offset') {
      const min = r.min ?? -Infinity;
      const max = r.max ?? Infinity;
      if (r.at === undefined) always.push({ id, min, max });
      else if (typeof r.at === 'number') seen.push({ id, node: `@moment:${id}`, low: r.at + min, high: r.at + max, moment: [r.at, r.at] });
    }
  }
  return { seen, always };
}

/** Everything one drifting clock's statements say about true times. */
function driftLimits(statements: readonly Statement[], clock: string, rate: Rate, precision: Precision): Limit[] {
  const { seen, always } = sightings(statements, clock);
  const limits: Limit[] = [];
  for (const a of seen) {
    if (a.moment) {
      limits.push({ from: ORIGIN, to: a.node, most: a.moment[1] }, { from: a.node, to: ORIGIN, most: 0 - a.moment[0] });
    }
    for (const { min, max } of always) {
      limits.push({ from: ORIGIN, to: a.node, most: a.high - min }, { from: a.node, to: ORIGIN, most: max - a.low });
    }
    for (const b of seen) {
      if (a === b) continue;
      const shown = b.high - a.low;
      limits.push({ from: a.node, to: b.node, most: a.node === b.node ? shown : furthest(shown, rate, precision) });
    }
  }
  for (const a of always) for (const b of always) limits.push({ from: ORIGIN, to: ORIGIN, most: b.max - a.min });
  return limits.filter((l) => l.most < Infinity);
}

function limitsOf(c: Case, statements: readonly Statement[], precision: Precision): Limit[] {
  const plain = statements.flatMap(({ relation }) => {
    const clock = clockOf(relation);
    if (clock !== null && c.rates?.[clock]) return [];
    const [a, b] = nodesOf(relation);
    return [
      { from: a, to: b, most: greatest(relation, a, b) },
      { from: b, to: a, most: greatest(relation, b, a) },
    ].filter((l) => l.most < Infinity);
  });
  return [...plain, ...Object.entries(c.rates ?? {}).flatMap(([clock, rate]) => driftLimits(statements, clock, rate, precision))];
}

/** All shortest paths by repeated doubling, or null if some loop is negative. */
export function close(nodes: readonly string[], limits: readonly Limit[]): Map<string, Map<string, number>> | null {
  const position = new Map(nodes.map((node, i) => [node, i]));
  const n = nodes.length;
  let d = nodes.map((_, i) => nodes.map((_, j) => (i === j ? 0 : Infinity)));
  for (const { from, to, most } of limits) {
    const row = d[position.get(from)!]!;
    const j = position.get(to)!;
    row[j] = Math.min(row[j]!, most);
  }
  for (let length = 1; length < 2 * n; length *= 2) {
    const next = d.map((row) => row.slice());
    for (let i = 0; i < n; i++)
      for (let k = 0; k < n; k++) {
        const head = d[i]![k]!;
        if (head === Infinity) continue;
        const tail = d[k]!;
        const out = next[i]!;
        for (let j = 0; j < n; j++) if (head + tail[j]! < out[j]!) out[j] = head + tail[j]!;
      }
    d = next;
    if (d.some((row, i) => row[i]! < -EPSILON)) return null;
  }
  return new Map(nodes.map((node, i) => [node, new Map(nodes.map((other, j) => [other, d[i]![j]!]))]));
}

const nodesIn = (limits: readonly Limit[]) => [...new Set([ORIGIN, ...limits.flatMap((l) => [l.from, l.to])])];

const canHold = (c: Case, statements: readonly Statement[]) => {
  const limits = limitsOf(c, statements, 'whole');
  return close(nodesIn(limits), limits) !== null;
};

/**
 * The statements about one clock that cannot be true alongside another of its
 * statements, tried two at a time.
 */
export function contested(c: Case, clock: string): string[] {
  const own = c.statements.filter((s) => s.enabled && clockOf(s.relation) === clock);
  const bad = new Set<string>();
  own.forEach((a, i) => own.slice(i + 1).forEach((b) => {
    if (!canHold(c, [a, b])) [a.id, b.id].forEach((id) => bad.add(id));
  }));
  // Pairs are claimed to be enough, for a clock of either sort.
  if (canHold(c, own) !== (bad.size === 0)) throw new Error(`Pairs do not decide whether ${clock} is consistent\n${JSON.stringify(c)}`);
  return own.map((s) => s.id).filter((id) => bad.has(id));
}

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

export function solveReference(c: Case, precision: Precision = 'whole'): Reference {
  const clashing = new Map<string, string[]>();
  for (const clock of c.clocks ?? []) {
    const ids = contested(c, clock);
    if (ids.length > 0) clashing.set(clock, ids);
  }
  const usable = c.statements.filter((s) => s.enabled && !clashing.has(clockOf(s.relation) ?? ''));
  const limits = limitsOf(c, usable, precision);

  const { find, join } = unionFind();
  const touching = new Set<string>();
  const link = (a: string, b: string) => {
    if (a === ORIGIN) touching.add(b);
    else if (b === ORIGIN) touching.add(a);
    else join(a, b);
  };
  for (const { from, to } of limits) link(from, to);
  // A clock belongs with the events it read, whether or not it can drift.
  for (const { relation } of usable) link(...nodesOf(relation));
  for (const clock of Object.keys(c.rates ?? {})) for (const s of sightings(usable, clock).seen) join(clockNode(clock), s.node);
  const anchored = new Set([...touching].filter((x) => x !== ORIGIN).map(find));

  const solved = new Map<string, Map<string, Map<string, number>> | null>();
  const group = (node: string) => {
    const root = find(node);
    if (!solved.has(root)) {
      const own = limits.filter((l) => find(l.from === ORIGIN ? l.to : l.from) === root && l.to !== l.from);
      solved.set(root, close([...new Set([...nodesIn(own), node])], own));
    }
    return solved.get(root)!;
  };
  const within = (from: string, to: string) => {
    if (from === to) return 0;
    const matrix = group(from === ORIGIN ? to : from);
    return matrix ? (matrix.get(from)?.get(to) ?? Infinity) : NaN;
  };

  return {
    usable,
    contested: clashing,
    sameGroup: (a, b) => find(a) === find(b),
    anchored: (node) => node === ORIGIN || anchored.has(find(node)),
    sound: (node) => node === ORIGIN || group(node) !== null,
    greatest(from, to) {
      if (from === ORIGIN || to === ORIGIN || find(from) === find(to)) return within(from, to);
      return within(from, ORIGIN) + within(ORIGIN, to);
    },
  };
}

/** Could every drifting clock have shown what these statements say, with the events at these times? */
export function fits(c: Case, statements: readonly Statement[], time: (node: string) => number): boolean {
  return Object.entries(c.rates ?? {}).every(([clock, rate]) => {
    const limits = driftLimits(statements, clock, rate, 'whole');
    const pins = nodesIn(limits)
      .filter((node) => node !== ORIGIN && !node.startsWith('@moment:'))
      .flatMap((node) => [
        { from: ORIGIN, to: node, most: time(node) },
        { from: node, to: ORIGIN, most: 0 - time(node) },
      ]);
    const all = [...limits, ...pins];
    return close(nodesIn(all), all) !== null;
  });
}

/** The longest gap these statements allow between two nodes, on their own. */
export function allowedBy(c: Case, statements: readonly Statement[], from: string, to: string): number {
  const limits = limitsOf(c, statements, 'whole');
  const matrix = close([...new Set([...nodesIn(limits), from, to])], limits);
  return matrix ? matrix.get(from)!.get(to)! : -Infinity;
}

/**
 * Two checks of one drifting clock: the most it can have moved on from the first
 * to the second, how long that can have taken, and how long at least there was.
 */
export function betweenChecks(c: Case, clock: string, first: string, second: string) {
  const { seen } = sightings(c.statements, clock);
  const [a, b] = [first, second].map((id) => seen.find((s) => s.id === id));
  if (!a?.moment || !b?.moment) return null;
  const shown = b.high - a.low;
  return { shown, gap: furthest(shown, c.rates![clock]!, 'whole'), passed: b.moment[0] - a.moment[1] };
}

/** A drifting clock's error at one true time, by asking which displays could be added there. */
export function errorAt(c: Case, clock: string, time: number): { min: number; max: number } {
  const rate = c.rates![clock]!;
  const { usable } = solveReference(c);
  const limits = limitsOf(c, usable, 'real');
  const { seen, always } = sightings(usable, clock);
  const now = '@moment:now';
  const possible = (low: number, high: number) => {
    const extra: Limit[] = [
      { from: ORIGIN, to: now, most: time },
      { from: now, to: ORIGIN, most: 0 - time },
      ...always.flatMap(({ min, max }) => [
        { from: ORIGIN, to: now, most: high - min },
        { from: now, to: ORIGIN, most: max - low },
      ]),
      ...seen.flatMap((s) => [
        { from: s.node, to: now, most: furthest(high - s.low, rate, 'real') },
        { from: now, to: s.node, most: furthest(s.high - low, rate, 'real') },
      ]),
    ];
    const all = [...limits, ...extra].filter((l) => l.most < Infinity);
    return close(nodesIn(all), all) !== null;
  };
  /** The nearest display to `from`, going `way`, at which one side starts to be possible. */
  const edge = (test: (display: number) => boolean) => {
    let far = 1;
    while (far < 1e7 && !test(far)) far *= 2;
    if (far >= 1e7) return Infinity;
    let near = -far;
    while (near > -1e7 && test(near)) near *= 2;
    if (near <= -1e7) return -Infinity;
    for (let i = 0; i < 60; i++) {
      const middle = (near + far) / 2;
      if (test(middle)) far = middle;
      else near = middle;
    }
    return far;
  };
  return {
    min: edge((error) => possible(-Infinity, time + error)),
    max: 0 - edge((error) => possible(time - error, Infinity)),
  };
}

/** Any real history of true times and errors, for checking against the statements themselves. */
export interface History {
  time(node: string): number;
  /** Minutes ahead at each sighting of each drifting clock. */
  errors: Map<string, { sighting: Sighting; time: number; error: number }[]>;
}

/**
 * The history in which `to` comes as long after `from` as the real-valued limits
 * let it, with a display for every sighting. Null if either has no such limit.
 */
export function extremeHistory(c: Case, from: string, to: string): History | null {
  const { usable } = solveReference(c);
  const limits = limitsOf(c, usable, 'real');
  const nodes = [...new Set([...nodesIn(limits), from, to])];
  const matrix = close(nodes, limits);
  if (!matrix) return null;
  const row = matrix.get(from)!;
  if (row.get(to) === Infinity) return null;
  // The latest time for everything reachable, and somewhere far off that suits the rest.
  const FAR = 1e7;
  const at = new Map(nodes.map((node) => [node, Math.min(row.get(node)!, FAR + Math.min(...nodes.map((n) => matrix.get(n)!.get(node)!)))]));
  const zero = at.get(ORIGIN)!;
  const time = (node: string) => at.get(node)! - zero;

  const errors: History['errors'] = new Map();
  for (const [clock, rate] of Object.entries(c.rates ?? {})) {
    const { seen, always } = sightings(usable, clock);
    errors.set(
      clock,
      seen.map((sighting) => {
        const t = time(sighting.node);
        // The least error that every sighting allows here, or else the greatest.
        const apart = seen.map((other) => ({ ...other, ...shownApart(time(other.node) - t, rate) }));
        const least = Math.max(...always.map((a) => a.min), ...apart.map((o) => o.low - t - o.most / o.scale));
        const most = Math.min(...always.map((a) => a.max), ...apart.map((o) => o.high - t - o.least / o.scale));
        return { sighting, time: t, error: least > -Infinity ? least : most < Infinity ? most : 0 };
      }),
    );
  }
  return { time, errors };
}

/** What is wrong with a history, judged only by what each statement means. */
export function faultIn(c: Case, history: History, tolerance = 1e-4): string | null {
  const { usable } = solveReference(c);
  for (const { id, relation } of usable) {
    if (c.rates?.[clockOf(relation) ?? '']) continue;
    const [a, b] = nodesOf(relation);
    const gap = history.time(b) - history.time(a);
    if (gap > greatest(relation, a, b) + tolerance || 0 - gap > greatest(relation, b, a) + tolerance) return `${id} does not hold`;
  }
  for (const [clock, rate] of Object.entries(c.rates ?? {})) {
    const { always } = sightings(usable, clock);
    const seen = history.errors.get(clock)!;
    for (const a of seen) {
      const display = a.time + a.error;
      if (display < a.sighting.low - tolerance || display > a.sighting.high + tolerance) return `${a.sighting.id}: display out of range`;
      if (a.sighting.moment && (a.time < a.sighting.moment[0] - tolerance || a.time > a.sighting.moment[1] + tolerance)) {
        return `${a.sighting.id}: moment out of range`;
      }
      if (always.some(({ min, max }) => a.error < min - tolerance || a.error > max + tolerance)) return `${a.sighting.id}: error out of range`;
      for (const b of seen) {
        const { most, scale } = shownApart(Math.abs(b.time - a.time), rate);
        if (Math.abs(b.error - a.error) > most / scale - Math.abs(b.time - a.time) + tolerance) {
          return `${clock} drifted too far between ${a.sighting.id} and ${b.sighting.id}`;
        }
      }
    }
  }
  return null;
}
