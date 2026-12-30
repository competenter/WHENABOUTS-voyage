import { describe, expect, it } from 'vitest';
import { clockNode as node, holds, ORIGIN, readingRange, type Case } from '../scripts/verification/checker';
import { clockCase, random } from '../scripts/verification/generate';
import { readingRanges, solve, type Network, type Relation } from '../src/engine';
import { boundsFor, disputes, timelineGroups } from '../src/interaction/timelineModel';
import { parseJson, serialise } from '../src/persistence/schema';
import { SCENARIOS } from '../src/samples/scenarios';
import { readingText } from '../src/ui/format';
import { at, between, difference, events, statement } from './helpers';

const time = (h: number, m: number, day = 1) => (day - 1) * 1440 + h * 60 + m;
const offset = (clock: string, min: number | null, max: number | null): Relation => ({ kind: 'offset', clock, min, max });
const reading = (clock: string, event: string, shown: number, early = 0, late = 1): Relation => ({ kind: 'reading', clock, event, shown, early, late });
const calibration = (clock: string, shown: number, truth: number): Relation => ({ kind: 'calibration', clock, shown, early: 0, late: 1, min: truth, max: truth });

function build(names: string[], clocks: string[], relations: Relation[]): Network {
  return { events: events(...names), clocks: clocks.map((id) => ({ id, name: id })), statements: relations.map((r, i) => statement(`s${i + 1}`, r)) };
}
const asCase = (n: Network): Case => ({ events: n.events.map((e) => e.id), clocks: n.clocks.map((c) => c.id), statements: n.statements });
const asNetwork = (c: Case): Network => ({
  events: events(...c.events),
  clocks: (c.clocks ?? []).map((id) => ({ id, name: id })),
  statements: c.statements.map((s) => statement(s.id, s.relation, s.enabled)),
});

const ranges = (n: Network, reference = ORIGIN) =>
  Object.fromEntries(readingRanges(n, solve(n), reference).map((r) => [r.statementId, r.setAside ? 'set aside' : r.bounds && [r.basis, r.bounds.min, r.bounds.max]]));

const railway = SCENARIOS.find((s) => s.id === 'railway')!.network;

