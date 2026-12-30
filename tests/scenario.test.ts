import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  scenario,
  solve,
  suspects,
  troubles,
  type AbsoluteWindow,
  type Clock,
  type EventId,
  type Network,
  type Relation,
  type Solution,
} from '../src/engine';
import { compare, compareBounds, windowChange, type Change } from '../src/interaction/comparison';
import { parseJson } from '../src/persistence/schema';
import { events, statement } from './helpers';

const at = (day: number, hours: number, minutes: number) => (day - 1) * 1440 + hours * 60 + minutes;
const hm = (hours: number, minutes: number) => at(1, hours, minutes);

const check = (clock: string, shown: number, time: number, epoch?: string): Relation => ({
  kind: 'calibration', clock, shown, early: 0, late: 1, min: time, max: time, ...(epoch && { epoch }),
});
const read = (clock: string, event: string, shown: number, epoch?: string | null): Relation => ({
  kind: 'reading', event, clock, shown, early: 0, late: 1, ...(epoch !== undefined && { epoch }),
});
const ahead = (clock: string, minutes: number): Relation => ({ kind: 'offset', clock, min: minutes, max: minutes });
const gap = (reference: string, target: string, min: number, max: number): Relation => ({ kind: 'between', reference, target, min, max });
const time = (event: string, minutes: number): Relation => ({ kind: 'at', event, time: minutes });

const made = (names: string[], clocks: (string | Clock)[], relations: Relation[]): Network => ({
  events: events(...names),
  clocks: clocks.map((c) => (typeof c === 'string' ? { id: c, name: c } : c)),
  statements: relations.map((r, i) => statement(`s${i + 1}`, r)),
});

const bounds = (w: AbsoluteWindow) => (w.status === 'absolute' ? [w.bounds.min, w.bounds.max] : w.status);
const windowOf = (solution: Solution, event: EventId) => bounds(absoluteWindow(solution, event));
const ids = (network: Network) => suspects(network, solve(network)).map((s) => s.statementId);
const changes = (network: Network, id: string): Record<string, Change> =>
  Object.fromEntries(compare(network, solve(network), id).events.map((e) => [e.eventId, e.change]));

function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

/** Two checks of one clock that cannot both be true, and two things it saw. */
const badChecks = () =>
  made(['door', 'van'], ['cam'], [check('cam', hm(14, 10), hm(14, 0)), check('cam', hm(17, 40), hm(17, 0)), read('cam', 'door', hm(14, 0)), read('cam', 'van', hm(15, 0))]);

