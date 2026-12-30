import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  boundChain,
  clockNode,
  describeRelation,
  explainConflict,
  flip,
  normalForm,
  relationClock,
  relationError,
  relativeWindow,
  solve,
  stepSentence,
  tighten,
  type Network,
  type Relation,
  type Solution,
} from '../src/engine';
import { correctionWindow, dependsOn, setAside, statedError } from '../src/interaction/clockView';
import { draftErrors, draftFrom, relationFrom } from '../src/interaction/statementDraft';
import { namesIn } from '../src/interaction/wording';
import { between, difference, events, statement } from './helpers';

const time = (h: number, m: number, day = 1) => (day - 1) * 1440 + h * 60 + m;

/** How a clock is out, the way people say it: positive is fast. */
const offset = (clock: string, min: number | null, max: number | null): Relation => ({ kind: 'offset', clock, min, max });
const reading = (clock: string, event: string, shown: number, early = 0, late = 1): Relation => ({
  kind: 'reading',
  clock,
  event,
  shown,
  early,
  late,
});
const exact = (clock: string, event: string, shown: number) => reading(clock, event, shown, 0, 0);
const calibration = (clock: string, shown: number, min: number, max = min, early = 0, late = 0): Relation => ({
  kind: 'calibration',
  clock,
  shown,
  early,
  late,
  min,
  max,
});
const at = (event: string, t: number): Relation => ({ kind: 'at', event, time: t });

function build(names: string[], clocks: string[], relations: Relation[]): Network {
  return {
    events: events(...names),
    clocks: clocks.map((id) => ({ id, name: id })),
    statements: relations.map((r, i) => statement(`s${i + 1}`, r)),
  };
}

const solved = (names: string[], clocks: string[], relations: Relation[]) => solve(build(names, clocks, relations));

function when(solution: Solution, node: string) {
  const window = absoluteWindow(solution, node);
  return window.status === 'absolute' ? [window.bounds.min, window.bounds.max] : window.status;
}

function gap(solution: Solution, from: string, to: string) {
  const window = relativeWindow(solution, from, to);
  return window.status === 'related' ? [window.bounds.min, window.bounds.max] : window.status;
}

/** Minutes to add to a clock's readings. */
const correction = (solution: Solution, clock: string) => when(solution, clockNode(clock));

describe('the sign of a correction', () => {
  it.each([
    ['fast by 8 to 12', 8, 12, [-12, -8], [1262, 1266]],
    ['slow by 2 to 5', -5, -2, [2, 5], [1276, 1279]],
    ['between 3 slow and 4 fast', -3, 4, [-4, 3], [1270, 1277]],
    ['exactly right', 0, 0, [0, 0], [1274, 1274]],
  ])('a clock %s', (_, min, max, expected, window) => {
    const solution = solved(['door'], ['cam'], [offset('cam', min, max), exact('cam', 'door', time(21, 14))]);
    expect(correction(solution, 'cam')).toEqual(expected);
    expect(when(solution, 'door')).toEqual(window);
  });

  it('keeps the direction of a limit given on one side only', () => {
    const fast = solved(['door'], ['cam'], [offset('cam', 8, null), exact('cam', 'door', 1000)]);
    expect(correction(fast, 'cam')).toEqual([null, -8]);
    expect(when(fast, 'door')).toEqual([null, 992]);
    const slow = solved(['door'], ['cam'], [offset('cam', null, -8), exact('cam', 'door', 1000)]);
    expect(correction(slow, 'cam')).toEqual([8, null]);
    expect(when(slow, 'door')).toEqual([1008, null]);
  });

  it('turns stated minutes ahead into bounds on the correction', () => {
    expect(normalForm(offset('cam', 8, 12))).toEqual({ reference: '@origin', target: clockNode('cam'), min: -12, max: -8 });
    expect(flip({ min: -12, max: -8 })).toEqual({ min: 8, max: 12 });
    expect(flip({ min: null, max: -8 })).toEqual({ min: 8, max: null });
  });
});

