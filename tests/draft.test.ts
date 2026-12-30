import { describe, expect, it } from 'vitest';
import { normalForm, type Relation, type RelationKind } from '../src/engine';
import { draftErrors, draftFrom, emptyDraft, isClockKind, GROUPS, relationFrom, withKind, type Draft } from '../src/interaction/statementDraft';
import { SCENARIOS } from '../src/samples/scenarios';
import { createAppStore } from '../src/state/store';
import { memory } from './helpers';

const KINDS = GROUPS.flatMap((group) => group.kinds.map(([kind]) => kind));

const events = [
  { id: 'A', name: 'A' },
  { id: 'B', name: 'B' },
];
const filled = (changes: Partial<Draft>): Draft => ({ ...emptyDraft, a: 'A', b: 'B', x: '5', y: '10', ...changes });
const errorsFor = (changes: Partial<Draft>) => draftErrors(filled(changes), events);

describe('blank and invalid days', () => {
  it.each(['', '  ', '-1', '1.5', 'two', '1e2'])('rejects a day of %j', (day) => {
    expect(errorsFor({ kind: 'at', day }).day).toBe('Day must be a whole number, 0 or more.');
    expect(relationFrom(filled({ kind: 'at', day }))).toMatchObject({ time: NaN });
  });

  it('leaves the lantern sample untouched when an edit clears the day', () => {
    const store = createAppStore(memory());
    store.getState().replaceNetwork(SCENARIOS[0]!.network);
    const before = store.getState().network;
    const draft = { ...draftFrom(before.statements[0]!.relation), day: '' };

    expect(store.getState().updateStatement('s1', relationFrom(draft), '')).not.toBeNull();
    expect(store.getState().network).toBe(before);
    expect(store.getState().solution.distances).toEqual(createSolved(before));
  });
});

const createSolved = (network: (typeof SCENARIOS)[number]['network']) => {
  const store = createAppStore(memory());
  store.getState().replaceNetwork(network);
  return store.getState().solution.distances;
};

describe('field messages', () => {
  it('names each missing or clashing event', () => {
    expect(errorsFor({ a: '', b: '' })).toMatchObject({
      a: 'Choose the second event.',
      b: 'Choose the first event.',
    });
    expect(errorsFor({ b: 'A' })).toEqual({ b: 'The two events must be different.' });
    expect(errorsFor({ a: 'deleted' }).a).toBeDefined();
  });

  it('explains times and numbers where they are wrong', () => {
    for (const clock of ['', '6pm', '18.30', '24:00']) {
      expect(errorsFor({ kind: 'at', clock }).clock).toMatch(/HH:MM/);
    }
    expect(errorsFor({ x: 'ten' }).x).toBe('“At least” must be a whole number of minutes, 0 or more.');
    expect(errorsFor({ y: '' }).y).toMatch(/whole number/);
    expect(errorsFor({ x: '20' })).toEqual({ y: 'The minimum cannot be larger than the maximum.' });
    expect(errorsFor({ kind: 'difference', x: '', y: '' }).x).toMatch(/at least one/i);
    expect(errorsFor({ kind: 'difference', x: '--5' }).x).toMatch(/whole number/);
    expect(errorsFor({ kind: 'difference', x: '-10', y: '-5' })).toEqual({});
    expect(errorsFor({ kind: 'exactly', x: '-1' }).x).toBeDefined();
  });
});

/** Which event the saved relation puts first, or null if it does not say. */
function earlier(relation: Relation): string | null {
  const { reference, target, min, max } = normalForm(relation);
  if (min !== null && min >= 0) return reference;
  if (max !== null && max <= 0) return target;
  return null;
}

describe('changing the type of a statement', () => {
  const sources: [string, Relation][] = [
    ['before', { kind: 'before', first: 'A', second: 'B' }],
    ['after', { kind: 'after', subject: 'B', reference: 'A' }],
    ['exactly', { kind: 'exactly', reference: 'A', target: 'B', minutes: 5 }],
    ['between', { kind: 'between', reference: 'A', target: 'B', min: 1, max: 5 }],
    ['positive difference', { kind: 'difference', reference: 'A', target: 'B', min: 1, max: 5 }],
    ['negative difference', { kind: 'difference', reference: 'B', target: 'A', min: -5, max: -1 }],
  ];
  // Clock statements have one event at most, so they put nothing in order.
  const kinds = KINDS.filter((kind) => kind !== 'at' && kind !== 'within' && !isClockKind(kind));
  const fill = (draft: Draft): Draft => {
    if (draft.kind === 'before' || draft.kind === 'after' || draft.kind === 'at') return draft;
    return { ...draft, x: draft.x || '1', y: draft.y || '5' };
  };

  for (const [label, relation] of sources) {
    it.each(kinds)(`keeps A before B from ${label} to %s, directly and by way of "at"`, (kind) => {
      expect(earlier(relation)).toBe('A');
      for (const draft of [withKind(draftFrom(relation), kind), withKind(withKind(draftFrom(relation), 'at'), kind)]) {
        const next = relationFrom(fill(draft));
        expect(draftErrors(fill(draft), events)).toEqual({});
        expect(earlier(next)).toBe('A');
      }
    });
  }

  it('does not turn round after any sequence of changes', () => {
    const all = KINDS;
    for (const [, relation] of sources) {
      for (const first of all) {
        for (const second of all) {
          for (const third of kinds) {
            let draft = draftFrom(relation);
            for (const kind of [first, second, third] as RelationKind[]) draft = fill(withKind(draft, kind));
            expect(earlier(relationFrom(draft))).toBe('A');
          }
        }
      }
    }
  });
});
