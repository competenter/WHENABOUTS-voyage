import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { network as resetNetwork } from '../scripts/verification/resets/adapter';
import { historyCase, MISTAKES, random } from '../scripts/verification/resets/generate';
import {
  clockNode,
  keptWhy,
  ORIGIN,
  scenario,
  solve,
  statementsOf,
  unusedReasons,
  windowWhy,
  type BoundChain,
  type Clock,
  type EventId,
  type Network,
  type Relation,
} from '../src/engine';
import { cited, groundText, sideChanges, standing } from '../src/interaction/reasons';
import { arbitraryNetwork, events, statement } from './helpers';

const at = (day: number, hours: number, minutes: number) => (day - 1) * 1440 + hours * 60 + minutes;
const hm = (hours: number, minutes: number) => at(1, hours, minutes);

const check = (clock: string, shown: number, time: number, epoch?: string): Relation => ({
  kind: 'calibration', clock, shown, early: 0, late: 1, min: time, max: time, ...(epoch && { epoch }),
});
const read = (clock: string, event: string, shown: number, epoch?: string | null): Relation => ({
  kind: 'reading', event, clock, shown, early: 0, late: 1, ...(epoch !== undefined && { epoch }),
});
const ahead = (clock: string, min: number, max = min, epoch?: string): Relation => ({
  kind: 'offset', clock, min, max, ...(epoch && { epoch }),
});
const gap = (reference: string, target: string, min: number | null, max: number | null): Relation => ({
  kind: 'difference', reference, target, min, max,
});
const time = (event: string, minutes: number): Relation => ({ kind: 'at', event, time: minutes });

const made = (names: string[], clocks: (string | Clock)[], relations: Relation[]): Network => ({
  events: events(...names),
  clocks: clocks.map((c) => (typeof c === 'string' ? { id: c, name: c } : c)),
  statements: relations.map((r, i) => statement(`s${i + 1}`, r)),
});

const why = (n: Network, event: EventId, reference = ORIGIN) => windowWhy(n, solve(n), reference, event);
const without = (n: Network, id: string, event: EventId, reference = ORIGIN) => {
  const what = scenario(n, id);
  return { network: what.network, solution: what.solution, why: windowWhy(what.network, what.solution, reference, event) };
};
const asItIs = (n: Network, event: EventId, reference = ORIGIN) => {
  const solution = solve(n);
  return { network: n, solution, why: windowWhy(n, solution, reference, event) };
};
const uses = (chain: BoundChain | null) => cited(chain).sort();

describe('earliest and latest are explained apart', () => {
  const network = made(['a', 'b', 'c'], [], [
    time('a', hm(9, 0)),
    gap('a', 'b', 10, null),
    gap('a', 'c', null, 60),
    gap('b', 'c', 5, 5),
  ]);

  it('follows at least and at most constraints', () => {
    const b = why(network, 'b');
    expect(b.bounds).toEqual({ min: hm(9, 10), max: hm(9, 55) });
    expect(uses(b.earliest.chain)).toEqual(['s1', 's2']);
    expect(uses(b.latest.chain)).toEqual(['s1', 's3', 's4']);
    expect(b.earliest.chain!.value).toBe(b.bounds.min);
    expect(b.latest.chain!.value).toBe(b.bounds.max);
    expect(b.earliest.open).toBeNull();
  });

  it('follows before, after, exactly, between and negative offsets', () => {
    const n = made(['a', 'b', 'c', 'd', 'e'], [], [
      time('a', hm(9, 0)),
      { kind: 'after', subject: 'b', reference: 'a' },
      { kind: 'exactly', reference: 'b', target: 'c', minutes: 30 },
      { kind: 'before', first: 'd', second: 'a' },
      { kind: 'between', reference: 'd', target: 'c', min: 40, max: 50 },
      gap('c', 'e', -20, -5),
    ]);
    const c = why(n, 'c');
    expect(c.bounds).toEqual({ min: hm(9, 31), max: hm(9, 49) });
    expect(uses(c.earliest.chain)).toEqual(['s1', 's2', 's3']);
    expect(uses(c.latest.chain)).toEqual(['s1', 's4', 's5']);
    const e = why(n, 'e');
    expect(e.bounds).toEqual({ min: hm(9, 11), max: hm(9, 44) });
    expect(uses(e.earliest.chain)).toEqual(['s1', 's2', 's3', 's6']);
  });

  it('says what a window with no limit on one side is known to follow', () => {
    const n = made(['a', 'b', 'c'], [], [time('a', hm(9, 0)), gap('a', 'b', 10, null), gap('b', 'c', 1, null)]);
    const c = why(n, 'c');
    expect(c.status).toBe('bounded');
    expect(c.latest).toEqual({ chain: null, open: { events: [], clocks: [] } });
    const down = made(['a', 'b', 'c'], [], [time('c', hm(9, 0)), gap('a', 'b', 10, 20), gap('b', 'c', 1, null)]);
    const a = why(down, 'a');
    expect(a.earliest.chain).toBeNull();
    // An earliest time for b would give one for a, but b has none either.
    expect(a.earliest.open).toEqual({ events: ['b'], clocks: [] });
    const b = why(made(['a', 'b'], [], [time('b', 5), gap('a', 'b', null, 10)]), 'a');
    expect(b.latest.open).toEqual({ events: [], clocks: [] });
  });

  it('names the events an open side rests on', () => {
    const n = made(['a', 'b', 'c'], [], [time('c', hm(9, 0)), gap('a', 'b', 1, null), gap('a', 'c', null, 5)]);
    const b = why(n, 'b');
    expect(b.bounds.max).toBeNull();
    expect(b.earliest.chain).not.toBeNull();
    const open = why(made(['a', 'b'], [], [gap('a', 'b', 1, null), { kind: 'within', event: 'a', min: null, max: 50 }]), 'b');
    expect(open.earliest.open).toEqual({ events: ['a'], clocks: [] });
  });
});