describe('a reading of hours and minutes', () => {
  it('covers one minute after the shown time, not one either side', () => {
    const solution = solved(['door'], ['cam'], [offset('cam', 0, 0), reading('cam', 'door', time(21, 14))]);
    expect(when(solution, 'door')).toEqual([time(21, 14), time(21, 15)]);
  });

  it.each([
    [0, 0, [1274, 1274]],
    [0, 1, [1274, 1275]],
    [2, 3, [1272, 1277]],
    [4, 0, [1270, 1274]],
  ])('allows %i under and %i over', (early, late, window) => {
    const solution = solved(['door'], ['cam'], [offset('cam', 0, 0), reading('cam', 'door', 1274, early, late)]);
    expect(when(solution, 'door')).toEqual(window);
  });
});

describe('calibration', () => {
  it('fixes the correction exactly from an exact check', () => {
    const solution = solved(['door'], ['cam'], [calibration('cam', time(12, 10), time(12, 0)), exact('cam', 'door', time(21, 14))]);
    expect(correction(solution, 'cam')).toEqual([-10, -10]);
    expect(when(solution, 'door')).toEqual([time(21, 4), time(21, 4)]);
  });

  it('gives a range from a range of true times and a display of minutes', () => {
    const solution = solved([], ['cam'], [calibration('cam', time(11, 57), time(12, 0), time(12, 2), 0, 1)]);
    expect(correction(solution, 'cam')).toEqual([2, 5]);
  });

  it('narrows a stated offset', () => {
    const before = [offset('server', -5, -2), exact('server', 'backup', time(10, 32))];
    expect(when(solved(['backup'], ['server'], before), 'backup')).toEqual([time(10, 34), time(10, 37)]);
    const after = solved(['backup'], ['server'], [...before, calibration('server', time(11, 57), time(12, 0), time(12, 2))]);
    expect(correction(after, 'server')).toEqual([3, 5]);
    expect(when(after, 'backup')).toEqual([time(10, 35), time(10, 37)]);
  });
});

describe('several events and several clocks', () => {
  const camera = [
    offset('cam', 8, 12),
    exact('cam', 'door', time(21, 14)),
    exact('cam', 'van', time(21, 20)),
    exact('cam', 'lights', time(21, 41)),
  ];
  const names = ['door', 'van', 'lights'];

  it('shares one unknown correction between a clock’s readings', () => {
    const solution = solved(names, ['cam'], camera);
    expect(when(solution, 'door')).toEqual([time(21, 2), time(21, 6)]);
    expect(when(solution, 'van')).toEqual([time(21, 8), time(21, 12)]);
    expect(when(solution, 'lights')).toEqual([time(21, 29), time(21, 33)]);
    expect(gap(solution, 'door', 'van')).toEqual([6, 6]);
    expect(gap(solution, 'door', 'lights')).toEqual([27, 27]);

    const known = solved(names, ['cam'], [...camera, at('door', time(21, 5))]);
    expect(correction(known, 'cam')).toEqual([-9, -9]);
    expect(when(known, 'van')).toEqual([time(21, 11), time(21, 11)]);
    expect(when(known, 'lights')).toEqual([time(21, 32), time(21, 32)]);
  });

  it('widens by the hidden seconds when readings show minutes only', () => {
    const minutes = camera.map((r) => (r.kind === 'reading' ? { ...r, late: 1 } : r));
    const solution = solved(names, ['cam'], minutes);
    expect(when(solution, 'door')).toEqual([time(21, 2), time(21, 7)]);
    expect(when(solution, 'van')).toEqual([time(21, 8), time(21, 13)]);
    expect(gap(solution, 'door', 'van')).toEqual([5, 7]);
  });

  it('lets two clocks on one event narrow each other and other events', () => {
    const relations = [
      offset('cam', 8, 12),
      exact('cam', 'door', time(21, 14)),
      exact('cam', 'lights', time(21, 41)),
      offset('server', -5, -2),
      exact('server', 'door', time(21, 2)),
    ];
    const solution = solved(['door', 'lights'], ['cam', 'server'], relations);
    expect(when(solution, 'door')).toEqual([time(21, 4), time(21, 6)]);
    expect(when(solution, 'lights')).toEqual([time(21, 31), time(21, 33)]);
    expect(correction(solution, 'cam')).toEqual([-10, -8]);
    expect(correction(solution, 'server')).toEqual([2, 4]);
  });

  it('treats two stated offsets that cannot both hold as an ordinary contradiction', () => {
    const solution = solved(
      ['door'],
      ['cam', 'server'],
      [offset('cam', 8, 12), exact('cam', 'door', time(21, 14)), offset('server', -5, -2), exact('server', 'door', time(21, 10))],
    );
    expect(solution.clashes).toEqual([]);
    expect(solution.consistent).toBe(false);
    expect(solution.components.flatMap((c) => c.conflict?.statementIds ?? []).sort()).toEqual(['s1', 's2', 's3', 's4']);
    expect(solution.components.flatMap((c) => c.conflict?.clockIds ?? []).sort()).toEqual(['cam', 'server']);
  });

  it('lets clocks of unknown error disagree', () => {
    const solution = solved(['door'], ['cam', 'server'], [exact('cam', 'door', time(21, 14)), exact('server', 'door', time(21, 10))]);
    expect(solution.consistent).toBe(true);
    expect(when(solution, 'door')).toBe('unanchored');
    expect(gap(solution, clockNode('cam'), clockNode('server'))).toEqual([4, 4]);
  });

  it('keeps unconnected clock groups apart', () => {
    const relations = [
      exact('cam', 'door', time(9, 0)),
      exact('cam', 'van', time(9, 10)),
      offset('server', -5, -2),
      exact('server', 'backup', time(10, 32)),
    ];
    const solution = solved(['door', 'van', 'backup'], ['cam', 'server'], relations);
    expect(when(solution, 'door')).toBe('unanchored');
    expect(gap(solution, 'door', 'van')).toEqual([10, 10]);
    expect(when(solution, 'backup')).toEqual([time(10, 34), time(10, 37)]);
    expect(gap(solution, 'door', 'backup')).toBe('independent');

    const broken = solved(['door', 'van', 'backup'], ['cam', 'server'], [...relations, at('backup', time(10, 50))]);
    expect(broken.consistent).toBe(false);
    expect(broken.clashes).toEqual([]);
    expect(when(broken, 'backup')).toBe('conflicted');
    expect(gap(broken, 'door', 'van')).toEqual([10, 10]);
  });
});

