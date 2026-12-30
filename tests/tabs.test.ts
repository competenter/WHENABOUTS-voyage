import { describe, expect, it } from 'vitest';
import { KEY, REJECTED_KEY } from '../src/persistence/storage';
import { SCENARIOS } from '../src/samples/scenarios';
import { createAppStore, STALE } from '../src/state/store';
import { memory } from './helpers';

const names = (json: string) => JSON.parse(json).events.map((e: { name: string }) => e.name);

/** Two tabs: separate stores over the same storage, both opened on the lantern case. */
function twoTabs() {
  const storage = memory();
  createAppStore(storage).getState().replaceNetwork(SCENARIOS[0]!.network);
  const first = createAppStore(storage);
  const second = createAppStore(storage);
  return { storage, first: () => first.getState(), second: () => second.getState() };
}

describe('two tabs on one case', () => {
  it('refuses every kind of change from the tab that is behind', () => {
    const { storage, first, second } = twoTabs();
    first().addEvent('Newer');
    // The second tab has not been told: it must still notice before writing.
    const newer = storage.data[KEY]!;
    const before = second().network;

    expect(second().addEvent('Stale')).toBe(STALE);
    expect(second().addStatement({ kind: 'before', first: 'e1', second: 'e4' }, '')).toBe(STALE);
    expect(second().updateStatement('s1', { kind: 'at', event: 'e1', time: 0 }, '')).toBe(STALE);
    second().setEnabled('s6', false);
    second().removeStatement('s1');
    second().removeEvent('e1');
    second().undo();
    second().redo();
    expect(second().replaceNetwork(SCENARIOS[1]!.network)).toBe(false);

    expect(storage.data[KEY]).toBe(newer);
    expect(second().network).toBe(before);
    expect(second().stale).toBe(true);
  });

  it('loads the newer version, and undo cannot put the old one back', () => {
    const { storage, first, second } = twoTabs();
    second().setEnabled('s6', false);
    first().checkStorage();
    expect(first().stale).toBe(true);

    first().loadNewer();
    expect(first().stale).toBe(false);
    expect(first().network).toEqual(second().network);
    expect(first().solution.distances).toEqual(second().solution.distances);
    first().undo();
    expect(JSON.parse(storage.data[KEY]!).statements[5].enabled).toBe(false);
  });

  it('keeps this tab’s version only when asked, and then tells the other', () => {
    const { storage, first, second } = twoTabs();
    first().addEvent('From the first');
    second().addEvent('From the second');
    second().keepMine();
    expect(names(storage.data[KEY]!)).not.toContain('From the first');
    first().checkStorage();
    expect(first().stale).toBe(true);
    expect(second().addEvent('Carries on')).toBeNull();
  });

  it('is not stale when both tabs hold the same case', () => {
    const { first, second } = twoTabs();
    second().setEnabled('s6', false);
    second().undo();
    first().checkStorage();
    expect(first().stale).toBe(false);
    expect(first().addEvent('Fine')).toBeNull();
  });

  it('does not replace its copy with data it cannot read', () => {
    const { storage, first } = twoTabs();
    const before = first().network;
    storage.setItem(KEY, '{oops');
    first().checkStorage();
    first().loadNewer();
    expect(first().network).toBe(before);
    expect(first().stale).toBe(true);
    expect(first().warning).toMatch(/could not be read/);
  });
});

describe('stored data and ids', () => {
  it('keeps unreadable data available after the next save', () => {
    const storage = memory({ [KEY]: '{oops' });
    const store = createAppStore(storage);
    store.getState().addEvent('X');
    expect(store.getState().backup).toBe('{oops');
    expect(storage.data[REJECTED_KEY]).toBe('{oops');
    expect(store.getState().warning).toMatch(/backup/);
  });

  it('does not hand a deleted event’s id to the next one', () => {
    const state = createAppStore(memory()).getState;
    state().addEvent('A');
    state().addEvent('B');
    state().removeEvent('e2');
    state().addEvent('C');
    expect(state().network.events.map((e) => e.id)).toEqual(['e1', 'e3']);
  });

  it('adds events beside an imported id too large to count from', () => {
    const state = createAppStore(memory()).getState;
    state().replaceNetwork({ events: [{ id: 'e9007199254740991', name: 'A' }], clocks: [], statements: [] });
    state().addEvent('B');
    state().addEvent('C');
    expect(new Set(state().network.events.map((e) => e.id)).size).toBe(3);
  });

  it('refuses a second event with the same name', () => {
    const state = createAppStore(memory()).getState;
    state().addEvent('Bell');
    expect(state().addEvent(' bell ')).toMatch(/already an event/);
  });
});