describe('events with no clock time', () => {
  it('gives the group and no chain, and can be measured from another event', () => {
    const n = made(['a', 'b', 'c'], [], [gap('a', 'b', 5, 10), gap('b', 'c', 1, 2)]);
    const c = why(n, 'c');
    expect(c.status).toBe('unanchored');
    expect(c.earliest).toEqual({ chain: null, open: null });
    expect(c.group).toEqual(['a', 'b', 'c']);
    const relative = why(n, 'c', 'a');
    expect(relative.status).toBe('bounded');
    expect(relative.bounds).toEqual({ min: 6, max: 12 });
    expect(uses(relative.latest.chain)).toEqual(['s1', 's2']);
  });

  it('says when two events are not connected', () => {
    const n = made(['a', 'b', 'c'], [], [gap('a', 'b', 5, 10)]);
    expect(why(n, 'c', 'a').status).toBe('unlinked');
  });

  it('names the clock whose error is unknown', () => {
    const n = made(['a'], ['cam'], [read('cam', 'a', hm(10, 0))]);
    const a = why(n, 'a');
    expect(a.status).toBe('unanchored');
    expect(a.clocks).toEqual([{ key: 'cam', clockId: 'cam', rate: null, contradicted: false, ahead: null, narrowedBy: [] }]);
  });
});

describe('clock corrections', () => {
  const n = made(['door'], ['cam'], [check('cam', hm(14, 10), hm(14, 0)), read('cam', 'door', hm(9, 0))]);

  it('gives the range a clock was out by and what narrows it', () => {
    const door = why(n, 'door');
    expect(door.bounds).toEqual({ min: hm(8, 49), max: hm(8, 51) });
    const [cam] = door.clocks;
    expect(cam!.ahead).toEqual({ min: 10, max: 11 });
    expect([...new Set(cam!.narrowedBy.flatMap(uses))]).toEqual(['s1']);
    expect(uses(door.latest.chain)).toEqual(['s1', 's2']);
  });

  it('says on an open side that a limit on the clock is what is missing', () => {
    const one = made(['door'], ['cam'], [{ kind: 'offset', clock: 'cam', min: 5, max: null }, read('cam', 'door', hm(9, 0))]);
    const door = why(one, 'door');
    expect(door.bounds).toEqual({ min: null, max: hm(8, 56) });
    expect(door.earliest.open).toEqual({ events: [], clocks: ['cam'] });
    expect(door.clocks[0]!.ahead).toEqual({ min: 5, max: null });
  });

  it('carries one clock to another through an event both read', () => {
    const two = made(['door', 'van'], ['a', 'b'], [ahead('a', 0), read('a', 'door', 100), read('b', 'door', 130), read('b', 'van', 200)]);
    const van = why(two, 'van');
    expect(van.bounds).toEqual({ min: 169, max: 172 });
    expect(uses(van.earliest.chain)).toEqual(['s1', 's2', 's3', 's4']);
    expect(van.clocks.map((c) => c.key).sort()).toEqual(['a', 'b']);
  });
});

