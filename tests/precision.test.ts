import { describe, expect, it } from 'vitest';
import { solve } from '../src/engine';
import { createAppStore } from '../src/state/store';
import { at, memory, network } from './helpers';

const bellThenHorn = (horn: number) =>
  solve(network(['Bell', 'Horn'], [at('Bell', 1080), at('Horn', horn), { kind: 'before', first: 'Bell', second: 'Horn' }]));

describe('minute precision', () => {
  it('cannot order two events recorded in the same minute', () => {
    expect(bellThenHorn(1080).consistent).toBe(false);
  });

  it('accepts a difference of one minute and no less', () => {
    expect(bellThenHorn(1081).consistent).toBe(true);
    expect(bellThenHorn(1079).consistent).toBe(false);
  });
});

describe('deleting an event', () => {
  it('says how many statements go with it', () => {
    const store = createAppStore(memory());
    store.getState().replaceNetwork(network(['A', 'B'], [at('A', 0), { kind: 'before', first: 'A', second: 'B' }]));
    store.getState().removeEvent('A');
    expect(store.getState().lastChange?.label).toBe('delete event “A” and 2 statements');
  });
});