describe('a clock that contradicts itself', () => {
  const server = [offset('server', -5, -2), exact('server', 'van', time(21, 5)), exact('server', 'backup', time(22, 0))];
  const camera = [
    calibration('cam', time(12, 10), time(12, 0)),
    calibration('cam', time(18, 25), time(18, 0)),
    exact('cam', 'door', time(21, 14)),
    exact('cam', 'van', time(21, 20)),
  ];
  const names = ['door', 'van', 'backup'];
  const network = build(names, ['server', 'cam'], [...server, ...camera]);
  const solution = solve(network);

  it('is found, with the statements at fault', () => {
    expect(solution.consistent).toBe(false);
    expect(solution.clashes).toHaveLength(1);
    expect(solution.clashes[0]).toMatchObject({ clockId: 'cam', contested: ['s4', 's5'], unused: ['s4', 's5', 's6', 's7'] });
    expect(solution.clashes[0]!.conflicts.map((c) => [...c.statementIds].sort())).toEqual([['s4', 's5']]);
    expect(solution.components.every((c) => c.consistent)).toBe(true);
  });

  it('is left out whole, and nothing else is lost', () => {
    expect(when(solution, 'van')).toEqual([time(21, 7), time(21, 10)]);
    expect(when(solution, 'backup')).toEqual([time(22, 2), time(22, 5)]);
    expect(when(solution, 'door')).toBe('unanchored');
    expect(setAside(network, solution, 'door').map((c) => c.id)).toEqual(['cam']);
    expect(setAside(network, solution, 'backup')).toEqual([]);
  });

  it('keeps ordinary statements about the events it read', () => {
    const linked = solved(names, ['server', 'cam'], [...server, ...camera, difference('van', 'door', -8, -5)]);
    expect(when(linked, 'door')).toEqual([time(20, 59), time(21, 5)]);
  });

  it('comes back once a statement at fault is disabled', () => {
    const fixed = solve({ ...network, statements: network.statements.map((s) => (s.id === 's5' ? { ...s, enabled: false } : s)) });
    expect(fixed.consistent).toBe(true);
    expect(correction(fixed, 'cam')).toEqual([-10, -10]);
    expect(when(fixed, 'door')).toEqual([time(21, 4), time(21, 4)]);
    expect(when(fixed, 'van')).toEqual([time(21, 10), time(21, 10)]);
  });

  it('is found from two readings of one event that cannot both be right', () => {
    const twice = solved(['door'], ['cam'], [reading('cam', 'door', time(21, 14)), reading('cam', 'door', time(21, 20))]);
    expect(twice.clashes[0]).toMatchObject({ contested: ['s1', 's2'] });
    expect(when(twice, 'door')).toBe('unanchored');
    const touching = solved(['door'], ['cam'], [reading('cam', 'door', time(21, 14)), reading('cam', 'door', time(21, 15))]);
    expect(touching.clashes).toEqual([]);
  });

  it('reports a contradiction between other statements in the ordinary way', () => {
    const ordinary = solved(
      ['a', 'b', 'door'],
      ['cam'],
      [between('a', 'b', 5, 10), between('b', 'a', 1, 2), offset('cam', 8, 12), exact('cam', 'door', 1000)],
    );
    expect(ordinary.clashes).toEqual([]);
    expect(ordinary.components.flatMap((c) => c.conflict?.statementIds ?? []).sort()).toEqual(['s1', 's2']);
    expect(when(ordinary, 'door')).toEqual([988, 992]);
  });

  it('is not extended by the fast path', () => {
    const added = statement('s8', exact('cam', 'backup', 100));
    expect(tighten(solution, added)).toBeNull();
    expect(tighten(solve(build(['door'], ['cam'], [offset('cam', 1, 2)])), statement('s2', offset('cam', 5, 6)))).toBeNull();
  });
});

