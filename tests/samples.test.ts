import { describe, expect, it } from 'vitest';
import { application } from '../scripts/verification/adapter';
import { verify, type Case } from '../scripts/verification/checker';
import { absoluteWindow, relativeWindow, solve, type Network } from '../src/engine';
import { parseJson, serialise } from '../src/persistence/schema';
import { openedSample, openLabel, resetLabel, SCENARIOS } from '../src/samples/scenarios';
import { createAppStore } from '../src/state/store';
import { memory } from './helpers';

const railway = SCENARIOS.find((s) => s.id === 'railway')!;
const time = (h: number, m: number) => h * 60 + m;
const asCase = ({ events, clocks, statements }: Network): Case => ({
  events: events.map((e) => e.id),
  clocks: clocks.map((c) => c.id),
  rates: Object.fromEntries(clocks.flatMap((c) => (c.drift ? [[c.id, c.drift]] : []))),
  statements,
});
const without = (network: Network, ...ids: string[]): Network => ({
  ...network,
  statements: network.statements.map((s) => (ids.includes(s.id) ? { ...s, enabled: false } : s)),
});
const at = (network: Network, event: string) => absoluteWindow(solve(network), event);
const window = (min: number, max: number) => ({ status: 'absolute', bounds: { min, max } });

describe('the samples', () => {
  it('survive saving and reopening', () => {
    for (const { network } of SCENARIOS) {
      const text = serialise(network);
      expect(JSON.parse(text).version).toBe(network.clocks.some((c) => c.drift) ? 3 : network.clocks.length > 0 ? 2 : 1);
      const back = parseJson(text);
      expect(back).toEqual({ ok: true, network });
      expect(back.ok && serialise(back.network)).toBe(text);
    }
  });

  it('pass the independent checker', () => {
    for (const { network } of SCENARIOS) {
      const extra = { id: 'sx', relation: { kind: 'at', event: 'e1', time: time(14, 0) }, enabled: true } as const;
      verify(asCase(network), application, extra, null);
    }
  });
});

describe('the model railway sample', () => {
  const { network } = railway;
  const solution = solve(network);

  it('has one clock that contradicts itself and two that contradict each other', () => {
    expect(solution.clashes.map((c) => [c.clockId, c.contested])).toEqual([['c5', ['s7', 's8']]]);
    const broken = solution.components.filter((c) => !c.consistent);
    expect(broken).toHaveLength(1);
    expect(broken[0]!.clockIds.sort()).toEqual(['c3', 'c4']);
    expect(broken[0]!.conflict!.statementIds.sort()).toEqual(['s11', 's12', 's13', 's14']);
  });

  it('gives the times worked out by hand from the two sound clocks', () => {
    // Camera: 14:14 less 8 to 12, plus the hidden minute. Signal box: 14:02 plus 2 to 5, likewise.
    expect(at(network, 'e2')).toEqual(window(time(14, 4), time(14, 7)));
    expect(at(network, 'e3')).toEqual(window(time(14, 30), time(14, 34)));
    expect(at(network, 'e1')).toEqual(window(time(13, 58), time(14, 4)));
  });

  it('loses only what the inconsistent clock alone saw', () => {
    const till = network.statements.filter((s) => 'clock' in s.relation && s.relation.clock === 'c5').map((s) => s.id);
    const removed = without(network, ...till);
    for (const { id } of network.events) expect(at(network, id)).toEqual(at(removed, id));
    expect(at(network, 'e4').status).toBe('unanchored');
    // The one correct check would have given it a time.
    expect(at(without(network, 's8'), 'e4').status).toBe('absolute');
  });

  it('keeps the unrelated pair of events as it was', () => {
    const alone = { ...network, statements: network.statements.filter((s) => s.id === 's16') };
    const gap = { status: 'related', bounds: { min: 20, max: 25 } };
    expect(relativeWindow(solution, 'e7', 'e8')).toEqual(gap);
    expect(relativeWindow(solve(alone), 'e7', 'e8')).toEqual(gap);
  });

  it('can be made consistent by leaving out one statement of each contradiction', () => {
    expect(solve(without(network, 's8', 's14')).consistent).toBe(true);
  });
});

describe('the prize marrow sample', () => {
  const { network } = SCENARIOS.find((s) => s.id === 'marrow')!;
  const on = (day: number, h: number, m: number) => (day - 1) * 1440 + time(h, m);

  it('is consistent, with two clocks that drift at different rates', () => {
    expect(solve(network).consistent).toBe(true);
    expect(network.clocks.map((c) => c.drift)).toEqual([{ seconds: 30, per: 'day' }, { seconds: 60, per: 'week' }]);
  });

  it('gives the shed door the times worked out by hand', () => {
    // First check: 4 to 5 min fast, 3.904 days earlier, so up to 1.952 min either way: 2.05 to 6.95 fast.
    // 06:47 to 06:48 less that is 06:40.05 to 06:45.95, taken outwards.
    const door = without(network, 's6', 's9');
    expect(at(door, 'e2')).toEqual(window(on(5, 6, 40), on(5, 6, 46)));
    // Judges: 6 to 7 min fast 3.22 days later, so at least 4.39 fast at the door: no later than 06:43.61.
    expect(at(without(network, 's6'), 'e2')).toEqual(window(on(5, 6, 40), on(5, 6, 44)));
    // The tap is no earlier than 06:52, and at most 11 minutes after the door.
    expect(at(network, 'e2')).toEqual(window(on(5, 6, 41), on(5, 6, 44)));
  });

  it('narrows earlier times by a later reading, and leaves the rest alone', () => {
    const before = without(network, 's9');
    expect(at(before, 'e1')).toEqual(window(on(3, 14, 14), on(3, 14, 20)));
    expect(at(network, 'e1')).toEqual(window(on(3, 14, 14), on(3, 14, 19)));
    expect(at(network, 'e5')).toEqual(at(before, 'e5'));
  });

  it('would contradict itself if the camera could not drift', () => {
    const fixed = { ...network, clocks: network.clocks.map(({ id, name }) => ({ id, name })) };
    expect(solve(fixed).consistent).toBe(false);
  });
});

describe('going back to a sample', () => {
  const { network } = railway;

  it('knows which sample is open until undo, a new case or a file takes over', () => {
    const store = createAppStore(memory());
    const opened = () => openedSample(store.getState().history.past);
    expect(opened()).toBeNull();
    store.getState().replaceNetwork(network, openLabel(railway));
    store.getState().removeStatement('s1');
    store.getState().renameEvent('e1', 'Dog on the line');
    expect(opened()).toBe(railway);

    store.getState().replaceNetwork(network, resetLabel(railway));
    expect(store.getState().network).toEqual(network);
    store.getState().undo();
    expect(store.getState().network.events[0]!.name).toBe('Dog on the line');
    expect(opened()).toBe(railway);

    store.getState().replaceNetwork({ events: [], clocks: [], statements: [] }, 'start a new case');
    expect(opened()).toBeNull();
    store.getState().undo();
    expect(opened()).toBe(railway);
    store.getState().replaceNetwork(network, 'import a file');
    expect(opened()).toBeNull();
  });
});
