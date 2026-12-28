// Seeded cases with resets: tiny ones that can be searched completely, and
// larger ones built from a history that really happened, with or without a mistake.
import type { Rate } from '../meaning';
import { random, type Random } from '../generate';
import type { Reset, ResetCase, ResetRelation, ResetStatement } from './model';

export { random };

/** Half a minute a minute, so that halves of a minute hold every limit. */
const FAST: Rate = { seconds: 1800, per: 'hour' };

export function tinyResetCase({ next, int, pick }: Random, drift = false): ResetCase {
  const events = ['e1', 'e2', 'e3'].slice(0, pick([2, 3, 3]));
  const resets: Reset[] = [{ id: 'r1', event: events.at(-1)!, ...(drift && next() < 0.7 && { rate: FAST }) }];
  if (next() < 0.2 && events.length === 3) resets.push({ id: 'r2', event: events[1]!, ...(drift && next() < 0.5 && { rate: FAST }) });
  const clocks = next() < 0.25 ? ['k1', 'k2'] : ['k1'];
  const rates: Record<string, Rate> = drift && next() < 0.7 ? { k1: FAST } : {};
  const epoch = () => (next() < 0.06 ? null : pick([undefined, ...resets.map((r) => r.id)]));
  const small = () => int(-2, 2);
  const range = (): [number, number] => [small(), small()].sort((a, b) => a - b) as [number, number];

  const statements = Array.from({ length: int(1, 6) }, (_, i): ResetStatement => {
    const clock = pick(clocks);
    const part = clock === 'k1' ? epoch() : undefined;
    const tag = part === undefined ? {} : { epoch: part };
    const [min, max] = range();
    const early = int(0, 1);
    const late = int(0, 1);
    const roll = next();
    const relation = ((): ResetRelation => {
      if (roll < 0.42) return { kind: 'reading', event: pick(events), clock, shown: int(-2, 2), early, late, ...tag };
      if (roll < 0.52) return { kind: 'offset', clock, min: next() < 0.2 ? null : min, max, ...tag };
      if (roll < 0.57) return { kind: 'offset', clock, min, max, at: int(-2, 2), ...tag };
      if (roll < 0.66) {
        // An error at the start or end of a part that has one.
        const starts = part && clock === 'k1';
        const ends = clock === 'k1' && part !== null && part !== resets.at(-1)!.id;
        if (starts && (next() < 0.7 || !ends)) return { kind: 'offset', clock, min, max, at: 'start', ...tag };
        if (ends) return { kind: 'offset', clock, min, max, at: 'end', ...tag };
        return { kind: 'offset', clock, min, max, ...tag };
      }
      if (roll < 0.74) return { kind: 'calibration', clock, shown: int(-2, 2), early, late, min: Math.min(min, max), max, ...tag };
      if (roll < 0.82) return { kind: 'at', event: pick(events), time: small() };
      if (roll < 0.9) return { kind: 'within', event: pick([resets[0]!.event, resets[0]!.event, ...events]), min, max };
      const [a, b] = next() < 0.5 ? [events[0]!, events[1]!] : [events[1]!, events[0]!];
      return { kind: 'difference', reference: a, target: b, min, max };
    })();
    return { id: `s${i + 1}`, relation, enabled: next() < 0.95 };
  });
  return { events, clocks, resets: { k1: resets }, ...(Object.keys(rates).length > 0 && { rates }), statements };
}

export const MISTAKES = ['none', 'wrong check', 'misdated reset', 'wrong side', 'wrong second clock', 'wrong event time'] as const;
export type Mistake = (typeof MISTAKES)[number];

export interface History {
  case: ResetCase;
  /** When each event really happened. */
  truth: Record<string, number>;
  /** The mistake put in, if one could be. */
  mistake: Mistake;
  /** The statement that carries the mistake. */
  mistaken?: string;
}

const DAY = 1440;

/**
 * A camera reset several times, a second clock that saw some of the same things,
 * and events spread over some days. Everything said is true except the one mistake.
 * With `pair`, the second clock was reset once too.
 */