describe('what is said about clocks', () => {
  const network = build(['Door'], ['Camera'], [offset('Camera', 8, 12), reading('Camera', 'Door', time(21, 14))]);
  const name = namesIn({ ...network, clocks: [{ id: 'Camera', name: 'Camera' }] });

  it('words each kind of statement', () => {
    expect(describeRelation(network.statements[0]!.relation, name)).toBe('Camera is 8 min to 12 min fast');
    expect(describeRelation(network.statements[1]!.relation, name)).toBe('Camera showed Day 1 21:14 for Door');
    expect(describeRelation(calibration('Camera', 717, 720, 722), name)).toContain('when the true time was');
    expect(describeRelation(reading('Camera', 'Door', 1274, 2, 3), name)).toBe('Camera showed Day 1 21:14 for Door, give or take 2 min');
  });

  it('names the clock in the reasons for a limit', () => {
    const solution = solve(network);
    const latest = boundChain(solution, '@origin', 'Door', 'latest')!;
    expect(latest.steps.map((step) => stepSentence(step, 'latest', name))).toEqual([
      'Camera is at least 8 min fast',
      'Camera showed no later than Day 1 21:15 for Door',
    ]);
    expect(latest.value).toBe(time(21, 7));
  });

  it('names the clock in a contradiction', () => {
    const bad = build(['Door'], ['Camera'], [offset('Camera', 1, 2), offset('Camera', 5, 6)]);
    const clash = solve(bad).clashes[0]!;
    const told = explainConflict(clash.conflicts[0]!, solve(bad).graph.nodes, bad);
    expect(told.steps.map((s) => s.bound).sort()).toEqual(['Camera is at least 5 min fast', 'Camera is no more than 2 min fast']);
    expect(told.summary).toContain('clock');
  });

  it('keeps a stated error apart from the one worked out', () => {
    const pinned = build(['door'], ['cam'], [offset('cam', 8, 12), exact('cam', 'door', 1000), at('door', 991)]);
    expect(statedError(pinned, 'cam')).toEqual({ ahead: { min: 8, max: 12 }, ids: ['s1'] });
    expect(correctionWindow(solve(pinned), 'cam')).toEqual({ status: 'absolute', bounds: { min: -9, max: -9 } });
    expect(statedError(build([], ['cam'], []), 'cam')).toBeNull();
  });

  it('lists what rests on a clock, and only that', () => {
    const rest = build(
      ['door', 'van', 'other'],
      ['cam'],
      [offset('cam', 0, 0), exact('cam', 'door', 100), at('van', 200), exact('cam', 'van', 200), at('other', 5)],
    );
    expect(dependsOn(rest, solve(rest), 'cam')).toEqual({ times: ['door'], gaps: [] });
    const gaps = build(['door', 'van'], ['cam'], [exact('cam', 'door', 100), exact('cam', 'van', 130)]);
    expect(dependsOn(gaps, solve(gaps), 'cam')).toEqual({ times: [], gaps: ['door', 'van'] });
  });
});

