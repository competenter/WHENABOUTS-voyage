import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  boundChain,
  boundsWithout,
  clockHistory,
  driftAllowed,
  errorBetween,
  explainConflict,
  formatSeconds,
  longestGap,
  ORIGIN,
  rateError,
  readingRanges,
  relativeWindow,
  solve,
  tighten,
  toMinutes,
  type DriftRate,
  type Network,
  type Relation,
} from '../src/engine';

const time = (day: number, clock: string) => toMinutes(day, clock)!;
const HALF_MINUTE: DriftRate = { seconds: 30, per: 'day' };

const build = (events: string[], clocks: Record<string, DriftRate | null>, relations: Relation[]): Network => ({
  events: events.map((id) => ({ id, name: id })),
  clocks: Object.entries(clocks).map(([id, drift]) => ({ id, name: id, ...(drift && { drift }) })),
  statements: relations.map((relation, i) => ({ id: `s${i + 1}`, relation, description: '', origin: 'user', enabled: true })),
});
const read = (event: string, shown: number, late = 1, clock = 'cam'): Relation => ({ kind: 'reading', event, clock, shown, early: 0, late });
const was = (min: number | null, max: number | null, at?: number, clock = 'cam'): Relation => ({ kind: 'offset', clock, min, max, ...(at !== undefined && { at }) });
const known = (event: string, at: number): Relation => ({ kind: 'at', event, time: at });
const window = (n: Network, event: string) => {
  const w = absoluteWindow(solve(n), event);
  return w.status === 'absolute' ? [w.bounds.min, w.bounds.max] : w.status;
};
const gap = (n: Network, a: string, b: string) => {
  const w = relativeWindow(solve(n), a, b);
  return w.status === 'related' ? [w.bounds.min, w.bounds.max] : w.status;
};

const oneCheck = (rate: DriftRate | null = HALF_MINUTE) =>
  build(['door', 'van'], { cam: rate }, [was(4, 5, time(1, '09:00')), read('door', time(1, '21:14')), read('van', time(8, '21:14'))]);

describe('the longest true time a display can cover', () => {
  it('is longer than shown, by the rate over true time', () => {
    // Losing half a minute a minute, 2 shown minutes can take 4, not 3.
    expect(longestGap(2, { seconds: 1800, per: 'hour' })).toBe(4);
    expect(longestGap(731, HALF_MINUTE)).toBe(732);
    expect(longestGap(-729, HALF_MINUTE)).toBe(-728);
    expect(longestGap(0, HALF_MINUTE)).toBe(0);
  });

  it('matches exact arithmetic at any size', async () => {
    const period = { hour: 3600n, day: 86_400n, week: 604_800n };
    await fc.assert(
      fc.property(fc.integer({ min: -2_000_000_000, max: 2_000_000_000 }), fc.integer({ min: 1, max: 3599 }), fc.constantFrom('hour', 'day', 'week'), (shown, seconds, per) => {
        const bottom = period[per] + (shown < 0 ? 1n : -1n) * BigInt(seconds);
        const found = BigInt(longestGap(shown, { seconds, per }));
        const top = BigInt(shown) * period[per];
        expect(found * bottom >= top && (found - 1n) * bottom < top).toBe(true);
      }),
      { numRuns: 3000 },
    );
  });

  it('allows drift in proportion to the time that passes', () => {
    expect(driftAllowed(1440, HALF_MINUTE)).toBe(30);
    expect(driftAllowed(720, HALF_MINUTE)).toBe(15);
    expect(driftAllowed(10_080, HALF_MINUTE)).toBe(210);
    expect(driftAllowed(-1440, { seconds: 7, per: 'week' })).toBe(1);
    expect([30, 210, 3600, 3661, 0, -75].map(formatSeconds)).toEqual(['30 sec', '3 min 30 sec', '1 h', '1 h 1 min 1 sec', '0 sec', '−1 min 15 sec']);
  });

  it('refuses rates that are not drift', () => {
    expect(rateError(HALF_MINUTE)).toBeNull();
    expect(rateError({ seconds: 3600, per: 'day' })).toBeNull();
    for (const seconds of [0, -30, 1.5, NaN, 3601]) expect(rateError({ seconds, per: 'day' }), `${seconds}`).toBeTruthy();
    expect(rateError({ seconds: 151, per: 'hour' })).toMatch(/hour a day/);
    expect(rateError({ seconds: 1, per: 'month' as 'day' })).toBeTruthy();
    expect(rateError({ seconds: 1, per: 'toString' as 'day' })).toBeTruthy();
  });
});

