import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { absoluteWindow, relativeWindow, solve, type Relation } from '../src/engine';
import { commitDrag, startDrag } from '../src/interaction/drag';
import { draftFrom, emptyDraft, relationFrom } from '../src/interaction/statementDraft';
import { createAppStore } from '../src/state/store';
import { at, between, difference, memory, network } from './helpers';

/** A at 10:00, B 10–20 after A, C 5–15 after B. */
function chainStore() {
  const store = createAppStore(memory());
  store
    .getState()
    .replaceNetwork(network(['A', 'B', 'C'], [at('A', 600), between('A', 'B', 10, 20), between('B', 'C', 5, 15)]));
  const state = () => store.getState();
  const window = (id: string) => {
    const w = absoluteWindow(state().solution, id);
    return w.status === 'absolute' ? [w.bounds.min, w.bounds.max] : w.status;
  };
  const statement = (id: string) => state().network.statements.find((s) => s.id === id)!;
  return { store, state, window, statement };
}

describe('editing each statement type', () => {
  const cases: [string, Relation, (number | null)[]][] = [
    ['before', { kind: 'before', first: 'A', second: 'B' }, [601, null]],
    ['after', { kind: 'after', subject: 'B', reference: 'A' }, [601, null]],
    ['exactly', { kind: 'exactly', reference: 'A', target: 'B', minutes: 7 }, [607, 607]],
    ['between', between('A', 'B', 30, 40), [630, 640]],
    ['at least only', difference('A', 'B', 3, null), [603, null]],
    ['at most only', difference('A', 'B', null, -3), [null, 597]],
    ['both ends, negative', difference('A', 'B', -8, -2), [592, 598]],
  ];

  for (const [label, relation, expected] of cases) {
    it(`recalculates after changing to "${label}"`, () => {
      const { state, window } = chainStore();
      expect(state().updateStatement('s2', relation, '')).toBeNull();
      expect(window('B')).toEqual(expected);
    });
  }

  it('edits a clock time', () => {
    const { state, window } = chainStore();
    state().updateStatement('s1', at('A', 700), '');
    expect(window('C')).toEqual([715, 735]);
  });

  it('edits each end of an interval on its own', () => {
    const { state, window } = chainStore();
    state().updateStatement('s2', between('A', 'B', 12, 20), '');
    expect(window('B')).toEqual([612, 620]);
    state().updateStatement('s2', between('A', 'B', 12, 14), '');
    expect(window('B')).toEqual([612, 614]);
  });

  it('moves a statement to different events', () => {
    const { state, window } = chainStore();
    state().updateStatement('s3', between('A', 'C', 1, 2), '');
    expect(window('C')).toEqual([601, 602]);
    expect(window('B')).toEqual([610, 620]);
  });
});

describe('invalid edits', () => {
  const invalid: [string, Relation, RegExp][] = [
    ['reversed interval', between('A', 'B', 20, 10), /minimum/],
    ['the same event twice', between('A', 'A', 1, 2), /two different/],
    ['a missing event', between('A', 'Z', 1, 2), /events/],
    ['no limit at all', difference('A', 'B', null, null), /at least one/],
    ['a fraction', between('A', 'B', 1.5, 2), /whole/],
    ['an unreadable time', at('A', NaN), /whole/],
  ];

  for (const [label, relation, message] of invalid) {
    it(`keeps the previous state for ${label}`, () => {
      const { state } = chainStore();
      const { network: before, solution, history, revision } = state();
      expect(state().updateStatement('s2', relation, 'changed words')).toMatch(message);
      expect(state().network).toBe(before);
      expect(state().solution).toBe(solution);
      expect(state().history).toBe(history);
      expect(state().revision).toBe(revision);
    });
  }

  it('reports an edit to a statement that is gone', () => {
    expect(chainStore().state().updateStatement('s9', between('A', 'B', 1, 2), '')).toMatch(/no longer exists/);
  });
});

describe('contradictions from edits', () => {
  it('shows the contradiction and undo restores the windows', () => {
    const { state, window } = chainStore();
    state().addStatement(between('A', 'C', 0, 40), 'C within 40');
    expect(state().updateStatement('s4', between('A', 'C', 0, 10), '')).toBeNull();
    expect(state().solution.consistent).toBe(false);
    expect(state().solution.components.flatMap((c) => c.conflict?.statementIds ?? []).sort()).toEqual(['s2', 's3', 's4']);
    expect(window('B')).toBe('conflicted');
    state().undo();
    expect(state().solution.consistent).toBe(true);
    expect(window('B')).toEqual([610, 620]);
    state().redo();
    expect(state().solution.consistent).toBe(false);
  });

  it('can be repaired by a further edit', () => {
    const { state, window } = chainStore();
    state().updateStatement('s3', at('B', 900), '');
    expect(state().solution.consistent).toBe(false);
    state().updateStatement('s3', at('B', 615), '');
    expect(window('B')).toEqual([615, 615]);
  });
});

