import { describe, expect, it } from 'vitest';
import { absoluteWindow, type ResetId } from '../src/engine';
import { consequences, factStatements, needingSide, removeReset, suggestedSides, type ResetPlan } from '../src/interaction/resets';
import { LIMITS, parseJson, serialise } from '../src/persistence/schema';
import { KEY } from '../src/persistence/storage';
import { createAppStore, STALE } from '../src/state/store';

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const at = (day: number, hours: number, minutes: number) => (day - 1) * 1440 + hours * 60 + minutes;

type Store = ReturnType<typeof createAppStore>;
const state = (store: Store) => store.getState();
const text = (store: Store) => serialise(state(store).network);
const window = (store: Store, event: string) => absoluteWindow(state(store).solution, event);
const said = (store: Store, id: string) => state(store).network.statements.find((s) => s.id === id)!;
const resets = (store: Store) => state(store).network.clocks[0]!.resets ?? [];

/** A camera checked on the first morning, which saw a door (e1), a van (e2) and a gate (e3). */
function camera(storage = memory()) {
  const store = createAppStore(storage);
  const s = state(store);
  for (const name of ['Door', 'Van', 'Gate']) s.addEvent(name);
  s.addClock('Camera');
  s.addStatement({ kind: 'calibration', clock: 'c1', shown: at(1, 9, 8), early: 0, late: 1, min: at(1, 9, 0), max: at(1, 9, 0) }, '');
  s.addStatement({ kind: 'reading', event: 'e1', clock: 'c1', shown: at(3, 12, 0), early: 0, late: 1 }, '');
  s.addStatement({ kind: 'reading', event: 'e2', clock: 'c1', shown: at(3, 14, 0), early: 0, late: 1 }, '');
  s.addStatement({ kind: 'reading', event: 'e3', clock: 'c1', shown: at(6, 10, 0), early: 0, late: 1 }, 'the gate, as I noted it');
  return { store, storage };
}

const plan = (changes: Partial<ResetPlan> = {}): ResetPlan => ({
  position: 0,
  when: { min: at(3, 9, 0), max: at(3, 17, 0) },
  showed: null,
  setTo: null,
  within: 1,
  reason: 'Noticed it was fast',
  drift: null,
  placements: { s1: 'before', s2: 'before', s3: 'after', s4: 'after' },
  ...changes,
});

const putRight = (changes?: Partial<ResetPlan>) => {
  const made = camera();
  const before = text(made.store);
  expect(state(made.store).addReset('c1', { name: 'Camera put right' }, plan(changes))).toBeNull();
  return { ...made, before };
};