describe('one drifting clock', () => {
  it('gives wider windows the longer it is since a check', () => {
    expect(window(oneCheck(), 'door')).toEqual([time(1, '21:08'), time(1, '21:12')]);
    expect(window(oneCheck(), 'van')).toEqual([time(8, '21:05'), time(8, '21:15')]);
    expect(gap(oneCheck(), 'door', 'van')).toEqual([10_075, 10_085]);
  });

  it('is exactly a fixed clock without a rate', () => {
    expect(window(oneCheck(null), 'door')).toEqual([time(1, '21:09'), time(1, '21:11')]);
    expect(window(oneCheck(null), 'van')).toEqual([time(8, '21:09'), time(8, '21:11')]);
    expect(gap(oneCheck(null), 'door', 'van')).toEqual([10_079, 10_081]);
  });

  it('is narrowed by a later check, only where that helps', () => {
    const n = oneCheck();
    n.statements.push(...build([], {}, [was(7, 8, time(9, '09:00'))]).statements.map((s) => ({ ...s, id: 's4' })));
    expect(window(n, 'door')).toEqual([time(1, '21:08'), time(1, '21:12')]);
    expect(window(n, 'van')).toEqual([time(8, '21:05'), time(8, '21:09')]);
  });

  it('gives a gap and no times without a check', () => {
    const n = oneCheck();
    n.statements[0]!.enabled = false;
    expect(window(n, 'door')).toBe('unanchored');
    expect(gap(n, 'door', 'van')).toEqual([10_075, 10_085]);
  });

  it('is calibrated by an event whose time is known', () => {
    const n = build(['door', 'van'], { cam: HALF_MINUTE }, [known('door', time(1, '21:09')), read('door', time(1, '21:14')), read('van', time(2, '21:14'))]);
    // From 1,439 to 1,441 minutes shown is from 1,438.5 to 1,441.5 true minutes after 21:09.
    expect(window(n, 'van')).toEqual([time(2, '21:07'), time(2, '21:11')]);
  });

  it('says so of an error stated without a time: that it never left the range', () => {
    const n = build(['door'], { cam: HALF_MINUTE }, [was(4, 5), read('door', time(90, '21:14'))]);
    expect(window(n, 'door')).toEqual([time(90, '21:09'), time(90, '21:11')]);
  });

  it('works for clocks behind the truth, over midnight and before Day 1', () => {
    const slow = build(['a'], { cam: HALF_MINUTE }, [was(-5, -4, time(1, '12:00')), read('a', time(1, '23:58'))]);
    expect(window(slow, 'a')).toEqual([time(2, '00:01'), time(2, '00:05')]);
    const before = build(['a'], { cam: HALF_MINUTE }, [was(0, 0, 0), read('a', time(-1, '00:00'))]);
    // 2,880 shown minutes can take 2,881.0003, so the start falls in the minute before that.
    expect(window(before, 'a')).toEqual([time(-1, '00:00') - 2, time(-1, '00:00') + 2]);
  });

  it('needs no rounding for two readings of one event', () => {
    const n = build(['a'], { cam: HALF_MINUTE }, [read('a', 100), read('a', 101), read('a', 103)]);
    expect(solve(n).clashes).toMatchObject([{ clockId: 'cam', contested: ['s1', 's2', 's3'], unused: ['s1', 's2', 's3'] }]);
    n.statements[2]!.enabled = false;
    expect(solve(n).consistent).toBe(true);
  });
});

