import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { solve, type Network } from '../src/engine';
import { commitDrag, previewDrag, startDrag } from '../src/interaction/drag';
import { serialise } from '../src/persistence/schema';
import { KEY } from '../src/persistence/storage';
import { HISTORY_LIMIT } from '../src/state/history';
import { createAppStore, type AppState } from '../src/state/store';
import { SCENARIOS } from '../src/samples/scenarios';
import { between, difference, memory } from './helpers';

const lantern = SCENARIOS[0]!.network;

function lanternStore() {
  const storage = memory();
  const store = createAppStore(storage);
  store.getState().replaceNetwork(lantern);
  const state = () => store.getState();
  return { storage, state };
}

function drag(state: () => AppState, eventId: string, value: number) {
  const start = startDrag(state().network, eventId, { kind: 'absolute' });
  if (!start.ok) throw new Error(start.reason);
  const next = commitDrag(state().network, start.session, value);
  if (!next) throw new Error('not a possible position');
  state().replaceNetwork(next, 'move');
}

/** Undo then redo must land on exactly the networks either side of the change. */
function reversible(change: (state: () => AppState) => void) {
  const { state, storage } = lanternStore();
  const before = state().network;
  change(state);
  const after = state().network;
  expect(after).not.toBe(before);

  state().undo();
  expect(state().network).toBe(before);
  expect(state().solution.distances).toEqual(solve(before).distances);
  expect(JSON.parse(storage.data[KEY]!)).toEqual(JSON.parse(serialise(before)));

  state().redo();
  expect(state().network).toBe(after);
  expect(state().solution.distances).toEqual(solve(after).distances);
  expect(JSON.parse(storage.data[KEY]!)).toEqual(JSON.parse(serialise(after)));
}

describe('undo and redo', () => {
  it('reverses adding an event', () => reversible((s) => s().addEvent('Encore')));
  it('reverses removing an event and its statements', () => reversible((s) => s().removeEvent('e2')));
  it('reverses adding a statement', () => reversible((s) => s().addStatement(between('e1', 'e3', 20, 30), '')));
  it('reverses editing a statement', () => reversible((s) => s().updateStatement('s2', between('e1', 'e2', 12, 14), '')));
  it('reverses disabling a statement', () => reversible((s) => s().setEnabled('s2', false)));
  it('reverses deleting a statement', () => reversible((s) => s().removeStatement('s4')));
  it('reverses a drag', () => reversible((s) => drag(s, 'e2', 18 * 60 + 17)));

  it('restores a deleted statement in its old place', () => {
    const { state } = lanternStore();
    state().removeStatement('s3');
    state().undo();
    expect(state().network.statements.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6']);
  });

  it('brings back a removed event together with its statements in one step', () => {
    const { state } = lanternStore();
    state().removeEvent('e1');
    expect(state().network.statements).toHaveLength(3);
    state().undo();
    expect(state().network).toEqual(lantern);
  });

  it('undoes a second drag back to the first pin, then to none', () => {
    const { state } = lanternStore();
    drag(state, 'e2', 18 * 60 + 12);
    drag(state, 'e2', 18 * 60 + 19);
    const pins = () => state().network.statements.filter((s) => s.origin === 'drag').map((s) => s.relation);
    expect(pins()).toEqual([{ kind: 'at', event: 'e2', time: 18 * 60 + 19 }]);
    state().undo();
    expect(pins()).toEqual([{ kind: 'at', event: 'e2', time: 18 * 60 + 12 }]);
    state().undo();
    expect(pins()).toEqual([]);
    state().redo();
    state().redo();
    expect(pins()).toEqual([{ kind: 'at', event: 'e2', time: 18 * 60 + 19 }]);
  });

  it('records a whole drag as one step, however many positions were tried', () => {
    const { state } = lanternStore();
    const start = startDrag(state().network, 'e2', { kind: 'absolute' });
    if (!start.ok) throw new Error(start.reason);
    for (let value = 1090; value <= 1100; value++) previewDrag(state().network, start.session, value);
    expect(state().history.past).toHaveLength(1);
    state().replaceNetwork(commitDrag(state().network, start.session, 1100)!, 'move');
    expect(state().history.past).toHaveLength(2);
  });

  it('walks back through several different edits and forward again', () => {
    const { state } = lanternStore();
    const seen: Network[] = [state().network];
    const steps = [
      () => state().updateStatement('s2', between('e1', 'e2', 11, 19), ''),
      () => state().updateStatement('s2', between('e1', 'e2', 12, 18), ''),
      () => state().updateStatement('s6', between('e1', 'e4', 0, 40), ''),
      () => state().setEnabled('s6', false),
      () => state().addEvent('Encore'),
      () => state().addStatement(difference('e4', 'e5', 5, null), ''),
    ];
    for (const step of steps) {
      step();
      seen.push(state().network);
    }
    for (let i = seen.length - 2; i >= 0; i--) {
      state().undo();
      expect(state().network).toBe(seen[i]);
      expect(state().solution.consistent).toBe(i !== 3);
    }
    for (let i = 1; i < seen.length; i++) {
      state().redo();
      expect(state().network).toBe(seen[i]);
      expect(state().solution.consistent).toBe(i !== 3);
    }
  });

  it('drops the redo branch once something new happens', () => {
    const { state } = lanternStore();
    state().setEnabled('s2', false);
    state().undo();
    state().setEnabled('s3', false);
    expect(state().history.future).toEqual([]);
    const { network } = state();
    state().redo();
    expect(state().network).toBe(network);
  });

  it('keeps the redo branch through changes that change nothing', () => {
    const { state } = lanternStore();
    state().setEnabled('s2', false);
    state().undo();
    state().setEnabled('s3', true);
    state().replaceNetwork(structuredClone(state().network));
    expect(state().history.future).toHaveLength(1);
  });

  it('does nothing at either end of the history', () => {
    const store = createAppStore(memory());
    const { revision } = store.getState();
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().revision).toBe(revision);
  });

  it('shares unchanged statements between snapshots rather than copying them', () => {
    const { state } = lanternStore();
    state().setEnabled('s2', false);
    const previous = state().history.past.at(-1)!.network;
    expect(previous.events).toBe(state().network.events);
    expect(previous.statements[0]).toBe(state().network.statements[0]);
    expect(previous.statements[1]).not.toBe(state().network.statements[1]);
  });

  it(`keeps at most ${HISTORY_LIMIT} steps`, () => {
    const store = createAppStore(memory());
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) store.getState().addEvent(`E${i}`);
    expect(store.getState().history.past).toHaveLength(HISTORY_LIMIT);
  });
});