describe('a clock that contradicts itself', () => {
  it('names the two checks and gives each its own answer', () => {
    const network = badChecks();
    expect(ids(network)).toEqual(['s1', 's2']);
    expect(windowOf(solve(network), 'door')).toBe('unanchored');

    const without2 = scenario(network, 's2');
    expect(without2.solution.consistent).toBe(true);
    expect(windowOf(without2.solution, 'door')).toEqual([hm(13, 49), hm(13, 51)]);
    const without1 = scenario(network, 's1');
    expect(without1.solution.consistent).toBe(true);
    expect(windowOf(without1.solution, 'door')).toEqual([hm(13, 19), hm(13, 21)]);
    expect(changes(network, 's2')).toEqual({ door: 'restored', van: 'restored' });
  });

  it('says why, and which contradiction', () => {
    const network = badChecks();
    const solution = solve(network);
    expect(troubles(solution).map((t) => t.kind)).toEqual(['clock']);
    expect(suspects(network, solution)).toEqual([
      { statementId: 's1', implications: [{ trouble: 0, grounds: ['contested'] }] },
      { statementId: 's2', implications: [{ trouble: 0, grounds: ['contested'] }] },
    ]);
  });

  describe('an error stated at a reset of a drifting clock', () => {
    const rate = { seconds: 30, per: 'day' } as const;
    const reset = (id: string, event: string) => ({ id, event, drift: rate });
    const built = (resets: ReturnType<typeof reset>[], relations: Relation[]): Network => ({
      events: events('reset', 'again', 'door'),
      clocks: [{ id: 'cam', name: 'cam', drift: rate, resets }],
      statements: relations.map((r, i) => statement(`s${i + 1}`, r)),
    });
    const known = (event: string, time: number): Relation => ({ kind: 'at', event, time });
    const offset = (min: number, at: 'start' | 'end'): Relation => ({ kind: 'offset', clock: 'cam', min, max: min + 1, at, epoch: 'r1' });
    const grounds = (network: Network) =>
      Object.fromEntries(suspects(network, solve(network)).map((s) => [s.statementId, s.implications.flatMap((i) => i.grounds)]));

    it('is marked when two other statements already clash', () => {
      const network = built(
        [reset('r1', 'reset')],
        [known('reset', 0), check('cam', 100, 100, 'r1'), check('cam', 200, 100, 'r1'), offset(500, 'start')],
      );
      expect(solve(network).clashes[0]!.contested).toEqual(['s2', 's3', 's4']);
      expect(grounds(network)).toEqual({ s2: ['contested'], s3: ['contested'], s4: ['contested'] });
    });

    it('is not said to disagree with one statement when only several together do', () => {
      const network = built(
        [reset('r1', 'reset'), reset('r2', 'again')],
        [known('reset', 0), known('again', 1440), offset(0, 'start'), offset(100, 'end'), read('cam', 'door', 700, 'r1')],
      );
      expect(solve(network).clashes[0]).toMatchObject({ contested: ['s3', 's4', 's5'], joint: ['s3', 's4', 's5'] });
      expect(grounds(network)).toMatchObject({ s3: ['loop'], s4: ['loop'], s5: ['loop'] });
    });

    it('marks only those of several that some one other statement rules out', () => {
      const between = (min: number, max: number): Relation => ({ kind: 'offset', clock: 'cam', min, max, at: 'start', epoch: 'r1' });
      const network = built(
        [reset('r1', 'reset')],
        [
          known('reset', 0),
          check('cam', 100, 100, 'r1'),
          check('cam', 200, 100, 'r1'),
          between(500, 501),
          between(0, 600),
          between(40, 60),
          between(-1000, 100),
          between(0, 501),
        ],
      );
      expect(solve(network).clashes[0]!.contested).toEqual(['s2', 's3', 's4', 's6', 's7']);
    });
  });

  // The search for a single cause keeps a reading's place in the order of a reset,
  // so it does not see that leaving this reading out would be enough.
  it('leaves out and offers a reading it does not recognise as a single cause', () => {
    const network: Network = {
      events: events('put', 'again', 'door'),
      clocks: [{ id: 'cam', name: 'cam', resets: [{ id: 'r1', event: 'put' }, { id: 'r2', event: 'again' }] }],
      statements: [
        statement('s1', { kind: 'difference', reference: 'again', target: 'door', min: 10, max: 10 }),
        statement('s2', read('cam', 'door', hm(9, 0))),
      ],
    };
    const solution = solve(network);
    expect(solution.graph.withheld).toContain('s2');
    const said = suspects(network, solution).find((s) => s.statementId === 's2')!.implications.flatMap((i) => i.grounds);
    expect(said).toContain('beside');
    expect(said).not.toContain('alone');
    expect(scenario(network, 's2').solution.consistent).toBe(true);
  });

  it('leaves a sound clock beside it alone', () => {
    const network = badChecks();
    network.clocks.push({ id: 'server', name: 'server' });
    network.events.push(...events('bell'));
    network.statements.push(statement('s5', ahead('server', 2)), statement('s6', read('server', 'bell', hm(9, 2))));
    const result = compare(network, solve(network), 's2');
    expect(result.events.find((e) => e.eventId === 'bell')!.change).toBe('same');
    expect(ids(network)).not.toContain('s5');
    expect(result.errors.map((e) => [e.key, e.now])).toEqual([['cam', 'its statements disagree']]);
  });
});

