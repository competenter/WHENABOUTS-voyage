// Seeded random cases, so that every run can be repeated.
import { clockNode, ORIGIN, type Case, type Rate, type Relation, type Statement } from './meaning';

export function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const int = (a: number, b: number) => a + Math.floor(next() * (b - a + 1));
  const pick = <T>(items: readonly T[]) => items[int(0, items.length - 1)]!;
  return { next, int, pick };
}

export type Random = ReturnType<typeof random>;

export interface Generated {
  case: Case;
  /** A statement to add afterwards. */
  extra: Statement;
  /** Times that most statements were drawn from, if any. */
  truth: ((node: string) => number) | null;
  /** How far ahead each clock really was, for as long as nothing untrue is said. */
  error?: ((clock: string, time: number) => number) | null;
}

const KINDS = ['before', 'after', 'exactly', 'between', 'difference', 'difference', 'at'] as const;

/** The application accepts nothing larger than this. */
const fits = (r: Relation) => Object.values(r).every((v) => typeof v !== 'number' || Math.abs(v) <= 1e9);

export function clocklessCase({ next, int, pick }: Random): Generated {
  const size = int(2, 9);
  const range = pick([2, 6, 60, 3000, 1e9]);
  const events = Array.from({ length: size }, (_, i) => `e${i + 1}`);
  const times = next() < 0.6 ? events.map(() => int(-range, range)) : null;

  const relation = (): Relation => {
    for (;;) {
      const i = int(0, size - 1);
      const j = int(0, size - 1);
      if (i === j) continue;
      const a = events[i]!;
      const b = events[j]!;
      const gap = times ? times[j]! - times[i]! : int(-range, range);
      const kind = pick(KINDS);
      const below = int(0, Math.min(range, 200));
      const above = int(0, Math.min(range, 200));
      if (kind === 'before') {
        if (times && gap < 1) continue;
        return { kind, first: a, second: b };
      }
      if (kind === 'after') {
        if (times && gap > -1) continue;
        return { kind, subject: a, reference: b };
      }
      if (kind === 'exactly') {
        if (gap < 0) continue;
        return { kind, reference: a, target: b, minutes: gap };
      }
      if (kind === 'between') {
        if (gap < 0) continue;
        return { kind, reference: a, target: b, min: Math.max(gap - below, 0), max: gap + above };
      }
      if (kind === 'at') {
        if (next() < 0.5) continue;
        return { kind, event: a, time: times ? times[i]! : gap };
      }
      const open = next();
      return { kind: 'difference', reference: a, target: b, min: open < 0.3 ? null : gap - below, max: open > 0.7 ? null : gap + above };
    }
  };

  const accepted = (): Relation => {
    let r = relation();
    while (!fits(r)) r = relation();
    return r;
  };
  const statements = Array.from({ length: int(0, size * 2) }, (_, i): Statement => ({ id: `s${i + 1}`, relation: accepted(), enabled: next() < 0.85 }));
  return {
    case: { events, statements },
    extra: { id: 'sx', relation: accepted(), enabled: true },
    truth: times && ((node) => (node === ORIGIN ? 0 : times[events.indexOf(node)]!)),
  };
}

/**
 * Events, clocks and a hidden true history. Most statements agree with it; the
 * rest are wrong, so that clocks and groups can contradict themselves.
 */
export function clockCase(rng: Random): Generated {
  const { next, int, pick } = rng;
  const size = int(1, 7);
  const range = pick([3, 12, 90, 3000]);
  const spread = pick([2, 15, 200]);
  const events = Array.from({ length: size }, (_, i) => `e${i + 1}`);
  const clocks = Array.from({ length: int(1, 4) }, (_, i) => `k${i + 1}`);
  const times = events.map(() => int(-range, range));
  const errors = clocks.map(() => int(-spread, spread));
  const wrong = pick([0, 0.08, 0.25]);
  const slip = () => (next() < wrong ? int(1, 2 * spread + 2) * pick([-1, 1]) : 0);
  const room = () => int(0, Math.min(spread, 20));

  const relation = (): Relation => {
    const clock = int(0, clocks.length - 1);
    const id = clocks[clock]!;
    const roll = next();
    const i = int(0, size - 1);
    const early = pick([0, 0, 0, 2]);
    const late = pick([0, 1, 1, 3]);
    if (roll < 0.45) {
      const display = times[i]! + errors[clock]! + slip();
      return { kind: 'reading', event: events[i]!, clock: id, shown: display + int(-late, early), early, late };
    }
    if (roll < 0.65) {
      const centre = errors[clock]! + slip();
      const open = next();
      return { kind: 'offset', clock: id, min: open < 0.2 ? null : centre - room(), max: open > 0.8 ? null : centre + room() };
    }
    if (roll < 0.75) {
      const moment = int(-range, range);
      const display = moment + errors[clock]! + slip();
      return { kind: 'calibration', clock: id, shown: display + int(-late, early), early, late, min: moment - room(), max: moment + room() };
    }
    const j = int(0, size - 1);
    const gap = times[j]! - times[i]! + slip();
    if (i === j || roll > 0.92) return { kind: 'at', event: events[i]!, time: times[i]! + slip() };
    return { kind: 'difference', reference: events[i]!, target: events[j]!, min: next() < 0.3 ? null : gap - room(), max: gap + room() };
  };

  const statements = Array.from({ length: int(0, size * 2 + clocks.length * 2) }, (_, i): Statement => ({ id: `s${i + 1}`, relation: relation(), enabled: next() < 0.9 }));
  return {
    case: { events, clocks, statements },
    extra: { id: 'sx', relation: relation(), enabled: true },
    truth: (node) => {
      if (node === ORIGIN) return 0;
      const k = clocks.findIndex((c) => clockNode(c) === node);
      return k >= 0 ? -errors[k]! : times[events.indexOf(node)]!;
    },
  };
}