describe('adding a reset', () => {
  it('keeps every id, moves only what the plan says, and is one step to undo and redo', () => {
    const { store, before } = putRight();
    const after = text(store);
    expect(state(store).lastChange!.label).toBe('reset “Camera” at “Camera put right”');
    expect(state(store).network.events.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4']);
    expect(resets(store)).toEqual([{ id: 'r1', event: 'e4', reason: 'Noticed it was fast' }]);
    expect(state(store).network.statements.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6']);
    expect(said(store, 's2').relation).not.toHaveProperty('epoch');
    expect(said(store, 's3').relation).toMatchObject({ epoch: 'r1', shown: at(3, 14, 0) });
    expect(said(store, 's5').relation).toEqual({ kind: 'within', event: 'e4', min: at(3, 9, 0), max: at(3, 17, 0) });
    expect(said(store, 's6').relation).toEqual({ kind: 'offset', clock: 'c1', min: -1, max: 1, at: 'start', epoch: 'r1' });
    // Wording the application wrote follows the part; the user's own words stay.
    expect(said(store, 's3').description).toMatch(/^Camera after “Camera put right” showed/);
    expect(said(store, 's2').description).toMatch(/^Camera before “Camera put right” showed/);
    expect(said(store, 's4').description).toBe('the gate, as I noted it');
    expect(window(store, 'e1')).toMatchObject({ bounds: { min: at(3, 11, 51), max: at(3, 11, 53) } });
    expect(window(store, 'e2')).toMatchObject({ bounds: { min: at(3, 13, 59), max: at(3, 14, 2) } });

    state(store).undo();
    expect(text(store)).toBe(before);
    state(store).redo();
    expect(text(store)).toBe(after);
  });

  it('leaves a statement unplaced unless told its side, and places it later', () => {
    const { store } = putRight({ placements: { s1: 'before', s2: 'before', s3: 'after' } });
    expect(said(store, 's4').relation).toMatchObject({ epoch: null });
    expect(window(store, 'e3').status).toBe('unanchored');
    expect(state(store).placeStatement('s4', 'r1')).toBeNull();
    expect(window(store, 'e3').status).toBe('absolute');
    expect(said(store, 's4').description).toBe('the gate, as I noted it');
    state(store).undo();
    expect(said(store, 's4').relation).toMatchObject({ epoch: null });
    expect(state(store).placeStatement('s4', 'r9' as ResetId)).toMatch(/not one of this clock/);
  });

  it('suggests a side only where other evidence leaves no doubt', () => {
    const { store } = camera();
    const s = state(store);
    const when = { min: at(3, 9, 0), max: at(3, 17, 0) };
    const sides = () => suggestedSides(state(store).network, 'c1', 0, when);
    // The check was made at a stated time. Nothing else is known without the camera.
    expect(sides()).toEqual({ s1: 'before', s2: 'unsure', s3: 'unsure', s4: 'unsure' });
    s.addStatement({ kind: 'at', event: 'e1', time: at(2, 8, 0) }, '');
    s.addStatement({ kind: 'at', event: 'e3', time: at(6, 10, 0) }, '');
    s.addStatement({ kind: 'at', event: 'e2', time: at(3, 12, 0) }, '');
    expect(sides()).toEqual({ s1: 'before', s2: 'before', s3: 'unsure', s4: 'after' });
    expect(suggestedSides(state(store).network, 'c1', 0, null)).toEqual({ s1: 'unsure', s2: 'unsure', s3: 'unsure', s4: 'unsure' });
  });

  it('splits a later part without disturbing what belongs to the resets around it', () => {
    const { store } = putRight({ setTo: at(3, 12, 0), showed: at(3, 12, 9) });
    const s = state(store);
    s.addEvent('Restarted');
    s.addStatement({ kind: 'reading', event: 'e5', clock: 'c1', shown: at(7, 0, 0), early: 0, late: 1, epoch: 'r1' }, '');
    const stays = { s3: 'before', s4: 'before', s9: 'before' } as const;
    expect(state(store).addReset('c1', { id: 'e5' }, plan({ position: 1, when: null, within: null, placements: stays }))).toBeNull();
    const endError = { kind: 'offset', clock: 'c1', min: 2, max: 2, at: 'end', epoch: 'r1' } as const;
    state(store).addStatement(endError, '');
    const ids = state(store).network.statements.map((x) => x.id);
    // A reset between the two: what stands at the second moves along, what stands at the first stays.
    expect(needingSide(state(store).network, 'c1', 1).map((x) => x.id)).toEqual(['s3', 's4']);
    expect(state(store).addReset('c1', { name: 'Between' }, plan({ position: 1, when: null, within: null, placements: { s3: 'before', s4: 'after' } }))).toBeNull();
    const [, middle, last] = resets(store);
    expect(state(store).network.statements.map((x) => x.id)).toEqual(ids);
    expect(resets(store).map((r) => r.id)).toEqual(['r1', middle!.id, last!.id]);
    expect(factStatements(state(store).network, 'c1', 'r1', 'setTo')).toHaveLength(1);
    expect(said(store, 's3').relation).toMatchObject({ epoch: 'r1' });
    expect(said(store, 's4').relation).toMatchObject({ epoch: middle!.id });
    expect(factStatements(state(store).network, 'c1', last!.id, 'showed').map((x) => x.relation)).toEqual([
      expect.objectContaining({ event: 'e5', epoch: middle!.id }),
    ]);
    const moved = state(store).network.statements.find((x) => x.relation.kind === 'offset' && x.relation.at === 'end')!;
    expect(moved.relation).toMatchObject({ epoch: middle!.id });
  });

  it('refuses what cannot be saved and changes nothing', () => {
    const { store } = putRight();
    const unchanged = text(store);
    const { revision } = state(store);
    const add = (event: Parameters<ReturnType<typeof state>['addReset']>[1], changes: Partial<ResetPlan> = {}) =>
      state(store).addReset('c1', event, plan({ position: 1, placements: {}, ...changes }));
    expect(add({ id: 'e4' })).toMatch(/already reset at that event/);
    expect(add({ id: 'e9' })).toBe('Choose the event.');
    expect(add({ name: 'door' })).toMatch(/already an event/);
    expect(add({ name: ' ' })).toMatch(/name/);
    expect(add({ name: 'X' }, { position: 3 })).toMatch(/which part/);
    expect(add({ name: 'X' }, { within: -1 })).toMatch(/0 or more/);
    expect(add({ name: 'X' }, { when: { min: 5, max: 4 } })).toMatch(/cannot end before/);
    expect(add({ name: 'X' }, { setTo: 1.5 })).toMatch(/whole minutes/);
    expect(add({ name: 'X' }, { drift: { seconds: 0, per: 'day' } })).toMatch(/1 or more/);
    expect(add({ name: 'X' }, { reason: 'x'.repeat(301) })).toMatch(/300 characters/);
    expect(state(store).addReset('c9', { name: 'X' }, plan())).toMatch(/no longer exists/);
    expect(text(store)).toBe(unchanged);
    expect(state(store).revision).toBe(revision);
  });

  it('will not delete the event a reset happened at', () => {
    const { store } = putRight();
    const unchanged = text(store);
    expect(state(store).removeEvent('e4')).toMatch(/Remove that reset first/);
    expect(text(store)).toBe(unchanged);
    expect(state(store).removeEvent('e3')).toBeNull();
  });
});

describe('what is too large to solve promptly', () => {
  const check = (i: number) =>
    ({ kind: 'calibration', clock: 'c1', shown: at(1, 9, i % 60), early: 0, late: 1, min: at(1, 9, 0), max: at(1, 10, 0) }) as const;

  it('refuses a check, or a reset, that would give reset clocks more than the limit', () => {
    const { store } = putRight();
    // One check is there already.
    for (let i = 1; i < LIMITS.resetChecks; i++) expect(state(store).addStatement({ ...check(i), epoch: 'r1' }, '')).toBeNull();
    const full = text(store);
    expect(state(store).addStatement(check(0), '')).toMatch(/checks of clocks that were reset/);
    expect(state(store).updateStatement('s2', check(0), '')).toMatch(/checks of clocks that were reset/);
    expect(text(store)).toBe(full);
    expect(parseJson(full).ok).toBe(true);

    const over = JSON.parse(full);
    over.statements.push({ ...over.statements[0], id: 's999' });
    expect(parseJson(JSON.stringify(over))).toEqual({ ok: false, error: expect.stringMatching(/checks of clocks/) });

    const plain = camera();
    for (let i = 0; i < LIMITS.resetChecks; i++) state(plain.store).addStatement(check(i), '');
    const before = text(plain.store);
    expect(state(plain.store).addReset('c1', { id: 'e1' }, plan({ placements: {} }))).toMatch(/checks of clocks that were reset/);
    expect(text(plain.store)).toBe(before);
  });

  it('allows 100 resets in a case and no more', () => {
    const events = Array.from({ length: LIMITS.resets + 1 }, (_, i) => ({ id: `e${i}`, name: `e${i}` }));
    const file = (count: number) =>
      JSON.stringify({
        format: 'whenabouts',
        version: 4,
        events,
        clocks: [{ id: 'c1', name: 'Camera', resets: events.slice(0, count).map((e, i) => ({ id: `r${i}`, event: e.id })) }],
        statements: [],
      });
    expect(parseJson(file(LIMITS.resets)).ok).toBe(true);
    expect(parseJson(file(LIMITS.resets + 1))).toEqual({ ok: false, error: `Reset limit of ${LIMITS.resets} reached.` });
  });
});

describe('changing a reset', () => {
  it('edits the statement that says each thing, keeping its id', () => {
    const { store } = putRight();
    const before = text(store);
    expect(state(store).changeReset('c1', 'r1', { when: { min: at(3, 12, 0), max: at(3, 12, 0) }, within: 3 })).toBeNull();
    expect(said(store, 's5').relation).toEqual({ kind: 'at', event: 'e4', time: at(3, 12, 0) });
    expect(said(store, 's5').description).toBe('Camera put right is at Day 3 12:00');
    expect(said(store, 's6').relation).toMatchObject({ min: -3, max: 3 });
    expect(state(store).network.statements).toHaveLength(6);
    expect(state(store).lastChange!.label).toBe('edit the reset of “Camera” at “Camera put right”');
    state(store).undo();
    expect(text(store)).toBe(before);
  });

  it('adds what was not said and takes away what is cleared', () => {
    const { store } = putRight({ within: null, when: null, reason: '' });
    expect(state(store).network.statements).toHaveLength(4);
    expect(state(store).changeReset('c1', 'r1', { showed: at(3, 12, 9), setTo: at(3, 12, 0), reason: ' Radio pips ' })).toBeNull();
    expect(resets(store)[0]!.reason).toBe('Radio pips');
    expect(factStatements(state(store).network, 'c1', 'r1', 'showed')[0]!.relation).toMatchObject({ early: 0, late: 1 });
    expect(factStatements(state(store).network, 'c1', 'r1', 'setTo')[0]!.relation).toMatchObject({ early: 0, late: 0, epoch: 'r1' });
    expect(state(store).changeReset('c1', 'r1', { showed: null, reason: '' })).toBeNull();
    expect(factStatements(state(store).network, 'c1', 'r1', 'showed')).toEqual([]);
    expect(resets(store)[0]).not.toHaveProperty('reason');
  });

  it('leaves alone a thing that several statements say', () => {
    const { store } = putRight();
    state(store).addStatement({ kind: 'within', event: 'e4', min: at(3, 10, 0), max: null }, '');
    const unchanged = text(store);
    expect(state(store).changeReset('c1', 'r1', { when: null })).toBeNull();
    expect(text(store)).toBe(unchanged);
  });

  it('gives each part its own drift, and undoes it', () => {
    const { store } = putRight();
    const steady = window(store, 'e3');
    const before = text(store);
    expect(state(store).setDrift('c1', { seconds: 30, per: 'day' }, 'r1')).toBeNull();
    expect(state(store).lastChange!.label).toBe('let “Camera after “Camera put right”” drift up to 30 sec a day');
    expect(window(store, 'e3')).not.toEqual(steady);
    expect(state(store).network.clocks[0]).not.toHaveProperty('drift');
    expect(resets(store)[0]!.drift).toEqual({ seconds: 30, per: 'day' });
    state(store).undo();
    expect(text(store)).toBe(before);
    expect(state(store).setDrift('c1', { seconds: 30, per: 'day' }, 'r7')).toMatch(/reset no longer exists/);
  });
});

describe('removing a reset', () => {
  it('joins the parts, drops what described the reset, and comes back with undo', () => {
    const { store, before } = putRight({ setTo: at(3, 12, 0) });
    const withReset = text(store);
    const preview = removeReset(state(store).network, 'c1', 'r1');
    expect(preview.moved.map((s) => s.id)).toEqual(['s3', 's4']);
    expect(preview.removed.map((s) => s.relation.kind)).toEqual(['reading', 'offset']);
    // One clock again, the check now covers the van and the gate as well.
    expect(consequences(state(store).network, preview.network).events).toContain('e2');

    expect(state(store).removeReset('c1', 'r1')).toBeNull();
    expect(state(store).network.clocks).toEqual([{ id: 'c1', name: 'Camera' }]);
    expect(state(store).network.events.map((e) => e.id)).toContain('e4');
    expect(said(store, 's3').relation).not.toHaveProperty('epoch');
    expect(said(store, 's3').description).toMatch(/^Camera showed/);
    // The time of the reset is still a time of that event.
    expect(said(store, 's5').relation).toMatchObject({ kind: 'within' });
    state(store).undo();
    expect(text(store)).toBe(withReset);
    state(store).undo();
    expect(text(store)).toBe(before);
    state(store).redo();
    state(store).redo();
    expect(state(store).network.clocks[0]).not.toHaveProperty('resets');
  });

  it('writes an ordinary file again once nothing speaks of resets', () => {
    const { store, before } = putRight({ when: null, within: 0, placements: {} });
    state(store).removeReset('c1', 'r1');
    expect(said(store, 's1').relation).not.toHaveProperty('epoch');
    expect(JSON.parse(text(store)).version).toBe(2);
    expect(JSON.parse(before).version).toBe(2);
  });

  it('says so when joining the parts leaves them contradicting', () => {
    const { store } = putRight({ within: null });
    state(store).addStatement({ kind: 'offset', clock: 'c1', min: 20, max: 20, epoch: 'r1' }, '');
    expect(state(store).solution.clashes).toHaveLength(0);
    const network = state(store).network;
    expect(consequences(network, removeReset(network, 'c1', 'r1').network).contradicts).toBe(true);
    state(store).removeReset('c1', 'r1');
    expect(state(store).solution.clashes).toHaveLength(1);
    expect(state(store).network.statements.map((s) => s.id)).toContain('s6');
  });

  it('never hands a reset id out again while undo could bring it back', () => {
    const { store } = putRight();
    state(store).undo();
    expect(state(store).addReset('c1', { name: 'Other' }, plan())).toBeNull();
    state(store).removeReset('c1', resets(store)[0]!.id);
    expect(state(store).addReset('c1', { name: 'Third' }, plan())).toBeNull();
    // r2 is still within reach of undo.
    expect(resets(store)[0]!.id).toBe('r3');
  });
});

describe('two tabs and a reload', () => {
  it('reloads resets as they were saved', () => {
    const { store, storage } = putRight();
    const again = createAppStore(storage);
    expect(text(again)).toBe(text(store));
    expect(window(again, 'e1')).toEqual(window(store, 'e1'));
  });

  it('will not let a tab that is behind overwrite a reset', () => {
    const { store, storage } = camera();
    const other = createAppStore(storage);
    expect(state(store).addReset('c1', { name: 'Camera put right' }, plan())).toBeNull();
    const saved = storage.getItem(KEY);
    expect(state(other).addReset('c1', { name: 'Elsewhere' }, plan())).toBe(STALE);
    expect(state(other).changeReset('c1', 'r1', { reason: 'x' })).toBe(STALE);
    expect(state(other).removeReset('c1', 'r1')).toBe(STALE);
    expect(storage.getItem(KEY)).toBe(saved);
    state(other).loadNewer();
    expect(text(other)).toBe(saved);
    expect(state(other).removeReset('c1', 'r1')).toBeNull();
    expect(state(store).addEvent('Late')).toBe(STALE);
  });
});