export function historyCase({ next, int, pick }: Random, mistake: Mistake = 'none', drift = false, pair = false): History {
  const size = int(6, 12);
  const events = Array.from({ length: size }, (_, i) => `e${i + 1}`);
  const count = int(1, 3);
  const truth: Record<string, number> = Object.fromEntries(events.map((id) => [id, int(0, 6 * DAY)]));
  const moments = Array.from({ length: count }, () => int(DAY, 5 * DAY)).sort((a, b) => a - b);
  const resets: Reset[] = moments.map((_, i) => ({ id: `r${i + 1}`, event: `reset${i + 1}`, ...(drift && { rate: { seconds: 30, per: 'day' } }) }));
  resets.forEach((r, i) => (truth[r.event] = moments[i]!));
  const rates: Record<string, Rate> = drift ? { camera: { seconds: 30, per: 'day' } } : {};
  const partAt = (t: number) => moments.filter((m) => m <= t).length;
  // Each part has its own error, and drifts from it in one direction at up to the rate.
  const base = Array.from({ length: count + 1 }, () => int(-30, 30));
  const slope = Array.from({ length: count + 1 }, () => (drift ? ((next() * 2 - 1) * 30) / 86_400 : 0));
  const error = (part: number, t: number) => base[part]! + slope[part]! * (t - (moments[part - 1] ?? 0));
  const other = int(-10, 10);

  const statements: ResetStatement[] = [];
  // A count, so that taking a statement out never leads to an id being used twice.
  let ids = 0;
  const add = (relation: ResetRelation) => statements.push({ id: `s${++ids}`, relation, enabled: true });
  const epoch = (part: number) => (part === 0 ? {} : { epoch: `r${part}` });
  const shown = (part: number, t: number) => Math.floor(t + error(part, t));

  for (const id of events) {
    const t = truth[id]!;
    if (next() < 0.75) add({ kind: 'reading', event: id, clock: 'camera', shown: shown(partAt(t), t), early: 0, late: 1, ...epoch(partAt(t)) });
    if (next() < 0.3) add({ kind: 'reading', event: id, clock: 'server', shown: Math.floor(t + other), early: 0, late: 1 });
  }
  add({ kind: 'offset', clock: 'server', min: other - int(0, 2), max: other + int(0, 2) });
  for (let part = 0; part <= count; part++) {
    if (next() < 0.6) {
      const t = int(moments[part - 1] ?? 0, moments[part] ?? 6 * DAY);
      add({ kind: 'calibration', clock: 'camera', shown: shown(part, t), early: 0, late: 1, min: t, max: t, ...epoch(part) });
    }
  }
  resets.forEach((r, i) => {
    const t = moments[i]!;
    const stated = next();
    if (stated < 0.3) add({ kind: 'at', event: r.event, time: t });
    else if (stated < 0.6) add({ kind: 'within', event: r.event, min: t - int(0, 300), max: t + int(0, 300) });
    if (next() < 0.3) add({ kind: 'reading', event: r.event, clock: 'camera', shown: shown(i, t), early: 0, late: 1, ...epoch(i) });
    if (next() < 0.3) add({ kind: 'reading', event: r.event, clock: 'camera', shown: shown(i + 1, t), early: 0, late: 1, ...epoch(i + 1) });
  });

  const resetEvents = new Set(resets.map((r) => r.event));
  const secondResets: Reset[] = [];
  if (pair) {
    // At the camera's first reset or some other moment. Its later readings and
    // errors move with its new error.
    const shared = next() < 0.5;
    const event = shared ? resets[0]!.event : 'restart';
    const time = shared ? truth[event]! : int(DAY, 5 * DAY);
    const jump = int(-30, 30);
    for (const s of statements) {
      const r = s.relation;
      if (r.kind === 'reading' && r.clock === 'server' && truth[r.event]! >= time) s.relation = { ...r, shown: r.shown + jump, epoch: 'q1' };
    }
    const first = statements.find((s) => s.relation.kind === 'offset' && s.relation.clock === 'server')!.relation;
    if (first.kind === 'offset' && next() < 0.6) {
      const at = next() < 0.4 ? { at: 'start' as const } : {};
      add({ kind: 'offset', clock: 'server', min: first.min! + jump, max: first.max! + jump, epoch: 'q1', ...at });
    }
    if (!shared) {
      truth[event] = time;
      resetEvents.add(event);
      const stated = next();
      if (stated < 0.3) add({ kind: 'at', event, time });
      else if (stated < 0.6) add({ kind: 'within', event, min: time - int(0, 300), max: time + int(0, 300) });
    }
    secondResets.push({ id: 'q1', event });
  }
  let made: Mistake = 'none';
  let mistaken: string | undefined;
  if (mistake === 'wrong check') {
    const part = int(0, count);
    const t = int(moments[part - 1] ?? 0, moments[part] ?? 6 * DAY);
    const off = pick([-1, 1]) * int(20, 600);
    add({ kind: 'calibration', clock: 'camera', shown: shown(part, t) + off, early: 0, late: 1, min: t, max: t, ...epoch(part) });
    mistaken = `s${ids}`;
    made = mistake;
  } else if (mistake === 'misdated reset') {
    const i = int(0, count - 1);
    const event = resets[i]!.event;
    const off = pick([-1, 1]) * DAY;
    const at = statements.findIndex((s) => (s.relation.kind === 'at' || s.relation.kind === 'within') && s.relation.event === event);
    if (at >= 0) statements.splice(at, 1);
    add({ kind: 'at', event, time: moments[i]! + off });
    mistaken = `s${ids}`;
    made = mistake;
  } else if (mistake === 'wrong side') {
    const readings = statements.filter((s) => s.relation.kind === 'reading' && s.relation.clock === 'camera' && !resetEvents.has(s.relation.event));
    if (readings.length > 0) {
      const chosen = pick(readings);
      const relation = chosen.relation as Extract<ResetRelation, { kind: 'reading' }>;
      const now = relation.epoch ? Number(relation.epoch.slice(1)) : 0;
      const moved = now === 0 ? 1 : now === count ? count - 1 : now + pick([-1, 1]);
      const { epoch: _, ...rest } = relation;
      chosen.relation = { ...rest, ...epoch(moved) };
      mistaken = chosen.id;
      made = mistake;
    }
  } else if (mistake === 'wrong second clock') {
    const off = pick([-1, 1]) * int(20, 600);
    const chosen = pick(statements.filter((s) => (s.relation.kind === 'reading' || s.relation.kind === 'offset') && s.relation.clock === 'server'));
    const r = chosen.relation;
    if (r.kind === 'reading') chosen.relation = { ...r, shown: r.shown + off };
    if (r.kind === 'offset') chosen.relation = { ...r, min: r.min! + off, max: r.max! + off };
    mistaken = chosen.id;
    made = mistake;
  } else if (mistake === 'wrong event time') {
    const event = pick(events);
    add({ kind: 'at', event, time: truth[event]! + pick([-1, 1]) * int(20, 600) });
    mistaken = `s${ids}`;
    made = mistake;
  }
  return {
    case: {
      events: [...events, ...resetEvents],
      clocks: ['camera', 'server'],
      resets: { camera: resets, ...(pair && { server: secondResets }) },
      ...(drift && { rates }),
      statements,
    },
    truth,
    mistake: made,
    ...(mistaken && { mistaken }),
  };
}