describe('drift', () => {
  const drifting: Clock = { id: 'cam', name: 'cam', drift: { seconds: 30, per: 'day' } };
  const n = made(['door'], [drifting], [check('cam', at(1, 9, 4), at(1, 9, 0)), read('cam', 'door', at(1, 21, 14))]);

  it('cites both statements a drift step needs, with the rate as a maximum', () => {
    const door = why(n, 'door');
    expect(door.bounds).toEqual({ min: at(1, 21, 8), max: at(1, 21, 12) });
    const step = door.latest.chain!.steps.find((s) => s.drift)!;
    expect(statementsOf(step).sort()).toEqual(['s1', 's2']);
    expect(step.drift!.shown).toBeGreaterThan(0);
    expect(door.clocks).toEqual([
      { key: 'cam', clockId: 'cam', rate: { seconds: 30, per: 'day' }, contradicted: false, ahead: null, narrowedBy: [] },
    ]);
  });
});

const camera: Clock = { id: 'cam', name: 'cam', resets: [{ id: 'r1', event: 'put' }] };

describe('resets and epochs', () => {
  it('cites one of two times for a reset where one gives the same limit', () => {
    const rate = { seconds: 1800, per: 'hour' as const };
    const n = made(['a', 'b'], [{ id: 'k', name: 'k', drift: rate, resets: [{ id: 'r', event: 'b' }] }], [
      { kind: 'within', event: 'b', min: -2, max: 1 },
      { kind: 'reading', event: 'a', clock: 'k', shown: 2, early: 0, late: 0 },
      { kind: 'offset', clock: 'k', min: -2, max: 2, at: 'end' },
      { kind: 'within', event: 'b', min: 0, max: 1 },
    ]);
    const found = why(n, 'a').earliest.chain!;
    expect(cited(found).filter((id) => id === 's1' || id === 's4')).toHaveLength(1);
    expect(uses(found)).toContain('s3');
  });

  const n = made(['door', 'put', 'van'], [camera], [
    ahead('cam', 8),
    read('cam', 'door', hm(11, 8)),
    read('cam', 'van', hm(14, 0), 'r1'),
  ]);

  it('explains order across a reset without giving the reset a time', () => {
    const van = why(n, 'van');
    expect(van.status).toBe('bounded');
    expect(van.bounds.max).toBeNull();
    expect(van.earliest.chain!.steps.some((s) => s.tie)).toBe(true);
    const [reset] = van.resets;
    expect(reset).toMatchObject({ resetId: 'r1', event: 'put', shownBefore: [], shownAfter: [], setAside: [] });
    expect(reset!.time).toMatchObject({ status: 'absolute', bounds: { max: null } });
  });

  it('keeps the parts of a clock apart, linked only by what order shows', () => {
    const van = why(n, 'van');
    const after = van.clocks.find((c) => c.key === 'cam@r1')!;
    // Not the 8 minutes of before: only as far out as still leaves the van after the door.
    expect(after.ahead).toEqual({ min: null, max: 181 });
    expect(after.narrowedBy.some((chain) => chain.steps.some((s) => s.tie))).toBe(true);
    expect(van.latest.open).toEqual({ events: [], clocks: ['cam@r1'] });
  });

  it('lists what the clock showed at the reset on each side', () => {
    const both = made(['door', 'put', 'van'], [camera], [
      ahead('cam', 8),
      read('cam', 'put', hm(12, 8)),
      read('cam', 'put', hm(12, 0), 'r1'),
      read('cam', 'van', hm(14, 0), 'r1'),
    ]);
    const van = why(both, 'van');
    expect(van.resets[0]).toMatchObject({ shownBefore: ['s2'], shownAfter: ['s3'] });
    // The known step carries the error across.
    expect(uses(van.latest.chain)).toEqual(['s1', 's2', 's3', 's4']);
  });
});