describe('several readings', () => {
  const MIN = time(3, '10:00');

  it('close together keep a close gap, however long since the last check', () => {
    const n = build(['a', 'b'], { cam: HALF_MINUTE }, [was(0, 0, 0), read('a', time(60, '10:00')), read('b', time(60, '10:10'))]);
    // 9 to 11 minutes shown is 8.997 to 11.004 true ones, rounded outwards.
    expect(gap(n, 'a', 'b')).toEqual([8, 12]);
    const [from, to] = window(n, 'a') as [number, number];
    expect(to - from).toBeGreaterThan(55);
  });

  it('narrow one another without touching events the clock did not see', () => {
    const base = [was(0, 1, 0), read('a', MIN), known('other', 500), { kind: 'between', reference: 'other', target: 'free', min: 5, max: 9 } as Relation];
    const events = ['a', 'b', 'other', 'free'];
    const before = build(events, { cam: { seconds: 60, per: 'hour' } }, base);
    const after = build(events, { cam: { seconds: 60, per: 'hour' } }, [...base, read('b', MIN + 30), known('b', MIN + 40)]);
    const [low, high] = window(before, 'a') as [number, number];
    const [first, last] = window(after, 'a') as [number, number];
    expect(first).toBeGreaterThanOrEqual(low);
    expect(last).toBeLessThanOrEqual(high);
    expect(last - first).toBeLessThan(high - low);
    for (const id of ['other', 'free']) expect(window(after, id)).toEqual(window(before, id));
  });

  it('do not add a minute of rounding for each one passed', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `e${i}`);
    const n = build(ids, { cam: { seconds: 1, per: 'day' } }, ids.map((id, i) => read(id, i * 60, 0)));
    expect(gap(n, 'e0', 'e39')).toEqual([39 * 60 - 1, 39 * 60 + 1]);
  });

  it('do not depend on the order they are entered in', () => {
    const n = oneCheck();
    const turned = { ...n, statements: [...n.statements].reverse() };
    for (const id of ['door', 'van']) expect(window(turned, id)).toEqual(window(n, id));
  });

  it('are refused by nothing but their own contradictions when switched off and on', () => {
    const n = oneCheck();
    const whole = solve(n);
    n.statements[2]!.enabled = false;
    expect(window(n, 'van')).toBe('unanchored');
    n.statements[2]!.enabled = true;
    expect(solve(n)).toEqual(whole);
  });
});

describe('contradictions about a drifting clock', () => {
  const tooFar = build(['door', 'gate'], { cam: HALF_MINUTE }, [
    was(4, 5, time(1, '09:00')),
    was(12, 13, time(8, '09:00')),
    read('door', time(3, '09:00')),
    known('gate', 50),
  ]);

  it('are found between two checks, and only that clock is left out', () => {
    const solution = solve(tooFar);
    expect(solution.clashes).toMatchObject([{ clockId: 'cam', contested: ['s1', 's2'], unused: ['s1', 's2', 's3'] }]);
    expect(window(tooFar, 'gate')).toEqual([50, 50]);
    const { steps, summary } = explainConflict(solution.clashes[0]!.conflicts[0]!, solution.graph.nodes, tooFar);
    expect(steps.map((s) => s.bound)).toEqual([
      'cam moved on by at least 168 h 7 min between the two, which takes at least 168 h 3 min, but no more than 168 h passed',
    ]);
    expect(summary).toBe('These 2 statements cannot both be true if cam gains or loses up to 30 sec a day; removing either one makes this set consistent.');
  });

  it('go away when the rate allows for them', () => {
    const quick = { ...tooFar, clocks: [{ id: 'cam', name: 'cam', drift: { seconds: 60, per: 'day' } as const }] };
    expect(solve(quick).consistent).toBe(true);
  });

  it('are reported once, for the pair that misses by most', () => {
    const n = build(['a'], { cam: HALF_MINUTE }, [was(0, 0, 0), was(20, 20, 1440), was(90, 90, 2880), read('a', 100)]);
    const [clash] = solve(n).clashes;
    expect(clash!.contested).toEqual(['s1', 's2', 's3']);
    expect(clash!.conflicts.map((c) => c.statementIds)).toEqual([['s3', 's1']]);
  });

  it('name both statements of a pair when a known time disagrees', () => {
    const n = build(['door', 'van'], { cam: HALF_MINUTE }, [known('door', 600), read('door', 600), read('van', 2040), known('van', 2100)]);
    const solution = solve(n);
    expect(solution.clashes).toEqual([]);
    const { conflict } = solution.components[0]!;
    expect([...conflict!.statementIds].sort()).toEqual(['s1', 's2', 's3', 's4']);
    expect(conflict!.clockIds).toEqual(['cam']);
    expect(explainConflict(conflict!, solution.graph.nodes, n).summary).toMatch(/These 4 statements cannot all be true/);
  });
});

