import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { absoluteWindow, clockNode, relationClock, solve, type Network, type Relation } from '../src/engine';
import { LIMITS, parseJson, parseNetwork, serialise } from '../src/persistence/schema';
import { KEY } from '../src/persistence/storage';
import { createAppStore, type AppState } from '../src/state/store';
import { memory } from './helpers';

const offset = (clock: string, min: number | null, max: number | null): Relation => ({ kind: 'offset', clock, min, max });
const reading = (clock: string, event: string, shown: number): Relation => ({
  kind: 'reading',
  clock,
  event,
  shown,
  early: 0,
  late: 1,
});
const calibration = (clock: string, shown: number, min: number, max: number): Relation => ({
  kind: 'calibration',
  clock,
  shown,
  early: 0,
  late: 1,
  min,
  max,
});

/** A case built only through the store, as the interface builds it. */
function caseWithClock() {
  const storage = memory();
  const store = createAppStore(storage);
  const state = () => store.getState();
  state().addEvent('Door');
  state().addEvent('Van');
  state().addClock('Camera');
  state().addStatement(offset('c1', 8, 12), '');
  state().addStatement(reading('c1', 'e1', 1274), 'The camera showed quarter past nine');
  state().addStatement(reading('c1', 'e2', 1280), '');
  return { storage, state };
}

const door = (s: AppState) => {
  const window = absoluteWindow(s.solution, 'e1');
  return window.status === 'absolute' ? [window.bounds.min, window.bounds.max] : window.status;
};

describe('clocks in the store', () => {
  it('adds a clock and statements about it', () => {
    const { state } = caseWithClock();
    expect(state().network.clocks).toEqual([{ id: 'c1', name: 'Camera' }]);
    expect(state().network.statements.map((s) => s.description)).toEqual([
      'Camera is 8 min to 12 min fast',
      'The camera showed quarter past nine',
      'Camera showed Day 1 21:20 for Van',
    ]);
    expect(door(state())).toEqual([1262, 1267]);
  });

  it('refuses a blank, repeated or excess clock and a statement about no clock', () => {
    const { state } = caseWithClock();
    expect(state().addClock('  ')).toMatch(/name/);
    expect(state().addClock('camera')).toMatch(/already a clock/);
    expect(state().addClock('Door')).toBeNull();
    expect(state().addStatement(offset('c9', 1, 2), '')).toBe('Choose the clock first.');
    expect(state().network.statements).toHaveLength(3);
    for (let i = state().network.clocks.length; i < LIMITS.clocks; i++) expect(state().addClock(`Clock ${i}`)).toBeNull();
    expect(state().addClock('One more')).toMatch(/limit/);
  });

  it('renames a clock in generated wording only, keeping ids and times', () => {
    const { state } = caseWithClock();
    const before = state().network;
    expect(state().renameClock('c1', 'Door camera')).toBeNull();
    expect(state().network.statements.map((s) => s.description)).toEqual([
      'Door camera is 8 min to 12 min fast',
      'The camera showed quarter past nine',
      'Door camera showed Day 1 21:20 for Van',
    ]);
    expect(state().network.statements.map((s) => s.relation)).toEqual(before.statements.map((s) => s.relation));
    expect(door(state())).toEqual([1262, 1267]);
    state().undo();
    expect(state().network).toBe(before);
  });

  it('keeps generated wording right when an event is renamed', () => {
    const { state } = caseWithClock();
    state().renameEvent('e2', 'Lorry');
    expect(state().network.statements[2]!.description).toBe('Camera showed Day 1 21:20 for Lorry');
  });

  it('removes an event with its readings and keeps the clock', () => {
    const { state } = caseWithClock();
    state().removeEvent('e1');
    expect(state().network.clocks).toHaveLength(1);
    expect(state().network.statements.map((s) => s.id)).toEqual(['s1', 's3']);
  });

  it('deletes a clock with everything said about it in one step', () => {
    const { state } = caseWithClock();
    state().addStatement({ kind: 'at', event: 'e2', time: 1270 }, '');
    const before = state().network;
    state().removeClock('c1');
    expect(state().network.clocks).toEqual([]);
    expect(state().network.statements.map((s) => s.id)).toEqual(['s4']);
    expect(door(state())).toBe('unanchored');
    state().undo();
    expect(state().network).toBe(before);
  });

  it('never gives a deleted clock’s id to a new one while undo can bring it back', () => {
    const { state } = caseWithClock();
    state().removeClock('c1');
    state().addClock('Server');
    expect(state().network.clocks).toEqual([{ id: 'c2', name: 'Server' }]);
  });

  it('disables, deletes and edits clock statements', () => {
    const { state } = caseWithClock();
    state().setEnabled('s1', false);
    expect(door(state())).toBe('unanchored');
    state().undo();
    state().updateStatement('s1', offset('c1', 10, 10), '');
    expect(door(state())).toEqual([1264, 1265]);
    state().removeStatement('s1');
    expect(door(state())).toBe('unanchored');
  });

  it('isolates a bad calibration and recovers on undo', () => {
    const { state } = caseWithClock();
    state().addStatement(calibration('c1', 700, 730, 731), '');
    expect(state().solution.clashes.map((c) => c.clockId)).toEqual(['c1']);
    expect(door(state())).toBe('unanchored');
    expect(state().network.statements).toHaveLength(4);
    state().undo();
    expect(state().solution.clashes).toEqual([]);
    expect(door(state())).toEqual([1262, 1267]);
  });

  it('is there again after a reload', () => {
    const { storage, state } = caseWithClock();
    const again = createAppStore(memory(storage.data));
    expect(again.getState().network).toEqual(state().network);
    expect(again.getState().solution.distances).toEqual(state().solution.distances);
    expect(again.getState().warning).toBeNull();
  });
});