describe('what is not used', () => {
  const n = made(['door', 'put'], [camera], [ahead('cam', 8), read('cam', 'door', hm(11, 8), null), time('door', 100)]);

  it('says why for each', () => {
    expect([...unusedReasons(n, solve(n))]).toEqual([['s2', 'unplaced']]);
    expect(why(n, 'door').unused).toEqual([{ statementId: 's2', why: 'unplaced' }]);
    const off = without(n, 's3', 'door').why;
    expect(off.unused).toContainEqual({ statementId: 's3', why: 'off' });
    expect(off.status).toBe('unanchored');
  });

  it('includes a clock that contradicts itself', () => {
    const bad = made(['door'], ['cam'], [ahead('cam', 1), ahead('cam', 9), read('cam', 'door', 100)]);
    expect(why(bad, 'door').unused.map((u) => u.why)).toEqual(['clash', 'clash', 'clash']);
  });
});

/** Two separate quarrels. */
const two = () =>
  made(['a', 'b', 'c', 'd'], [], [
    time('a', hm(9, 0)), gap('a', 'b', 10, 10), time('b', hm(12, 0)),
    time('c', hm(9, 0)), gap('c', 'd', 10, 10), time('d', hm(12, 0)),
  ]);

describe('contradictions that remain', () => {
  it('gives no time and names the contradiction', () => {
    const d = without(two(), 's3', 'd').why;
    expect(d.status).toBe('conflicted');
    expect(d.earliest).toEqual({ chain: null, open: null });
    expect(d.conflicts).toHaveLength(1);
    expect([...d.conflicts[0]!.statementIds].sort()).toEqual(['s4', 's5', 's6']);
  });

  it('does not let them into the explanation of another group', () => {
    const b = without(two(), 's3', 'b').why;
    expect(b.status).toBe('bounded');
    expect(uses(b.latest.chain)).toEqual(['s1', 's2']);
    expect(b.conflicts).toEqual([]);
  });
});

describe('the case and a what-if side by side', () => {
  const network = made(['a', 'b', 'c'], [], [time('a', hm(9, 0)), gap('a', 'b', 10, 20), gap('b', 'c', 5, 5), time('c', hm(12, 0))]);

  it('never cites the statement left out', () => {
    for (const { id } of network.statements) {
      for (const { id: event } of network.events) {
        const { why: then } = without(network, id, event);
        expect([...cited(then.earliest.chain), ...cited(then.latest.chain)]).not.toContain(id);
      }
    }
  });

  it('names what came back into use', () => {
    const changes = sideChanges(asItIs(network, 'b'), without(network, 's4', 'b'));
    expect(changes.map((c) => [c.change, c.restored.sort()])).toEqual([
      ['gained', ['s1', 's2']],
      ['gained', ['s1', 's2']],
    ]);
  });

  it('names what a wider window was resting on', () => {
    const n = made(['a', 'b'], [], [time('a', 0), gap('a', 'b', 0, 60), gap('a', 'b', 10, 20)]);
    const changes = sideChanges(asItIs(n, 'b'), without(n, 's3', 'b'));
    expect(changes.map((c) => [c.change, c.dropped])).toEqual([
      ['looser', ['s3']],
      ['looser', ['s3']],
    ]);
  });

  it('says where the same limit is reached another way', () => {
    const n = made(['a'], [], [time('a', 0), time('a', 0)]);
    const now = asItIs(n, 'a');
    const then = without(n, cited(now.why.latest.chain)[0]!, 'a');
    expect(sideChanges(now, then)[1]).toMatchObject({ change: 'same', rerouted: true });
  });

  it('says when an order comes back because the time of its reset is no longer contradicted', () => {
    const n = made(['a', 'b'], [{ id: 'k', name: 'k', resets: [{ id: 'r', event: 'a' }] }], [
      time('a', hm(10, 0)),
      time('a', hm(11, 0)),
      read('k', 'b', hm(9, 0), 'r'),
    ]);
    const [earliest] = sideChanges(asItIs(n, 'b'), without(n, 's2', 'b'));
    expect(earliest).toMatchObject({ change: 'gained', restored: ['s1'], restoredTies: [{ resetId: 'r', side: 'after' }] });
  });

  it('places each statement in one answer, both, or neither', () => {
    const n = made(['a', 'b'], [], [time('a', 0), gap('a', 'b', 0, 60), gap('a', 'b', 10, 20)]);
    const now = asItIs(n, 'b');
    const then = without(n, 's3', 'b');
    expect(standing('s1', then, 's3')).toBe('both');
    expect(standing('s3', then, 's3')).toBe('excluded');
    expect(standing('s2', now, 's3')).toBe('this');
  });
});