describe('two clocks', () => {
  const shared = (rates: Record<string, DriftRate | null>) =>
    build(['door', 'van', 'lamp'], rates, [
      was(0, 1, time(1, '00:00')),
      read('door', time(5, '10:00')),
      read('van', time(5, '12:00')),
      was(-3, -2, time(5, '00:00'), 'till'),
      read('door', time(5, '09:56'), 1, 'till'),
      read('lamp', time(5, '15:00'), 1, 'till'),
    ]);

  it('drift separately, each at its own rate', () => {
    const n = shared({ cam: { seconds: 60, per: 'day' }, till: { seconds: 10, per: 'day' } });
    // The till was checked that day, so it narrows what the camera alone allows.
    expect(window(n, 'door')).toEqual([time(5, '09:57'), time(5, '10:01')]);
    const alone = { ...n, statements: n.statements.slice(0, 3) };
    expect(window(alone, 'door')).toEqual([time(5, '09:54'), time(5, '10:06')]);
  });

  it('can be one that drifts and one that does not', () => {
    const n = shared({ cam: { seconds: 60, per: 'day' }, till: null });
    expect(solve(n).consistent).toBe(true);
    expect(window(n, 'door')).toEqual([time(5, '09:58'), time(5, '10:00')]);
  });

  it('do not spoil each other when one contradicts itself', () => {
    const n = shared({ cam: HALF_MINUTE, till: HALF_MINUTE });
    const spoilt = { ...n, statements: [...n.statements, { ...n.statements[3]!, id: 's9', relation: was(40, 41, time(5, '01:00'), 'till') }] };
    expect(solve(spoilt).clashes.map((c) => c.clockId)).toEqual(['till']);
    const alone = { ...n, statements: n.statements.slice(0, 3) };
    for (const id of ['door', 'van']) expect(window(spoilt, id)).toEqual(window(alone, id));
    expect(window(spoilt, 'lamp')).toBe('unanchored');
  });
});

describe('explanations with drift', () => {
  it('rest each step on both statements, with what the clock showed between them', () => {
    const n = oneCheck();
    const latest = boundChain(solve(n), ORIGIN, 'door', 'latest')!;
    expect(latest.value).toBe(time(1, '21:12'));
    expect(latest.steps).toMatchObject([{ statementId: 's1', drift: { clockId: 'cam', withId: 's2', shown: 731, gap: 732 } }]);
    const earliest = boundChain(solve(n), ORIGIN, 'door', 'earliest')!;
    expect(earliest.steps).toMatchObject([{ statementId: 's2', drift: { withId: 's1', shown: -729, gap: -728 } }]);
  });

  it('say what is left without either of the two', () => {
    const n = oneCheck();
    expect(boundsWithout(n, ORIGIN, 'door', 's1')).toEqual({ status: 'disconnected' });
    expect(boundsWithout(n, ORIGIN, 'door', 's2')).toEqual({ status: 'disconnected' });
    expect(boundsWithout(n, ORIGIN, 'door', 's3')).toEqual({ status: 'bounded', bounds: { min: time(1, '21:08'), max: time(1, '21:12') } });
  });

  it('give each reading a range from checks, or else from the other readings', () => {
    const n = oneCheck();
    expect(readingRanges(n, solve(n)).map((r) => [r.basis, r.bounds])).toEqual([
      ['own', { min: time(1, '21:08'), max: time(1, '21:12') }],
      ['own', { min: time(8, '21:05'), max: time(8, '21:15') }],
    ]);
    const linked = build(['door', 'van'], { cam: HALF_MINUTE }, [known('door', time(1, '21:09')), read('door', time(1, '21:14')), read('van', time(2, '21:14'))]);
    expect(readingRanges(linked, solve(linked)).map((r) => [r.basis, r.bounds])).toEqual([
      [null, null],
      ['linked', { min: time(2, '21:07'), max: time(2, '21:11') }],
    ]);
  });

  it('leave statements about a drifting clock to a full solve', () => {
    const n = oneCheck();
    const solution = solve(n);
    expect(tighten(solution, { ...n.statements[0]!, id: 'x', relation: read('van', time(8, '21:15')) })).toBeNull();
    expect(tighten(solution, { ...n.statements[0]!, id: 'x', relation: known('door', time(1, '21:10')) })).not.toBeNull();
  });
});