const eventId = (s: AppState, n: number) => s.network.events[n % (s.network.events.length || 1)]?.id ?? 'none';
const clockId = (s: AppState, n: number) => s.network.clocks[n % (s.network.clocks.length || 1)]?.id ?? 'none';
const statementId = (s: AppState, n: number) => s.network.statements[n % (s.network.statements.length || 1)]?.id ?? 'none';

const commands: ((s: () => AppState, pick: number, other: number) => void)[] = [
  (s, pick) => s().addClock(`C${pick}`),
  (s, pick, other) => s().renameClock(clockId(s(), pick), `K${other % 30}`),
  (s, pick) => s().removeClock(clockId(s(), pick)),
  (s, pick, other) => s().addStatement(reading(clockId(s(), pick), eventId(s(), other), 1270 + (other % 30)), ''),
  (s, pick, other) => s().addStatement(offset(clockId(s(), pick), (other % 15) - 7, (other % 15) - 3), ''),
  (s, pick, other) => s().addStatement(calibration(clockId(s(), pick), 700, 700 - (other % 9), 704 - (other % 9)), ''),
  (s, pick, other) => s().updateStatement(statementId(s(), pick), offset(clockId(s(), other), other % 5, other % 5), ''),
  (s, pick, other) => s().setEnabled(statementId(s(), pick), other % 2 === 0),
  (s, pick) => s().removeStatement(statementId(s(), pick)),
  (s, pick) => s().removeEvent(eventId(s(), pick)),
];

describe('random sessions with clocks', () => {
  it('can be undone to the start and redone to the end, saved and solved correctly at every step', async () => {
    const actions = fc.array(fc.tuple(fc.nat(commands.length - 1), fc.nat(1000), fc.nat(1000)), { maxLength: 30 });
    let clashes = 0;
    await fc.assert(
      fc.property(actions, (list) => {
        const { state, storage } = caseWithClock();
        const start = state().history.past.length;
        const seen = [state().network];
        for (const [command, pick, other] of list) {
          const before = state().network;
          commands[command]!(state, pick, other);
          if (state().network !== before) seen.push(state().network);
          clashes += state().solution.clashes.length;
        }
        const check = (expected: Network) => {
          expect(state().network).toBe(expected);
          const fresh = solve(expected);
          expect(state().solution.clashes).toEqual(fresh.clashes);
          expect(state().solution.distances).toEqual(fresh.distances);
          expect(parseJson(storage.data[KEY]!)).toEqual({ ok: true, network: expected });
        };
        for (let i = seen.length - 2; i >= 0; i--) {
          state().undo();
          check(seen[i]!);
        }
        expect(state().history.past).toHaveLength(start);
        for (let i = 1; i < seen.length; i++) {
          state().redo();
          check(seen[i]!);
        }
      }),
      { numRuns: 200 },
    );
    expect(clashes).toBeGreaterThan(50);
  });
});

