import { describe, expect, it } from 'vitest';
import { absoluteWindow, suspects } from '../src/engine';
import { compare } from '../src/interaction/comparison';
import { parseJson, serialise } from '../src/persistence/schema';
import { KEY } from '../src/persistence/storage';
import { createAppStore } from '../src/state/store';
import { memory } from './helpers';

const hm = (hours: number, minutes: number) => hours * 60 + minutes;

/** A camera with two checks that cannot both be true, and a door it saw. */
function camera(storage = memory()) {
  const store = createAppStore(storage);
  const s = store.getState();
  s.addEvent('Door');
  s.addClock('Camera');
  s.addStatement({ kind: 'calibration', clock: 'c1', shown: hm(14, 10), early: 0, late: 1, min: hm(14, 0), max: hm(14, 0) }, 'ten fast at two');
  s.addStatement({ kind: 'calibration', clock: 'c1', shown: hm(17, 40), early: 0, late: 1, min: hm(17, 0), max: hm(17, 0) }, '');
  s.addStatement({ kind: 'reading', event: 'e1', clock: 'c1', shown: hm(14, 0), early: 0, late: 1 }, '');
  return { store, storage };
}

const previewAll = (store: ReturnType<typeof createAppStore>) => {
  const { network, solution } = store.getState();
  return suspects(network, solution).map((s) => compare(network, solution, s.statementId));
};

describe('previewing', () => {
  it('writes nothing, adds nothing to undo and changes no statement', () => {
    const { store, storage } = camera();
    const state = store.getState();
    const saved = storage.data[KEY];
    expect(previewAll(store)).toHaveLength(2);
    previewAll(store);
    expect(store.getState()).toBe(state);
    expect(storage.data[KEY]).toBe(saved);
  });

  it('is gone after a reload, which finds the case as it was', () => {
    const { store, storage } = camera();
    previewAll(store);
    const again = createAppStore(storage).getState();
    expect(serialise(again.network)).toBe(serialise(store.getState().network));
    expect(again.network.statements.every((s) => s.enabled)).toBe(true);
    expect(again.solution.consistent).toBe(false);
  });
});

describe('applying what was previewed', () => {
  it('gives the case the preview showed, keeps the statement, and can be undone and redone', () => {
    const { store, storage } = camera();
    const before = serialise(store.getState().network);
    const [, without2] = previewAll(store);
    const past = store.getState().history.past.length;

    store.getState().setEnabled('s2', false);
    const applied = store.getState();
    expect(applied.history.past).toHaveLength(past + 1);
    expect(applied.lastChange).toEqual({ kind: 'change', label: 'disable s2' });
    expect(serialise(applied.network)).toBe(serialise(without2!.scenario.network));
    expect(applied.solution.distances).toEqual(without2!.scenario.solution.distances);
    expect(applied.network.statements[1]).toMatchObject({ id: 's2', enabled: false, relation: { shown: hm(17, 40) } });
    expect(absoluteWindow(applied.solution, 'e1')).toMatchObject({ bounds: { min: hm(13, 49), max: hm(13, 51) } });
    const stored = parseJson(storage.data[KEY]!);
    expect(stored.ok && stored.network.statements.map((s) => s.enabled)).toEqual([true, false, true]);

    store.getState().undo();
    expect(serialise(store.getState().network)).toBe(before);
    expect(store.getState().solution.consistent).toBe(false);
    store.getState().redo();
    expect(store.getState().solution.consistent).toBe(true);
    store.getState().setEnabled('s2', true);
    expect(serialise(store.getState().network)).toBe(before);
    expect(store.getState().solution.consistent).toBe(false);
  });

  it('keeps the statement wording, whether typed or written by the application', () => {
    const { store } = camera();
    const wording = () => store.getState().network.statements.map((s) => [s.description, s.typed]);
    const before = wording();
    store.getState().setEnabled('s1', false);
    expect(wording()).toEqual(before);
  });

  it('is refused in a tab that has fallen behind', () => {
    const { store, storage } = camera();
    const other = createAppStore(storage).getState();
    other.addEvent('Van');
    const saved = storage.data[KEY];
    previewAll(store);
    store.getState().setEnabled('s2', false);
    expect(store.getState().stale).toBe(true);
    expect(store.getState().network.statements[1]!.enabled).toBe(true);
    expect(storage.data[KEY]).toBe(saved);
  });
});