describe('the history of a clock', () => {
  it('is narrow at a check and opens at the drift rate', () => {
    const n = oneCheck();
    const history = clockHistory(n, solve(n), 'cam')!;
    const at = (day: number, clock: string) => errorBetween(history, time(day, clock));
    expect(at(1, '09:00')).toEqual({ min: 4, max: 5 });
    expect(at(2, '09:00')).toEqual({ min: 3.5, max: 5.5 });
    expect(at(0, '09:00')).toEqual({ min: 3.5, max: 5.5 });
    expect(at(5, '09:00')).toEqual({ min: 2, max: 7 });
  });

  it('meets in the middle between two checks', () => {
    const n = build([], { cam: HALF_MINUTE }, [was(4, 5, time(1, '09:00')), was(7, 8, time(9, '09:00'))]);
    const history = clockHistory(n, solve(n), 'cam')!;
    expect(errorBetween(history, time(5, '09:00'))).toEqual({ min: 5, max: 7 });
    expect(history.least).toEqual([[540, 4], [540 + 1440 * 1, 3.5], [540 + 1440 * 8, 7]]);
    expect(history.steps).toMatchObject([{ from: 's1', to: 's2', drift: 240, passed: { min: 11_520, max: 11_520 } }]);
  });

  it('lists what was shown apart from what it may mean', () => {
    const n = oneCheck();
    const { moments, steps } = clockHistory(n, solve(n), 'cam')!;
    expect(moments.map((m) => [m.statementId, m.eventId, m.shown.min, m.time.min])).toEqual([
      ['s1', null, time(1, '09:04'), time(1, '09:00')],
      ['s2', 'door', time(1, '21:14'), time(1, '21:08')],
      ['s3', 'van', time(8, '21:14'), time(8, '21:05')],
    ]);
    expect(steps.map((s) => s.drift)).toEqual([16, 211]);
  });

  it('is level for a clock that does not drift, and missing for one set aside', () => {
    const fixed = oneCheck(null);
    const history = clockHistory(fixed, solve(fixed), 'cam')!;
    for (const day of [1, 30]) expect(errorBetween(history, time(day, '00:00'))).toEqual({ min: 4, max: 5 });
    expect(history.steps.map((s) => s.drift)).toEqual([0, 0]);
    const n = build(['a'], { cam: HALF_MINUTE }, [was(0, 0, 0), was(9, 9, 1), read('a', 5)]);
    expect(clockHistory(n, solve(n), 'cam')).toBeNull();
  });

  it('has steps but no errors when no true time is known', () => {
    const n = oneCheck();
    n.statements[0]!.enabled = false;
    const history = clockHistory(n, solve(n), 'cam')!;
    expect(errorBetween(history, 0)).toEqual({ min: null, max: null });
    expect(history.steps).toMatchObject([{ from: 's2', to: 's3', passed: { min: 10_075, max: 10_085 } }]);
  });
});