const seeds = fc.integer({ min: 1, max: 2_000_000_000 });
const history = fc
  .tuple(seeds, fc.constantFrom(...MISTAKES), fc.boolean(), fc.boolean())
  .map(([seed, mistake, drift, pair]) => resetNetwork(historyCase(random(seed), mistake, drift, pair).case));

/** Each chain ends at the event, is unbroken, adds up, and rests only on statements in use. */
function sound(network: Network) {
  const solution = solve(network);
  const unused = unusedReasons(network, solution);
  for (const { id: eventId } of network.events) {
    for (const reference of [ORIGIN, network.events[0]!.id]) {
      if (reference === eventId) continue;
      const found = windowWhy(network, solution, reference, eventId);
      for (const side of ['earliest', 'latest'] as const) {
        const value = found.bounds[side === 'earliest' ? 'min' : 'max'];
        const { chain, open } = found[side];
        expect(open !== null).toBe(found.status === 'bounded' && value === null);
        if (value === null) {
          expect(chain).toBeNull();
          continue;
        }
        const steps = side === 'latest' ? chain!.steps : [...chain!.steps].reverse();
        expect(steps[0]!.from).toBe(side === 'latest' ? reference : eventId);
        expect(steps.at(-1)!.to).toBe(side === 'latest' ? eventId : reference);
        steps.slice(1).forEach((step, i) => expect(step.from).toBe(steps[i]!.to));
        const total = steps.reduce((sum, step) => sum + step.weight, 0);
        expect(side === 'latest' ? total : 0 - total).toBe(value);
        expect(chain!.value).toBe(value);
        expect(cited(chain).filter((id) => unused.has(id))).toEqual([]);
      }
    }
  }
}

const soundEachWay = (network: Network, pick: number) => {
  sound(network);
  if (network.statements.length === 0) return;
  const id = network.statements[pick % network.statements.length]!.id;
  const what = scenario(network, id);
  expect(unusedReasons(what.network, what.solution).get(id)).toBe('off');
  sound(what.network);
};

describe('over many cases', () => {
  it('explains every limit, with and without any one statement', { timeout: 20_000 }, async () => {
    await fc.assert(fc.property(arbitraryNetwork(4, 8), fc.nat(), soundEachWay), { numRuns: 300 });
    await fc.assert(fc.property(history, fc.nat(), soundEachWay), { numRuns: 60 });
  });
});

describe('keeping explanations', () => {
  it('keeps one for each case and never carries it to another', () => {
    const network = two();
    const solution = solve(network);
    const first = keptWhy(network, solution, ORIGIN, 'b');
    expect(keptWhy(network, solution, ORIGIN, 'b')).toBe(first);
    const what = scenario(network, 's3');
    const second = keptWhy(what.network, what.solution, ORIGIN, 'b');
    expect(second).not.toBe(first);
    expect(second.status).toBe('bounded');
    expect(first.status).toBe('conflicted');
  });

  it('changes nothing in the case', () => {
    const network = made(['door', 'put', 'van'], [camera, 'server'], [ahead('cam', 8), read('cam', 'door', 700), read('server', 'van', 900)]);
    const given = JSON.stringify(network);
    for (const e of network.events) why(network, e.id);
    why(network, 'van', 'door');
    expect(JSON.stringify(network)).toBe(given);
    expect(clockNode('cam')).toBe('@clock:cam');
  });
});

describe('the reason beside a suspect', () => {
  it('claims no more than the search for a cause can show', () => {
    const conflict = { statementIds: ['s1'], cycle: [], total: -1, eventIds: [], clockIds: [] };
    const found = { parts: [], statementIds: ['s1'], grounds: [['beside' as const, ['s1']] as const], conflict };
    const said = groundText('beside', { kind: 'reset', found } as never, true);
    expect(said).toContain('set aside with the rest of that part');
    expect(said).not.toContain('no one statement');
    expect(groundText('loop', { kind: 'group', conflict }, true)).toBe('this is one of them');
  });
});