describe('saved files', () => {
  const { state } = caseWithClock();
  state().addStatement(calibration('c1', 717, 720, 722), '');
  const network = state().network;
  const file = JSON.parse(serialise(network));
  const read = (change: object) => parseNetwork({ ...file, ...change });

  it('writes version 2 when there is a clock', () => {
    expect(Object.keys(file)).toEqual(['format', 'version', 'events', 'clocks', 'statements']);
    expect(file).toMatchObject({ format: 'whenabouts', version: 2, clocks: [{ id: 'c1', name: 'Camera' }] });
    expect(file.statements.map((s: { relation: object }) => s.relation)).toEqual([
      { kind: 'offset', clock: 'c1', min: 8, max: 12 },
      { kind: 'reading', event: 'e1', clock: 'c1', shown: 1274, early: 0, late: 1 },
      { kind: 'reading', event: 'e2', clock: 'c1', shown: 1280, early: 0, late: 1 },
      { kind: 'calibration', clock: 'c1', shown: 717, early: 0, late: 1, min: 720, max: 722 },
    ]);
  });

  it('writes version 1 again once the last clock is gone', () => {
    const { state } = caseWithClock();
    state().removeClock('c1');
    const saved = JSON.parse(serialise(state().network));
    expect(Object.keys(saved)).toEqual(['format', 'version', 'events', 'statements']);
    expect(saved.version).toBe(1);
  });

  it('reads back what it wrote, ids included', () => {
    expect(parseJson(serialise(network))).toEqual({ ok: true, network });
  });

  it.each([
    ['clocks in a version 1 file', { version: 1 }],
    ['clock statements in a version 1 file', { version: 1, clocks: undefined }],
    ['a statement about a missing clock', { clocks: [] }],
    ['two clocks with one id', { clocks: [file.clocks[0], file.clocks[0]] }],
    ['a clock with no name', { clocks: [{ id: 'c1', name: ' ' }] }],
    ['too many clocks', { clocks: Array.from({ length: LIMITS.clocks + 1 }, (_, i) => ({ id: `c${i}`, name: `C${i}` })) }],
    ['a later version', { version: 5 }],
  ])('rejects %s', (_, change) => {
    expect(read(change).ok).toBe(false);
  });

  it.each([
    { kind: 'offset', clock: 'c1', min: null, max: null },
    { kind: 'offset', clock: 'c1', min: 5, max: 4 },
    { kind: 'offset', clock: 'c1', min: 0.5, max: 1 },
    { kind: 'reading', event: 'e1', clock: 'c1', shown: 1, early: -1, late: 1 },
    { kind: 'reading', event: 'e9', clock: 'c1', shown: 1, early: 0, late: 1 },
    { kind: 'calibration', clock: 'c1', shown: 1, early: 0, late: 1, min: 5, max: 4 },
  ])('rejects the relation %j', (relation) => {
    expect(read({ statements: [{ ...file.statements[0], relation }] }).ok).toBe(false);
  });

  it('keeps a clock nobody has used', () => {
    const lone = { events: [], clocks: [{ id: 'c1', name: 'Camera' }], statements: [] };
    expect(parseJson(serialise(lone))).toEqual({ ok: true, network: lone });
    expect(solve(lone).graph.nodes).toContain(clockNode('c1'));
    expect(solve(lone).graph.edges.filter((e) => relationClock(network.statements[0]!.relation) === e.statementId)).toEqual([]);
  });
});