const RATES: Rate[] = [
  { seconds: 30, per: 'day' },
  { seconds: 60, per: 'week' },
  { seconds: 150, per: 'day' },
  { seconds: 20, per: 'hour' },
  { seconds: 150, per: 'hour' },
  { seconds: 1200, per: 'hour' },
  { seconds: 1800, per: 'hour' },
];
const HOURS = { hour: 1, day: 24, week: 168 };

/**
 * As clockCase, but the true times fall between minutes and most clocks wander,
 * each within its own rate. `truth` is null once anything untrue has been said.
 */
export function driftCase({ next, int, pick }: Random): Generated {
  const size = int(1, 7);
  const range = pick([12, 90, 3000, 20_000]);
  const spread = pick([2, 15]);
  const events = Array.from({ length: size }, (_, i) => `e${i + 1}`);
  const clocks = Array.from({ length: int(1, 4) }, (_, i) => `k${i + 1}`);
  const moment = () => int(-range * 60, range * 60) / 60;
  const times = events.map(moment);
  const rates: Record<string, Rate> = {};
  // Errors at evenly spaced knots, joined by straight lines no steeper than the rate.
  const KNOTS = 8;
  const width = (2 * range) / KNOTS;
  const paths = clocks.map((id) => {
    const slopes: number[] = [];
    if (next() < 0.8) {
      rates[id] = pick(RATES);
      const steepest = rates[id].seconds / (HOURS[rates[id].per] * 3600);
      const steady = next() < 0.4 ? pick([-1, 1]) : null;
      for (let i = 0; i < KNOTS; i++) slopes.push(steepest * (steady ?? next() * 2 - 1));
    }
    const knots = [int(-spread * 60, spread * 60) / 60];
    for (let i = 0; i < KNOTS; i++) knots.push(knots[i]! + (slopes[i] ?? 0) * width);
    return knots;
  });
  const errorAt = (clock: number, t: number) => {
    const at = Math.min(KNOTS - 1, Math.max(0, Math.floor((t + range) / width)));
    const [a, b] = [paths[clock]![at]!, paths[clock]![at + 1]!];
    return a + ((t + range - at * width) / width) * (b - a);
  };

  const wrong = pick([0, 0, 0.08, 0.25]);
  let untrue = false;
  const slip = () => {
    if (next() >= wrong) return 0;
    untrue = true;
    return int(1, 2 * spread + 2) * pick([-1, 1]);
  };
  const room = () => int(0, spread);

  const relation = (): Relation => {
    const clock = int(0, clocks.length - 1);
    const id = clocks[clock]!;
    const roll = next();
    const i = int(0, size - 1);
    const early = pick([0, 0, 0, 2]);
    const late = pick([1, 1, 1, 3]);
    const seen = (t: number) => Math.floor(t + errorAt(clock, t)) + slip() + int(1 - late, early);
    if (roll < 0.5) return { kind: 'reading', event: events[i]!, clock: id, shown: seen(times[i]!), early, late };
    if (roll < 0.58) {
      const off = slip();
      const open = next();
      const min = Math.floor(Math.min(...paths[clock]!)) - room() + off;
      const max = Math.ceil(Math.max(...paths[clock]!)) + room() + off;
      return { kind: 'offset', clock: id, min: open < 0.2 ? null : min, max: open > 0.8 ? null : max };
    }
    if (roll < 0.68) {
      const at = int(-range, range);
      const off = slip();
      const open = next();
      const min = Math.floor(errorAt(clock, at)) - room() + off;
      const max = Math.ceil(errorAt(clock, at)) + room() + off;
      return { kind: 'offset', clock: id, min: open < 0.2 ? null : min, max: open > 0.8 ? null : max, at };
    }
    if (roll < 0.8) {
      const t = moment();
      return { kind: 'calibration', clock: id, shown: seen(t), early, late, min: Math.floor(t) - room(), max: Math.ceil(t) + room() };
    }
    const j = int(0, size - 1);
    const gap = times[j]! - times[i]! + slip();
    if (i === j || roll > 0.94) {
      // A known time has to be a whole minute, so one is only said when that is true.
      const time = Math.round(times[i]!);
      if (time !== times[i]) untrue = true;
      return { kind: 'at', event: events[i]!, time };
    }
    return {
      kind: 'difference',
      reference: events[i]!,
      target: events[j]!,
      min: next() < 0.3 ? null : Math.floor(gap) - room(),
      max: Math.ceil(gap) + room(),
    };
  };

  const statements = Array.from({ length: int(0, size * 2 + clocks.length * 2) }, (_, i): Statement => ({ id: `s${i + 1}`, relation: relation(), enabled: next() < 0.9 }));
  const honest = !untrue;
  return {
    case: { events, clocks, rates, statements },
    extra: { id: 'sx', relation: relation(), enabled: true },
    truth: honest ? (node) => (node === ORIGIN ? 0 : (times[events.indexOf(node)] ?? NaN)) : null,
    // Level before the first knot and after the last.
    error: honest ? (clock, time) => errorAt(clocks.indexOf(clock), Math.min(range, Math.max(-range, time))) : null,
  };
}

