// What each statement means, in the checker's own terms. Imports nothing.

export const ORIGIN = '@origin';

export type Relation =
  | { kind: 'before'; first: string; second: string }
  | { kind: 'after'; subject: string; reference: string }
  | { kind: 'exactly'; reference: string; target: string; minutes: number }
  | { kind: 'between'; reference: string; target: string; min: number; max: number }
  | { kind: 'difference'; reference: string; target: string; min: number | null; max: number | null }
  | { kind: 'at'; event: string; time: number }
  /** The event's true time is between these, either of which may be open. */
  | { kind: 'within'; event: string; min: number | null; max: number | null }
  /** The clock showed `shown`, give or take, when the event happened. */
  | { kind: 'reading'; event: string; clock: string; shown: number; early: number; late: number }
  /**
   * The clock is between min and max minutes ahead of the truth: always, or at the true time `at`.
   * 'start' and 'end' name a reset, and only the cases in resets/ have them.
   */
  | { kind: 'offset'; clock: string; min: number | null; max: number | null; at?: number | 'start' | 'end' }
  /** The clock showed `shown` at some true moment between min and max. */
  | { kind: 'calibration'; clock: string; shown: number; early: number; late: number; min: number; max: number };

export interface Statement {
  id: string;
  relation: Relation;
  enabled: boolean;
}

/** The error changes by at most `seconds` for each hour, day or week of true time, in proportion. */
export interface Rate {
  seconds: number;
  per: 'hour' | 'day' | 'week';
}

export interface Case {
  events: string[];
  clocks?: string[];
  /** Clocks that can drift. Any other clock is out by one constant amount. */
  rates?: Record<string, Rate>;
  statements: Statement[];
}

/** The application's name for the value it solves for each clock: what to add to a reading. */
export const clockNode = (id: string) => `@clock:${id}`;

export type Value = (node: string) => number;

/** What each statement means. For a clock, only if its error is constant. */
export function holds(r: Relation, t: Value): boolean {
  switch (r.kind) {
    case 'before':
      return t(r.first) + 1 <= t(r.second);
    case 'after':
      return t(r.reference) + 1 <= t(r.subject);
    case 'exactly':
      return t(r.target) === t(r.reference) + r.minutes;
    case 'between':
      return t(r.target) >= t(r.reference) + r.min && t(r.target) <= t(r.reference) + r.max;
    case 'difference': {
      const gap = t(r.target) - t(r.reference);
      return (r.min === null || gap >= r.min) && (r.max === null || gap <= r.max);
    }
    case 'at':
      return t(r.event) === r.time;
    case 'within':
      return (r.min === null || t(r.event) >= r.min) && (r.max === null || t(r.event) <= r.max);
    case 'reading': {
      const display = t(r.event) + ahead(t, r.clock);
      return display >= r.shown - r.early && display <= r.shown + r.late;
    }
    case 'offset': {
      const error = ahead(t, r.clock);
      return (r.min === null || error >= r.min) && (r.max === null || error <= r.max);
    }
    case 'calibration': {
      // Some true moment in the range at which the clock would have shown this.
      const error = ahead(t, r.clock);
      return Math.max(r.min, r.shown - r.early - error) <= Math.min(r.max, r.shown + r.late - error);
    }
  }
}

/** How far a clock is ahead: the opposite of the correction the application solves for. */
const ahead = (t: Value, clock: string) => 0 - t(clockNode(clock));

export function nodesOf(r: Relation): [string, string] {
  switch (r.kind) {
    case 'before':
      return [r.first, r.second];
    case 'after':
      return [r.reference, r.subject];
    case 'exactly':
    case 'between':
    case 'difference':
      return [r.reference, r.target];
    case 'at':
    case 'within':
      return [ORIGIN, r.event];
    case 'reading':
      return [clockNode(r.clock), r.event];
    case 'offset':
    case 'calibration':
      return [ORIGIN, clockNode(r.clock)];
  }
}

export const clockOf = (r: Relation) => ('clock' in r ? r.clock : null);

const numbers = (r: Relation) => Object.values(r).filter((v): v is number => typeof v === 'number');

const limits = new WeakMap<Relation, Map<string, number>>();

/**
 * The largest t[to] - t[from] the statement allows, found only by asking
 * whether it holds. The allowed differences form one interval.
 */
export function greatest(r: Relation, from: string, to: string): number {
  let cache = limits.get(r);
  if (!cache) limits.set(r, (cache = new Map()));
  const key = `${from} ${to}`;
  const known = cache.get(key);
  if (known !== undefined) return known;

  const allows = (d: number) => holds(r, (node) => (to === ORIGIN ? (node === from ? -d : 0) : node === to ? d : 0));
  const signed = [0, ...numbers(r).flatMap((n) => [n, -n])];
  let seed: number | undefined;
  search: for (const a of signed)
    for (const b of signed)
      for (const c of signed)
        for (const nudge of [0, 1, -1])
          if (allows(a + b + c + nudge)) {
            seed = a + b + c + nudge;
            break search;
          }
  if (seed === undefined) throw new Error(`No difference satisfies ${JSON.stringify(r)}`);

  const result = last(allows, seed);
  cache.set(key, result);
  return result;
}

/** The last whole number from `seed` up for which this is true, or Infinity. */
export function last(allows: (n: number) => boolean, seed: number): number {
  let step = 1;
  while (allows(seed + step) && step < 2 ** 40) step *= 2;
  if (step >= 2 ** 40) return Infinity;
  let low = seed + Math.floor(step / 2);
  if (!allows(low)) low = seed;
  let high = seed + step;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (allows(middle)) low = middle;
    else high = middle;
  }
  return low;
}

const PERIOD = { hour: 3600, day: 86_400, week: 604_800 };

/**
 * How far apart a drifting clock can put two moments that are truly `gap` apart,
 * least and most, multiplied by `scale` so that whole numbers stay exact.
 */
export function shownApart(gap: number, { seconds, per }: Rate): { least: number; most: number; scale: number } {
  const scale = PERIOD[per];
  const change = seconds * Math.abs(gap);
  return { least: gap * scale - change, most: gap * scale + change, scale };
}
