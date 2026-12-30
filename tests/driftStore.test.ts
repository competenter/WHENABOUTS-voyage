import { describe, expect, it } from 'vitest';
import { absoluteWindow, solve, type Network } from '../src/engine';
import { draftFrom, relationFrom } from '../src/interaction/statementDraft';
import { parseJson, serialise } from '../src/persistence/schema';
import { createAppStore } from '../src/state/store';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const fixed: Network = {
  events: [{ id: 'e1', name: 'Door' }],
  clocks: [{ id: 'c1', name: 'Camera' }],
  statements: [
    { id: 's1', relation: { kind: 'calibration', clock: 'c1', shown: 544, early: 0, late: 1, min: 540, max: 540 }, description: 'My own words', origin: 'user', enabled: true, typed: true },
    { id: 's2', relation: { kind: 'reading', event: 'e1', clock: 'c1', shown: 11_354, early: 0, late: 1 }, description: '', origin: 'user', enabled: true },
  ],
};
const drifting: Network = { ...fixed, clocks: [{ id: 'c1', name: 'Camera', drift: { seconds: 30, per: 'day' } }] };
const timed: Network = {
  ...fixed,
  statements: [{ ...fixed.statements[0]!, relation: { kind: 'offset', clock: 'c1', min: 4, max: 5, at: 540 } }],
};
const versionOf = (n: Network) => JSON.parse(serialise(n)).version;

describe('saving clocks that drift', () => {
  it('uses version 3 only for what needs it', () => {
    expect([{ events: [], clocks: [], statements: [] }, fixed, drifting, timed].map(versionOf)).toEqual([1, 2, 3, 3]);
  });

  it('comes back exactly the same, wording and ids included', () => {
    for (const n of [fixed, drifting, timed]) expect(parseJson(serialise(n))).toEqual({ ok: true, network: n });
  });

  it('refuses drift in an older version, and rates that are not drift', () => {
    for (const n of [drifting, timed]) {
      const older = JSON.stringify({ ...JSON.parse(serialise(n)), version: 2 });
      expect(parseJson(older)).toMatchObject({ ok: false, error: expect.stringMatching(/version 3/) });
    }
    for (const drift of [null, {}, { seconds: 0, per: 'day' }, { seconds: 30, per: 'month' }, { seconds: 9999, per: 'day' }, { seconds: '30', per: 'day' }]) {
      const bad = JSON.stringify({ ...JSON.parse(serialise(drifting)), clocks: [{ id: 'c1', name: 'Camera', drift }] });
      expect(parseJson(bad).ok, JSON.stringify(drift)).toBe(false);
    }
  });
});

it('keeps the time of a known error when its statement is edited', () => {
  const { relation } = timed.statements[0]!;
  expect(relationFrom(draftFrom(relation))).toEqual(relation);
});

describe('changing how much a clock drifts', () => {
  const start = () => {
    const storage = memory();
    const store = createAppStore(storage);
    store.getState().replaceNetwork(fixed);
    return { storage, store };
  };
  const window = (store: ReturnType<typeof createAppStore>) => absoluteWindow(store.getState().solution, 'e1');

  it('solves again, saves, undoes and redoes', () => {
    const { storage, store } = start();
    const before = window(store);
    expect(store.getState().setDrift('c1', { seconds: 30, per: 'day' })).toBeNull();
    expect(store.getState().lastChange!.label).toBe('let “Camera” drift up to 30 sec a day');
    const after = window(store);
    expect(after).not.toEqual(before);
    expect(createAppStore(storage).getState().network).toEqual(drifting);

    store.getState().undo();
    expect(store.getState().network).toEqual(fixed);
    expect(window(store)).toEqual(before);
    store.getState().redo();
    expect(window(store)).toEqual(after);

    expect(store.getState().setDrift('c1', null)).toBeNull();
    expect(serialise(store.getState().network)).toBe(serialise(fixed));
  });

  it('refuses a bad rate or a missing clock and changes nothing', () => {
    const { store } = start();
    const { revision } = store.getState();
    expect(store.getState().setDrift('c1', { seconds: 0, per: 'day' })).toMatch(/1 or more/);
    expect(store.getState().setDrift('c9', { seconds: 30, per: 'day' })).toMatch(/no longer exists/);
    expect(store.getState().revision).toBe(revision);
  });

  it('is refused while another tab holds a newer version', () => {
    const { storage, store } = start();
    const other = createAppStore(storage);
    other.getState().addEvent('Van');
    expect(store.getState().setDrift('c1', { seconds: 30, per: 'day' })).toMatch(/another tab/);
    expect(store.getState().network).toEqual(fixed);
  });

  it('keeps the rate when the clock is renamed, and follows readings switched off and on', () => {
    const { store } = start();
    store.getState().setDrift('c1', { seconds: 30, per: 'day' });
    const whole = store.getState().solution;
    store.getState().renameClock('c1', 'Yard camera');
    expect(store.getState().network.clocks).toEqual([{ id: 'c1', name: 'Yard camera', drift: { seconds: 30, per: 'day' } }]);
    store.getState().setEnabled('s2', false);
    expect(window(store).status).toBe('unanchored');
    store.getState().setEnabled('s2', true);
    expect(window(store)).toEqual(absoluteWindow(whole, 'e1'));
    expect(store.getState().solution).toEqual(solve(store.getState().network));
  });
});