describe('wording', () => {
  it('follows the relation when the application wrote it', () => {
    const { state, statement } = chainStore();
    state().addStatement({ kind: 'before', first: 'A', second: 'C' }, '');
    expect(statement('s4').description).toBe('A is before C');
    state().updateStatement('s4', { kind: 'before', first: 'B', second: 'C' }, 'A is before C');
    expect(statement('s4').description).toBe('B is before C');
  });

  it('is left alone when the user wrote it', () => {
    const { state, statement } = chainStore();
    state().addStatement({ kind: 'before', first: 'A', second: 'C' }, 'Ossie said so');
    state().updateStatement('s4', { kind: 'before', first: 'B', second: 'C' }, 'Ossie said so');
    expect(statement('s4').description).toBe('Ossie said so');
  });

  it('can be edited without touching the relation, and blank means generate it', () => {
    const { state, statement } = chainStore();
    state().updateStatement('s2', statement('s2').relation, 'Juno saw it');
    expect(statement('s2').description).toBe('Juno saw it');
    state().updateStatement('s2', statement('s2').relation, '   ');
    expect(statement('s2').description).toBe('B is 10 min to 20 min after A');
  });

  it('records nothing when nothing changed', () => {
    const { state, statement } = chainStore();
    const { history } = state();
    state().updateStatement('s2', { ...statement('s2').relation }, statement('s2').description);
    state().setEnabled('s2', true);
    expect(state().history).toBe(history);
  });

  it('keeps a disabled statement disabled', () => {
    const { state, statement } = chainStore();
    state().setEnabled('s2', false);
    state().updateStatement('s2', between('A', 'B', 1, 2), '');
    expect(statement('s2').enabled).toBe(false);
  });
});

describe('editing a drag assumption', () => {
  it('makes it the user’s own, so a later drag does not replace it', () => {
    const { state, statement } = chainStore();
    const start = startDrag(state().network, 'B', { kind: 'absolute' });
    if (!start.ok) throw new Error(start.reason);
    state().replaceNetwork(commitDrag(state().network, start.session, 612)!);
    state().updateStatement('s4', at('B', 613), statement('s4').description);
    expect(statement('s4')).toMatchObject({ origin: 'user', description: 'B is at Day 1 10:13' });

    const again = startDrag(state().network, 'B', { kind: 'absolute' });
    if (!again.ok) throw new Error(again.reason);
    expect(again.session.replaced).toEqual([]);
    expect(again.session.allowed).toEqual({ min: 613, max: 613 });
  });
});

describe('relative statements stay relative', () => {
  it('gives no clock time after editing an unanchored network', () => {
    const store = createAppStore(memory());
    store.getState().replaceNetwork(network(['A', 'B'], [between('A', 'B', 1, 5)]));
    store.getState().updateStatement('s1', between('A', 'B', 2, 9), '');
    expect(absoluteWindow(store.getState().solution, 'B')).toEqual({ status: 'unanchored' });
    expect(relativeWindow(store.getState().solution, 'A', 'B')).toEqual({ status: 'related', bounds: { min: 2, max: 9 } });
  });
});

const events = fc.constantFrom('A', 'B', 'C');
const minutes = fc.integer({ min: 0, max: 5000 });
const anyRelation: fc.Arbitrary<Relation> = fc
  .oneof(
    fc.record({ kind: fc.constant('before' as const), first: events, second: events }),
    fc.record({ kind: fc.constant('after' as const), subject: events, reference: events }),
    fc.record({ kind: fc.constant('exactly' as const), reference: events, target: events, minutes }),
    fc.record({ kind: fc.constant('between' as const), reference: events, target: events, min: minutes, max: minutes }),
    fc.record({
      kind: fc.constant('difference' as const),
      reference: events,
      target: events,
      min: fc.option(fc.integer({ min: -900, max: 900 })),
      max: fc.option(fc.integer({ min: -900, max: 900 })),
    }),
    // Day 0 is the earliest day the form accepts.
    fc.record({ kind: fc.constant('at' as const), event: events, time: fc.integer({ min: -1440, max: 30_000 }) }),
  )
  .map((r) => r as Relation);

describe('form fields', () => {
  it('round-trips every relation, so opening and saving changes nothing', async () => {
    await fc.assert(
      fc.property(anyRelation, (relation) => {
        expect(relationFrom(draftFrom(relation))).toEqual(relation);
      }),
      { numRuns: 500 },
    );
  });

  it('reads blank boxes as missing and junk as invalid', () => {
    const base = { ...emptyDraft, a: 'A', b: 'B' };
    expect(relationFrom({ ...base, kind: 'difference', x: '', y: '4' })).toEqual(difference('A', 'B', null, 4));
    expect(relationFrom(base)).toMatchObject({ min: NaN, max: NaN });
    expect(relationFrom({ ...base, kind: 'at', clock: '25:00' })).toMatchObject({ time: NaN });
  });

  it('keeps the generated wording for negative and one-sided limits readable', () => {
    const { state } = chainStore();
    state().addStatement(difference('A', 'B', -5, 30), '');
    state().addStatement(difference('A', 'B', null, 30), '');
    expect(state().network.statements.slice(-2).map((s) => s.description)).toEqual([
      'B is between 5 min before and 30 min after A',
      'B is no more than 30 min after A',
    ]);
    expect(solve(state().network).consistent).toBe(true);
  });
});