type Command = (state: () => AppState, pick: number, other: number) => void;

const eventId = (s: AppState, n: number) => s.network.events[n % (s.network.events.length || 1)]?.id ?? 'none';
const statementId = (s: AppState, n: number) => s.network.statements[n % (s.network.statements.length || 1)]?.id ?? 'none';
const relate = (s: AppState, pick: number, other: number) =>
  difference(eventId(s, pick), eventId(s, other), (other % 21) - 10, (other % 21) - 10 + (pick % 15));

const commands: Command[] = [
  (s, pick) => s().addEvent(`E${pick}`),
  (s, pick) => s().removeEvent(eventId(s(), pick)),
  (s, pick, other) => s().addStatement(relate(s(), pick, other), ''),
  (s, pick, other) => s().updateStatement(statementId(s(), pick), relate(s(), other, pick), ''),
  (s, pick, other) => s().setEnabled(statementId(s(), pick), other % 2 === 0),
  (s, pick) => s().removeStatement(statementId(s(), pick)),
  (s, pick, other) => s().renameEvent(eventId(s(), pick), `R${other % 40}`),
];

describe('random editing sessions', () => {
  it('can be undone to the start and redone to the end, solving correctly at every step', async () => {
    const actions = fc.array(fc.tuple(fc.nat(commands.length - 1), fc.nat(1000), fc.nat(1000)), { maxLength: 30 });
    let contradictions = 0;
    await fc.assert(
      fc.property(actions, (list) => {
        const { state } = lanternStore();
        const seen = [state().network];
        for (const [command, pick, other] of list) {
          const before = state().network;
          commands[command]!(state, pick, other);
          if (state().network !== before) seen.push(state().network);
          if (!state().solution.consistent) contradictions++;
        }
        const check = (expected: Network) => {
          expect(state().network).toBe(expected);
          const fresh = solve(expected);
          expect(state().solution.consistent).toBe(fresh.consistent);
          if (fresh.consistent) expect(state().solution.distances).toEqual(fresh.distances);
        };
        for (let i = seen.length - 2; i >= 0; i--) {
          state().undo();
          check(seen[i]!);
        }
        for (let i = 1; i < seen.length; i++) {
          state().redo();
          check(seen[i]!);
        }
      }),
      { numRuns: 200 },
    );
    expect(contradictions).toBeGreaterThan(50);
  });
});