/** Two clocks of known error that read one event differently, and one more event each. */
const twoClocks = () =>
  made(['door', 'van', 'gate', 'bell'], ['a', 'b'], [
    ahead('a', 0),
    ahead('b', 0),
    read('a', 'door', hm(10, 0)),
    read('b', 'door', hm(10, 30)),
    read('a', 'van', hm(11, 0)),
    read('b', 'gate', hm(12, 0)),
    time('bell', hm(8, 0)),
  ]);

describe('two clocks that saw one event', () => {
  it('tests a wrong reading on either of them', () => {
    const network = twoClocks();
    expect(ids(network)).toEqual(['s1', 's2', 's3', 's4']);
    for (const [left, door] of [['s3', hm(10, 30)], ['s4', hm(10, 0)]] as const) {
      const { solution } = scenario(network, left);
      expect(solution.consistent).toBe(true);
      expect(windowOf(solution, 'door')).toEqual([door, door + 1]);
      expect(windowOf(solution, 'van')).toEqual([hm(11, 0), hm(11, 1)]);
    }
    expect(changes(network, 's4')).toEqual({ door: 'restored', van: 'restored', gate: 'restored', bell: 'same' });
  });

  it('shows what becomes unavailable when the only link is left out', () => {
    const network = twoClocks();
    // Without b's error nothing says how far out b is, but door ties it to a.
    expect(changes(network, 's2')).toMatchObject({ door: 'restored', gate: 'restored' });
    expect(changes(network, 's6')).toMatchObject({ gate: 'none' });
  });
});

describe('a wrong event time', () => {
  it('is among the suspects, and leaving it out restores the rest', () => {
    const network = made(['a', 'b', 'c'], [], [time('a', hm(9, 0)), gap('a', 'b', 10, 20), gap('b', 'c', 5, 5), time('c', hm(12, 0))]);
    expect(ids(network)).toEqual(['s1', 's2', 's3', 's4']);
    expect(windowOf(scenario(network, 's4').solution, 'c')).toEqual([hm(9, 15), hm(9, 25)]);
    expect(windowOf(scenario(network, 's1').solution, 'a')).toEqual([hm(11, 35), hm(11, 45)]);
  });
});

describe('more than one mistake', () => {
  const two = () =>
    made(['a', 'b', 'c', 'd'], [], [
      time('a', hm(9, 0)), gap('a', 'b', 10, 10), time('b', hm(12, 0)),
      time('c', hm(9, 0)), gap('c', 'd', 10, 10), time('d', hm(12, 0)),
    ]);

  it('shows the contradiction that is left and leaves nothing further out', () => {
    const network = two();
    const result = compare(network, solve(network), 's3');
    expect(result.resolves).toBe(false);
    expect(troubles(result.scenario.solution)).toHaveLength(1);
    expect(result.scenario.network.statements.filter((s) => !s.enabled).map((s) => s.id)).toEqual(['s3']);
    expect(windowOf(result.scenario.solution, 'b')).toEqual([hm(9, 10), hm(9, 10)]);
    expect(windowOf(result.scenario.solution, 'd')).toBe('conflicted');
    expect(result.warnings.then).toEqual(['s4, s5 and s6 cannot all be true.']);
  });

  it('does not say the left-out statement was right when both are in one group', () => {
    const network = made(['a', 'b', 'c'], [], [time('a', 0), gap('a', 'b', 1, 1), time('b', 50), gap('b', 'c', 1, 1), time('c', 90)]);
    const result = compare(network, solve(network), 's3');
    expect(result.resolves).toBe(false);
    expect(ids(result.scenario.network).length).toBeGreaterThan(0);
  });
});

