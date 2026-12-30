import type { Clock, Network, Relation, Statement } from '../src/engine';

export interface Shape {
  events: number;
  statements: number;
  clocks: number;
  /** Resets on each clock. */
  resets: number;
  drift: boolean;
  /** Further checks made at times that are not known exactly. Each adds a node to the graph. */
  checks: number;
}

export const shape = (events: number, statements: number, clocks: number, resets: number, checks = 0): Omit<Shape, 'drift'> => ({
  events, statements, clocks, resets, checks,
});

/** The two cases at both limits: 100 resets and 100 checks of the clocks that were reset. */
export const AT_LIMITS = [shape(200, 2000, 5, 20, 45), shape(200, 2000, 1, 100, 49)];

/** A consistent case built around true times. Every other reset sets the clock right, to within a minute. */
export function generate({ events: n, statements: total, clocks: clockCount, resets, drift, checks }: Shape) {
  let seed = 1;
  const random = (k: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % k;
  };
  const times = Array.from({ length: n }, (_, i) => i * 30 + random(5));
  const events = times.map((_, i) => ({ id: `e${i}`, name: `e${i}` }));
  const rate = { seconds: 30, per: 'day' as const };
  const statements: Statement[] = [];
  const add = (relation: Relation) =>
    statements.push({ id: `s${statements.length + 1}`, description: '', enabled: true, origin: 'user', relation });
  add({ kind: 'at', event: 'e0', time: times[0]! });

  // Each clock's resets fall on events spread evenly along the chain.
  const plan = Array.from({ length: clockCount }, (_, c) => {
    const at = Array.from({ length: resets }, (_, r) => Math.min(n - 2, Math.floor(((r + 1) * n) / (resets + 1)) + c));
    const ahead = Array.from({ length: resets + 1 }, (_, i) => (i > 0 && i % 2 === 1 ? random(3) - 1 : random(21) - 10));
    const clock: Clock = {
      id: `c${c}`,
      name: `c${c}`,
      ...(drift && { drift: rate }),
      ...(resets > 0 && { resets: at.map((e, r) => ({ id: `r${c}_${r}`, event: `e${e}`, ...(drift && { drift: rate }) })) }),
    };
    /** Strictly inside part i, so no event is read at the moment of a reset. */
    const inside = (i: number) => {
      const from = i === 0 ? 0 : at[i - 1]! + 1;
      const to = i === resets ? n - 1 : at[i]! - 1;
      return from + random(Math.max(1, to - from + 1));
    };
    return { clock, at, ahead, inside };
  });

  for (let i = 1; i < n; i++) {
    const gap = times[i]! - times[i - 1]!;
    add({ kind: 'between', reference: `e${i - 1}`, target: `e${i}`, min: Math.max(0, gap - 10 - random(10)), max: gap + 10 + random(10) });
  }
  const read = (c: number, i: number, e: number) => {
    const { clock, ahead } = plan[c]!;
    add({
      kind: 'reading', clock: clock.id, event: `e${e}`, shown: times[e]! + ahead[i]!, early: 0, late: 1,
      ...(i > 0 && { epoch: clock.resets![i - 1]!.id }),
    });
  };
  plan.forEach(({ clock, at, ahead, inside }, c) => {
    for (let i = 0; i <= resets; i++) {
      const begin = i > 0 ? clock.resets![i - 1]! : null;
      const epoch = begin ? { epoch: begin.id } : {};
      if (i % 2 === 1) add({ kind: 'offset', clock: clock.id, min: ahead[i]! - 1, max: ahead[i]! + 1, at: 'start', ...epoch });
      else {
        const e = inside(i);
        add({
          kind: 'calibration', clock: clock.id, shown: times[e]! + ahead[i]!, early: 0, late: 1,
          min: times[e]! - 1, max: times[e]! + 1, ...epoch,
        });
      }
      if (begin) {
        const time = times[at[i - 1]!]!;
        add({ kind: 'within', event: begin.event, min: time - 15, max: time + 15 });
      }
      read(c, i, inside(i));
    }
  });
  for (let k = 0; k < checks; k++) {
    const { clock, ahead, inside } = plan[random(clockCount)]!;
    const i = random(resets + 1);
    const e = inside(i);
    add({
      kind: 'calibration', clock: clock.id, shown: times[e]! + ahead[i]!, early: 0, late: 1,
      min: times[e]! - 2, max: times[e]! + 2, ...(i > 0 && { epoch: clock.resets![i - 1]!.id }),
    });
  }
  while (statements.length < total) {
    if (random(5) < 2) {
      const c = random(clockCount);
      const i = random(resets + 1);
      read(c, i, plan[c]!.inside(i));
    } else {
      const a = random(n);
      const b = a + 1 + random(20);
      if (b < n) {
        const gap = times[b]! - times[a]!;
        add({ kind: 'between', reference: `e${a}`, target: `e${b}`, min: Math.max(0, gap - 20), max: gap + 20 });
      }
    }
  }
  const network: Network = { events, clocks: plan.map((p) => p.clock), statements };
  return { network, times, plan };
}