describe('the statement form', () => {
  const clocks = [{ id: 'c1', name: 'Camera' }];
  const list = events('door');
  const minutes = fc.integer({ min: -500, max: 500 });
  const shown = fc.integer({ min: 0, max: 5000 });
  const doubt = fc.record({ early: fc.nat(5), late: fc.nat(5) });
  const relations: fc.Arbitrary<Relation> = fc.oneof(
    fc.record({ kind: fc.constant('reading' as const), event: fc.constant('door'), clock: fc.constant('c1'), shown }).chain((r) =>
      doubt.map((d) => ({ ...r, ...d })),
    ),
    fc
      .tuple(fc.option(minutes), fc.option(minutes))
      .filter(([a, b]) => a !== null || b !== null)
      .map(([a, b]) => (a !== null && b !== null && a > b ? offset('c1', b, a) : offset('c1', a, b))),
    fc.tuple(shown, shown, fc.nat(30), doubt).map(([s, from, width, d]) => calibration('c1', s, from, from + width, d.early, d.late)),
  );

  it('gives back every clock statement it is shown', async () => {
    await fc.assert(
      fc.property(relations, (relation) => {
        const draft = draftFrom(relation);
        expect(draftErrors(draft, list, clocks)).toEqual({});
        expect(relationFrom(draft)).toEqual(relation);
      }),
      { numRuns: 500 },
    );
  });

  it('asks for the clock and rejects what cannot be', () => {
    const draft = draftFrom(reading('c1', 'door', 700));
    expect(draftErrors({ ...draft, clockId: '' }, list, clocks).clockId).toBeDefined();
    expect(draftErrors({ ...draft, precision: 'about', slack: '-1' }, list, clocks).slack).toBeDefined();
    expect(draftErrors({ ...draft, clock: '25:00' }, list, clocks).clock).toBeDefined();
    const check = draftFrom(calibration('c1', 700, 710));
    expect(draftErrors({ ...check, toClock: '00:00' }, list, clocks).toClock).toBeDefined();
    expect(relationError(calibration('c1', 700, 710, 705))).not.toBeNull();
    expect(relationError(reading('c1', 'door', 700, -1, 1))).not.toBeNull();
  });
});

const EVENTS = ['a', 'b', 'c'];
const CLOCKS = ['k', 'm'];

const clockRelation: fc.Arbitrary<Relation> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc
      .tuple(fc.constantFrom(...CLOCKS), fc.constantFrom(...EVENTS), fc.integer({ min: -8, max: 8 }))
      .map(([clock, event, shown]) => reading(clock, event, shown)),
  },
  fc
    .tuple(fc.constantFrom(...CLOCKS), fc.integer({ min: -6, max: 6 }), fc.nat(4))
    .map(([clock, min, width]) => offset(clock, min, min + width)),
);
const plainRelation: fc.Arbitrary<Relation> = fc.oneof(
  fc.tuple(fc.shuffledSubarray(EVENTS, { minLength: 2, maxLength: 2 }), fc.integer({ min: -6, max: 6 }), fc.nat(4)).map(
    ([[a, b], min, width]) => difference(a!, b!, min, min + width),
  ),
  fc.tuple(fc.constantFrom(...EVENTS), fc.integer({ min: -6, max: 6 })).map(([e, t]) => at(e, t)),
);
const clockNetwork = fc
  .array(fc.oneof({ arbitrary: clockRelation, weight: 3 }, plainRelation), { maxLength: 7 })
  .map((relations) => build(EVENTS, CLOCKS, relations));