/** A camera put right at midday: its readings before and after, and a server that saw the van. */
const reset = (changes: Partial<{ vanEpoch: string | undefined; said: number }> = {}) => {
  const vanEpoch = 'vanEpoch' in changes ? changes.vanEpoch : 'r1';
  return made(['door', 'put', 'van', 'gate'], [{ id: 'cam', name: 'cam', resets: [{ id: 'r1', event: 'put' }] }, 'server'], [
    ahead('cam', 8),
    time('put', changes.said ?? hm(12, 0)),
    { kind: 'offset', clock: 'cam', min: 0, max: 0, epoch: 'r1' },
    read('cam', 'door', hm(11, 8)),
    read('cam', 'van', hm(14, 0), vanEpoch),
    read('cam', 'gate', hm(15, 0), 'r1'),
    ahead('server', 0),
    read('server', 'van', hm(14, 0)),
  ]);
};

describe('resets and epochs', () => {
  it('starts consistent', () => {
    const network = reset();
    expect(solve(network).consistent).toBe(true);
    expect(ids(network)).toEqual([]);
  });

  it('restores every other suspect and excludes only the one, for a reading on the wrong side', () => {
    // Without the server, nothing but the order of the reset says the van was not before it.
    const network = reset({ vanEpoch: undefined });
    network.statements = network.statements.filter((s) => s.id !== 's8');
    const base = solve(network);
    expect(base.graph.breaks.length).toBeGreaterThan(0);
    expect(base.graph.withheld.length).toBeGreaterThan(1);
    expect(windowOf(base, 'door')).toBe('unanchored');
    expect(ids(network)).toContain('s5');

    const { solution, network: left } = scenario(network, 's5');
    expect(left.statements.filter((s) => !s.enabled).map((s) => s.id)).toEqual(['s5']);
    expect(solution.consistent).toBe(true);
    expect(solution.graph.withheld).toEqual([]);
    expect(windowOf(solution, 'door')).toEqual([hm(11, 0), hm(11, 1)]);
    expect(windowOf(solution, 'gate')).toEqual([hm(15, 0), hm(15, 1)]);

    const result = compare(network, base, 's5');
    expect(result.back.length).toBeGreaterThan(0);
    expect([...result.still, ...result.added]).toEqual([]);
  });

  it('does not take the corrections of one part for another', () => {
    const network = reset({ vanEpoch: undefined });
    // Leaving out the reset's time must not let the 8 minutes before reach the readings after.
    const { solution } = scenario(network, 's2');
    expect(windowOf(solution, 'gate')).toEqual([hm(15, 0), hm(15, 1)]);
    expect(solution.graph.epochs.map((e) => e.key)).toEqual(['cam', 'cam@r1', 'server']);
    expect(solution.consistent).toBe(false);
  });

  it('copes with a reset said to be at the wrong time', () => {
    const network = reset({ said: hm(16, 0) });
    expect(solve(network).consistent).toBe(false);
    expect(ids(network)).toContain('s2');
    const { solution } = scenario(network, 's2');
    expect(solution.consistent).toBe(true);
    expect(windowOf(solution, 'gate')).toEqual([hm(15, 0), hm(15, 1)]);
    expect(windowOf(solution, 'put')).not.toEqual([hm(16, 0), hm(16, 0)]);
  });

  it('reports a clash in one part, leaving what is said of the other', () => {
    const network = reset();
    network.statements.push(statement('s9', { kind: 'offset', clock: 'cam', min: 20, max: 20, epoch: 'r1' }));
    expect(ids(network)).toEqual(['s3', 's9']);
    const result = compare(network, solve(network), 's9');
    expect(result.resolves).toBe(true);
    expect(result.events.find((e) => e.eventId === 'door')!.change).toBe('same');
    expect(result.events.find((e) => e.eventId === 'gate')!.change).toBe('restored');
    expect(result.warnings.now).toEqual(['The statements about cam after “put” disagree.']);
    expect(result.warnings.then).toEqual([]);
  });

  it('keeps a reading of unknown side unused, and never a suspect', () => {
    const network = reset({ vanEpoch: undefined });
    network.statements.push(statement('s9', read('cam', 'gate', hm(1, 0), null)));
    expect(ids(network)).not.toContain('s9');
    for (const id of ids(network)) {
      const { solution } = scenario(network, id);
      expect(solution.graph.unassigned).toEqual(['s9']);
      expect(solution.graph.withheld).not.toContain('s9');
    }
  });

  it('gives the suspects of resets that cannot have happened in this order', () => {
    const network = made(['first', 'second'], [{ id: 'cam', name: 'cam', resets: [{ id: 'r1', event: 'first' }, { id: 'r2', event: 'second' }] }], [
      time('first', hm(12, 0)),
      time('second', hm(9, 0)),
    ]);
    expect(solve(network).graph.breaks.length).toBeGreaterThan(0);
    expect(ids(network)).toEqual(['s1', 's2']);
    for (const id of ['s1', 's2']) {
      const { solution, network: left } = scenario(network, id);
      expect(solution.consistent).toBe(true);
      expect(left.clocks).toBe(network.clocks);
    }
  });

  it('works on the saved reset case with a reading moved', () => {
    const parsed = parseJson(readFileSync(new URL('./fixtures/v4-case.json', import.meta.url), 'utf8'));
    if (!parsed.ok) throw new Error(parsed.error);
    const network = parsed.network;
    const moved = network.statements.find((s) => s.id === 's7')!;
    delete (moved.relation as { epoch?: string }).epoch;
    const base = solve(network);
    expect(ids(network)).toContain('s7');
    expect(windowOf(base, 'e1')).toBe('unanchored');
    expect(base.graph.withheld.length).toBeGreaterThan(1);
    const { solution } = scenario(network, 's7');
    expect(solution.consistent).toBe(true);
    expect(solution.graph.withheld).toEqual([]);
    expect(windowOf(solution, 'e1')).toEqual([3589, 3595]);
  });
});