describe('the range drawn for a reading', () => {
  it('corrects each reading by what is said of its own clock', () => {
    const n = build(['door', 'van'], ['cam', 'srv'], [
      offset('cam', 8, 12),
      reading('cam', 'door', time(21, 14)),
      reading('cam', 'van', time(21, 20)),
      offset('srv', -5, -2),
      reading('srv', 'door', time(21, 2)),
    ]);
    // The other clock narrows the window, not the bracket.
    expect(ranges(n)).toEqual({
      s2: ['own', time(21, 2), time(21, 7)],
      s3: ['own', time(21, 8), time(21, 13)],
      s5: ['own', time(21, 4), time(21, 8)],
    });
  });

  it('agrees with trying every minute and every error', () => {
    const relations = [offset('cam', 8, 12), calibration('cam', time(12, 10), time(12, 0)), reading('cam', 'door', time(21, 14))];
    const n = build(['door'], ['cam'], relations);
    const possible: number[] = [];
    for (let t = time(20, 30); t < time(22, 0); t++) {
      for (let ahead = -30; ahead <= 30; ahead++) {
        const value = (of: string) => (of === node('cam') ? -ahead : of === 'door' ? t : 0);
        if (relations.every((r) => holds(r, value))) possible.push(t);
      }
    }
    expect(ranges(n)).toEqual({ s3: ['own', Math.min(...possible), Math.max(...possible)] });
  });

  it('keeps a minute-only display a minute wide and an exact one a single moment', () => {
    const at2359 = (late: number) => build(['e'], ['k'], [offset('k', 0, 0), reading('k', 'e', time(23, 59), 0, late)]);
    expect(ranges(at2359(1))).toEqual({ s2: ['own', time(23, 59), time(0, 0, 2)] });
    expect(ranges(at2359(0))).toEqual({ s2: ['own', time(23, 59), time(23, 59)] });
    const text = readingText(readingRanges(at2359(1), solve(at2359(1)))[0]!, { kind: 'absolute' }, (id) => id.replace('@clock:', ''));
    expect(text).toBe('k showed Day 1 23:59. By that clock alone: Day 1 23:59 to Day 2 00:00.');
  });

  it('goes back over midnight when a fast clock is corrected', () => {
    const n = build(['e'], ['k'], [offset('k', 10, 10), reading('k', 'e', time(0, 5, 2))]);
    expect(ranges(n)).toEqual({ s2: ['own', time(23, 55), time(23, 56)] });
  });

  it('is open on the side where the clock’s error is', () => {
    const n = build(['e'], ['k'], [offset('k', 5, null), reading('k', 'e', 100)]);
    expect(ranges(n)).toEqual({ s2: ['own', null, 96] });
  });

  it('works out an unstated error from other statements, never from the reading itself', () => {
    const n = build(['door', 'van'], ['cam'], [at('door', time(21, 5)), reading('cam', 'door', time(21, 14)), reading('cam', 'van', time(21, 20))]);
    expect(ranges(n)).toEqual({ s2: null, s3: ['linked', time(21, 10), time(21, 12)] });
  });

  it('gives gaps, not times, when nothing is known of the true time', () => {
    const n = build(['a', 'b', 'c'], ['k'], [reading('k', 'a', time(9, 0)), reading('k', 'b', time(9, 10)), between('b', 'c', 1, 2)]);
    expect(ranges(n)).toEqual({ s1: null, s2: null });
    expect(ranges(n, 'a')).toEqual({ s1: null, s2: ['own', 9, 11] });
    // The clock did not see c, so its error from there comes through b.
    expect(ranges(n, 'c')).toEqual({ s1: ['linked', -13, -10], s2: null });
  });

  it('is left out for a statement that is switched off and for a clock that is set aside', () => {
    const n = build(['e'], ['k', 'm'], [offset('k', 1, 1), offset('k', 9, 9), reading('k', 'e', 50), offset('m', 0, 0), reading('m', 'e', 50)]);
    expect(ranges(n)).toEqual({ s3: 'set aside', s5: ['own', 50, 51] });
    n.statements[4]!.enabled = false;
    expect(ranges(n)).toEqual({ s3: 'set aside' });
  });

  it('matches the independent checker on random cases, whichever event is measured from', () => {
    const rng = random(77);
    let checked = 0;
    for (let i = 0; i < 2000; i++) {
      const { case: c } = clockCase(rng);
      const n = asNetwork(c);
      const solution = solve(n);
      const references = Object.fromEntries(timelineGroups(n, solution, {}).map((g) => [g.key, g.eventIds[i % g.eventIds.length]!]));
      for (const { mode, readings, eventIds, domain } of timelineGroups(n, solution, references)) {
        for (const r of readings) {
          const reference = mode.kind === 'absolute' ? ORIGIN : mode.referenceId;
          const source = c.statements.find((s) => s.id === r.statementId)!;
          expect({ setAside: r.setAside, basis: r.basis, min: r.bounds?.min ?? null, max: r.bounds?.max ?? null }).toEqual(
            readingRange(c, source, reference),
          );
          expect(eventIds).toContain(r.eventId);
          for (const end of [r.bounds?.min, r.bounds?.max]) {
            if (typeof end !== 'number') continue;
            expect(end).toBeGreaterThan(domain[0]);
            expect(end).toBeLessThan(domain[1]);
          }
          const window = boundsFor(solution, mode, r.eventId)!;
          expect(window.min ?? -Infinity).toBeGreaterThanOrEqual(r.bounds?.min ?? -Infinity);
          expect(window.max ?? Infinity).toBeLessThanOrEqual(r.bounds?.max ?? Infinity);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });
});

describe('clocks that disagree', () => {
  it('are drawn side by side with what each says', () => {
    const [dispute, ...others] = disputes(railway, solve(railway));
    expect(others).toEqual([]);
    expect(dispute).toMatchObject({ eventIds: ['e5'], clockIds: ['c3', 'c4'], apart: 'e5', mode: { kind: 'absolute' } });
    expect(dispute!.readings.map((r) => [r.statementId, r.bounds])).toEqual([
      ['s12', { min: time(15, 28), max: time(15, 31) }],
      ['s14', { min: time(15, 40), max: time(15, 43) }],
    ]);
  });

  it('are compared by their gaps when no true time is known', () => {
    const n = build(['a', 'b'], ['k', 'm'], [reading('k', 'a', 0), reading('k', 'b', 10), reading('m', 'a', 100), reading('m', 'b', 130)]);
    const [dispute] = disputes(n, solve(n));
    expect(dispute).toMatchObject({ mode: { kind: 'relative', referenceId: 'a' }, clockIds: ['k', 'm'], apart: 'b' });
    expect(dispute!.readings.filter((r) => r.bounds).map((r) => r.bounds)).toEqual([
      { min: 9, max: 11 },
      { min: 29, max: 31 },
    ]);
    // The event they are measured from is drawn too, so its place must be on the axis.
    expect(dispute!.domain[0]).toBeLessThanOrEqual(0);
    expect(dispute!.domain[1]).toBeGreaterThanOrEqual(31);
  });

  it('are not blamed alone when the clash runs through another statement', () => {
    const n = build(['a', 'b'], ['k', 'm'], [offset('k', 0, 0), reading('k', 'a', 10), offset('m', 0, 0), reading('m', 'b', 20), difference('a', 'b', 50, 60)]);
    expect(disputes(n, solve(n))[0]).toMatchObject({ eventIds: ['a', 'b'], apart: null });
  });

  it('are not reported for one clock, for clocks that agree, or for a clock set aside', () => {
    const none = (n: Network) => expect(disputes(n, solve(n))).toEqual([]);
    none(build(['a'], ['k'], [offset('k', 0, 0), reading('k', 'a', 10), at('a', 50)]));
    none(build(['a'], ['k', 'm'], [offset('k', 0, 0), reading('k', 'a', 10), offset('m', 0, 3), reading('m', 'a', 12)]));
    none(build(['a'], ['k', 'm'], [offset('k', 0, 0), offset('k', 9, 9), reading('k', 'a', 10), offset('m', 0, 3), reading('m', 'a', 80)]));
  });

  it('never appear on the axis of possible times', () => {
    const solution = solve(railway);
    const drawn = timelineGroups(railway, solution, {});
    expect(drawn.map((g) => g.eventIds)).toEqual([['e1', 'e2', 'e3'], ['e7', 'e8']]);
    const used = drawn.flatMap((g) => g.readings).filter((r) => !r.setAside);
    expect(used.map((r) => r.statementId)).toEqual(['s2', 's3', 's5']);
    expect(drawn.flatMap((g) => g.readings).find((r) => r.statementId === 's9')).toMatchObject({ setAside: true, bounds: null });
  });
});

describe('several unrelated groups', () => {
  it('leaves one group’s brackets and axis alone when another breaks', () => {
    const relations = [offset('k', 2, 4), reading('k', 'a', 100), between('b', 'c', 1, 2), offset('m', 0, 0), reading('m', 'd', 500)];
    const n = build(['a', 'b', 'c', 'd'], ['k', 'm'], relations);
    const broken = build(['a', 'b', 'c', 'd'], ['k', 'm'], [...relations, at('d', 900)]);
    const shape = (net: Network) =>
      timelineGroups(net, solve(net), {}).map((g) => [g.eventIds, g.readings.filter((r) => r.eventId === 'a').map((r) => r.bounds)]);
    expect(shape(n)).toEqual([[['a', 'd'], [{ min: 96, max: 99 }]], [['b', 'c'], []]]);
    expect(shape(broken)).toEqual([[['a'], [{ min: 96, max: 99 }]], [['b', 'c'], []]]);
  });
});

describe('cases and files', () => {
  it('draw the same after being saved and opened again', () => {
    const back = parseJson(serialise(railway));
    if (!back.ok) throw new Error(back.error);
    expect(timelineGroups(back.network, solve(back.network), {})).toEqual(timelineGroups(railway, solve(railway), {}));
    expect(disputes(back.network, solve(back.network))).toEqual(disputes(railway, solve(railway)));
  });

  it('without clocks have no brackets and the same axes as before', () => {
    for (const { network } of SCENARIOS.filter((s) => s.network.clocks.length === 0)) {
      const solution = solve(network);
      expect(disputes(network, solution)).toEqual([]);
      for (const group of timelineGroups(network, solution, {})) expect(group.readings).toEqual([]);
    }
    const axes = SCENARIOS.map((s) => timelineGroups(s.network, solve(s.network), {}).map((g) => g.domain));
    expect(axes.slice(0, 3)).toEqual(AXES_BEFORE);
  });
});

describe('a reading of the moment of a reset', () => {
  const drift = { seconds: 30, per: 'day' as const };
  const reset = { ...build(['put right', 'door'], [], []), clocks: [{ id: 'cam', name: 'cam', drift, resets: [{ id: 'r1', event: 'put right', drift }] }] };
  const n: Network = {
    ...reset,
    statements: [
      calibration('cam', 101, 100),
      reading('cam', 'door', 150),
      reading('cam', 'put right', 200),
      { kind: 'at' as const, event: 'door', time: 150 },
      { kind: 'at' as const, event: 'door', time: 900 },
    ].map((relation, i) => statement(`s${i + 1}`, relation)),
  };

  it('is still given its range when a contradiction elsewhere draws the reset in', () => {
    expect(solve(n).consistent).toBe(false);
    // What the clock's own check makes of them, as it was before anything contradicted.
    expect(ranges(n)).toEqual(ranges({ ...n, statements: n.statements.slice(0, 3) }));
    expect(ranges(n)).toEqual({ s2: ['own', 147, 151], s3: ['own', 197, 201] });
    expect(() => disputes(n, solve(n))).not.toThrow();
  });
});

/** Read from commit 9866251, before readings were drawn. */
const AXES_BEFORE = [[[1057, 1193]], [[-15, 30], [-15, 20]], []];