/** Worked from the statements alone: can this clock's own statements all be true? */
function canAllBeTrue(network: Network, clock: string): boolean {
  const corrections = { low: -Infinity, high: Infinity };
  const readings = new Map<string, { low: number; high: number }>();
  for (const { relation: r } of network.statements) {
    if (r.kind === 'offset' && r.clock === clock) {
      corrections.low = Math.max(corrections.low, -(r.max ?? Infinity));
      corrections.high = Math.min(corrections.high, -(r.min ?? -Infinity));
    }
    if (r.kind === 'reading' && r.clock === clock) {
      const range = readings.get(r.event) ?? { low: -Infinity, high: Infinity };
      readings.set(r.event, { low: Math.max(range.low, r.shown - r.early), high: Math.min(range.high, r.shown + r.late) });
    }
  }
  return corrections.low <= corrections.high && [...readings.values()].every((r) => r.low <= r.high);
}

describe('arbitrary clock networks', () => {
  it('sets aside exactly the clocks that cannot be right by their own account', async () => {
    let clashing = 0;
    await fc.assert(
      fc.property(clockNetwork, (network) => {
        const expected = CLOCKS.filter((clock) => !canAllBeTrue(network, clock));
        clashing += expected.length;
        expect(solve(network).clashes.map((c) => c.clockId)).toEqual(expected);
      }),
      { numRuns: 1000 },
    );
    expect(clashing).toBeGreaterThan(50);
  });

  it('answers as though an inconsistent clock had never been mentioned', async () => {
    await fc.assert(
      fc.property(clockNetwork, (network) => {
        const solution = solve(network);
        const bad = new Set(solution.clashes.map((c) => c.clockId));
        const without = solve({
          ...network,
          statements: network.statements.filter((s) => !bad.has(relationClock(s.relation) ?? '')),
        });
        for (const a of EVENTS) {
          expect(absoluteWindow(solution, a)).toEqual(absoluteWindow(without, a));
          for (const b of EVENTS) expect(relativeWindow(solution, a, b)).toEqual(relativeWindow(without, a, b));
        }
      }),
      { numRuns: 500 },
    );
  });

  it('agrees with the fast path for added statements', async () => {
    await fc.assert(
      fc.property(clockNetwork, fc.oneof(clockRelation, plainRelation), (network, relation) => {
        const added = statement('added', relation);
        const fast = tighten(solve(network), added);
        if (!fast) return;
        const full = solve({ ...network, statements: [...network.statements, added] });
        expect(fast.distances).toEqual(full.distances);
        expect(fast.clashes).toEqual(full.clashes);
        expect(fast.consistent).toBe(full.consistent);
      }),
      { numRuns: 500 },
    );
  });

  it('never rules out what really happened, seconds and all', async () => {
    const second = fc.integer({ min: 0, max: 40_000 }).map((s) => s / 60);
    const world = fc.record({
      truth: fc.array(second, { minLength: 3, maxLength: 3 }),
      clocks: fc.array(
        fc.record({ ahead: fc.integer({ min: -1800, max: 1800 }).map((s) => s / 60), slack: fc.nat(3) }),
        { minLength: 2, maxLength: 2 },
      ),
      seen: fc.uniqueArray(fc.tuple(fc.nat(2), fc.nat(1)), { minLength: 1, maxLength: 6, selector: String }),
    });
    await fc.assert(
      fc.property(world, ({ truth, clocks, seen }) => {
        const relations = clocks.map(({ ahead, slack }, i) => offset(CLOCKS[i]!, Math.floor(ahead) - slack, Math.ceil(ahead) + slack));
        for (const [e, k] of seen) relations.push(reading(CLOCKS[k]!, EVENTS[e]!, Math.floor(truth[e]! + clocks[k]!.ahead)));
        const solution = solved(EVENTS, CLOCKS, relations);
        expect(solution.consistent).toBe(true);
        for (const [e] of seen) {
          const [low, high] = when(solution, EVENTS[e]!) as number[];
          expect(truth[e]!).toBeGreaterThanOrEqual(low!);
          expect(truth[e]!).toBeLessThanOrEqual(high!);
        }
      }),
      { numRuns: 500 },
    );
  });
});