describe('nothing given is changed', () => {
  it.each([badChecks, twoClocks, () => reset({ vanEpoch: undefined })])('previews a frozen case', (build) => {
    const network = frozen(build());
    const before = JSON.stringify(network);
    const solution = solve(network);
    for (const { statementId } of suspects(network, solution)) {
      const result = compare(network, solution, statementId);
      const left = result.scenario.network;
      expect(left.events).toBe(network.events);
      expect(left.clocks).toBe(network.clocks);
      expect(left.statements.filter((s, i) => s !== network.statements[i]).map((s) => s.id)).toEqual([statementId]);
    }
    expect(JSON.stringify(network)).toBe(before);
  });

  it('keeps statements already switched off as they are', () => {
    const network = badChecks();
    network.statements.push(statement('s5', check('cam', hm(20, 55), hm(20, 0)), false));
    const { network: left, solution } = scenario(network, 's2');
    expect(left.statements[4]).toBe(network.statements[4]);
    expect(solution.consistent).toBe(true);
    expect(ids(network)).not.toContain('s5');
  });
});

describe('telling two ranges apart', () => {
  const b = (min: number | null, max: number | null) => ({ min, max });
  it.each([
    [b(1, 5), b(1, 5), 'same'],
    [b(1, 5), b(2, 4), 'narrowed'],
    [b(1, null), b(1, 9), 'narrowed'],
    [b(2, 4), b(1, 5), 'widened'],
    [b(1, 5), b(null, 5), 'widened'],
    [b(1, 5), b(3, 8), 'moved'],
    [b(1, 5), b(7, 8), 'moved'],
    [b(null, 5), b(1, null), 'moved'],
  ])('%j then %j is %s', (now, then, expected) => {
    expect(compareBounds(now, then)).toBe(expected);
  });

  it('separates gaining and losing a time from changing one', () => {
    const some: AbsoluteWindow = { status: 'absolute', bounds: b(1, 2) };
    expect(windowChange({ status: 'conflicted' }, some)).toBe('restored');
    expect(windowChange(some, { status: 'unanchored' })).toBe('lost');
    expect(windowChange({ status: 'conflicted' }, { status: 'unanchored' })).toBe('none');
  });
});