/** Small enough to try every history: up to three events and one or two drifting clocks. */
export function tinyDriftCase({ next, int, pick }: Random): Case {
  const events = Array.from({ length: pick([1, 2, 2, 2, 3]) }, (_, i) => `e${i + 1}`);
  const clocks = Array.from({ length: pick([1, 1, 1, 2]) }, (_, i) => `k${i + 1}`);
  // Half a minute a minute, so that thirds of a minute hold every limit exactly.
  const rates = Object.fromEntries(clocks.map((id) => [id, { seconds: 1800, per: 'hour' } as Rate]));
  const statements = Array.from({ length: int(1, 5) }, (_, i): Statement => {
    const clock = pick(clocks);
    const [min, max] = [int(-1, 1), int(-1, 1)].sort((x, y) => x - y) as [number, number];
    const roll = next();
    const relation: Relation =
      roll < 0.6
        ? { kind: 'reading', event: pick(events), clock, shown: int(-1, 1), early: 0, late: int(0, 1) }
        : roll < 0.7
          ? { kind: 'offset', clock, min: next() < 0.2 ? null : min, max }
          : roll < 0.8
            ? { kind: 'offset', clock, min: next() < 0.2 ? null : min, max, at: int(-1, 1) }
            : roll < 0.9
              ? { kind: 'calibration', clock, shown: int(-1, 1), early: 0, late: int(0, 1), min: int(-1, 0), max: int(0, 1) }
              : events.length < 2 || roll > 0.95
                ? { kind: 'at', event: pick(events), time: int(-1, 1) }
                : { kind: 'difference', reference: events[0]!, target: events[1]!, min, max };
    return { id: `s${i + 1}`, relation, enabled: true };
  });
  return { events, clocks, rates, statements };
}

/** Small enough to enumerate: one or two events and clocks, all values within ±2. */
export function tinyClockCase({ next, int, pick }: Random): Case {
  const events = Array.from({ length: int(1, 2) }, (_, i) => `e${i + 1}`);
  const clocks = Array.from({ length: pick([1, 1, 1, 2]) }, (_, i) => `k${i + 1}`);
  const small = () => int(-2, 2);
  const range = (): [number, number] => [small(), small()].sort((x, y) => x - y) as [number, number];
  const statements = Array.from({ length: int(0, 6) }, (_, i): Statement => {
    const clock = pick(clocks);
    const [min, max] = range();
    const early = int(0, 1);
    const late = int(0, 1);
    const roll = next();
    const relation: Relation =
      roll < 0.45
        ? { kind: 'reading', event: pick(events), clock, shown: int(-1, 1), early, late }
        : roll < 0.65
          ? { kind: 'offset', clock, min: next() < 0.2 ? null : min, max }
          : roll < 0.8
            ? { kind: 'calibration', clock, shown: int(-1, 1), early, late, min: int(-1, 0), max: int(0, 1) }
            : events.length < 2 || roll > 0.9
              ? { kind: 'at', event: pick(events), time: small() }
              : { kind: 'difference', reference: events[0]!, target: events[1]!, min, max };
    return { id: `s${i + 1}`, relation, enabled: true };
  });
  return { events, clocks, statements };
}

/** Small enough to enumerate: a few events, offsets within ±3. */
export function tinyClocklessCase({ int, pick, next }: Random): Case {
  const events = Array.from({ length: int(2, 3) }, (_, i) => `e${i + 1}`);
  const statements = Array.from({ length: int(0, 5) }, (_, i): Statement => {
    const a = pick(events);
    const b = pick(events.filter((e) => e !== a));
    const [low, high] = [int(-3, 3), int(-3, 3)].sort((x, y) => x - y) as [number, number];
    const open = next();
    const relation: Relation =
      next() < 0.2
        ? { kind: 'at', event: a, time: low }
        : { kind: 'difference', reference: a, target: b, min: open < 0.25 ? null : low, max: open > 0.75 ? null : high };
    return { id: `s${i + 1}`, relation, enabled: true };
  });
  return { events, statements };
}
