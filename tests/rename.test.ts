import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { boundChain, describeRelation, explainConflict, ORIGIN, solve, stepSentence, type Network, type Relation } from '../src/engine';
import { commitDrag, startDrag, type DragMode } from '../src/interaction/drag';
import { dragWording, isGenerated, mentions, namesIn, renameIn } from '../src/interaction/wording';
import { LIMITS, parseJson, serialise } from '../src/persistence/schema';
import { KEY } from '../src/persistence/storage';
import { SCENARIOS } from '../src/samples/scenarios';
import { createAppStore, STALE } from '../src/state/store';
import { arbitraryNetwork, at, between, difference, memory, network } from './helpers';

const lantern = SCENARIOS[0]!.network;

function open(start: Network = lantern, storage = memory()) {
  const store = createAppStore(storage);
  store.getState().replaceNetwork(start);
  return { storage, state: () => store.getState() };
}

const nameOf = (n: Network, id: string) => n.events.find((e) => e.id === id)!.name;
const said = (n: Network, id: string) => n.statements.find((s) => s.id === id)!.description;
const reading = (n: Network, relation: Relation) => describeRelation(relation, namesIn(n));

describe('renaming an event', () => {
  it('changes the name and nothing about ids, order, relations or times', () => {
    const { state } = open();
    const before = state().network;
    const solved = state().solution;
    expect(state().renameEvent('e4', '  Grand finale  ')).toBeNull();

    const after = state().network;
    expect(after.events.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4']);
    expect(nameOf(after, 'e4')).toBe('Grand finale');
    after.events.slice(0, 3).forEach((e, i) => expect(e).toBe(before.events[i]));
    after.statements.forEach((s, i) => {
      const old = before.statements[i]!;
      expect(s.relation).toBe(old.relation);
      expect([s.id, s.enabled, s.origin]).toEqual([old.id, old.enabled, old.origin]);
    });
    expect(state().solution).toBe(solved);
    expect(state().solution.distances).toEqual(solve(after).distances);
    expect(state().history.past.at(-1)!.label).toBe('rename “Fireworks” to “Grand finale”');
  });

  const refused: [string, string, RegExp][] = [
    ['empty', '', /Give the event a name/],
    ['spaces only', '    ', /Give the event a name/],
    ['other white space only', '\t \u00a0\u3000\n', /Give the event a name/],
    ['a duplicate', 'Drums start', /already an event/],
    ['a duplicate in other case and padding', '  dRUMS START ', /already an event/],
    ['too long', 'x'.repeat(LIMITS.name + 1), /80 characters/],
  ];
  for (const [label, name, message] of refused) {
    it(`refuses a name that is ${label} and keeps the old one`, () => {
      const { state, storage } = open();
      const { network: before, history, revision } = state();
      const saved = storage.data[KEY];
      expect(state().renameEvent('e4', name)).toMatch(message);
      expect(state().network).toBe(before);
      expect(state().history).toBe(history);
      expect(state().revision).toBe(revision);
      expect(storage.data[KEY]).toBe(saved);
    });
  }

  it('allows a name of exactly the limit, and a change of case to its own name', () => {
    const { state } = open();
    expect(state().renameEvent('e4', 'x'.repeat(LIMITS.name))).toBeNull();
    expect(state().renameEvent('e1', 'GATES OPEN')).toBeNull();
    expect(nameOf(state().network, 'e1')).toBe('GATES OPEN');
  });

  it('records nothing when the name is unchanged', () => {
    const { state } = open();
    const { history, network: before } = state();
    expect(state().renameEvent('e4', ' Fireworks ')).toBeNull();
    expect(state().history).toBe(history);
    expect(state().network).toBe(before);
  });

  it('says so if the event has gone', () => {
    expect(open().state().renameEvent('e9', 'X')).toMatch(/no longer exists/);
  });

  it('lets one of two imported duplicates be told apart', () => {
    const { state } = open({ events: [{ id: 'a', name: 'Bell' }, { id: 'b', name: 'Bell' }], clocks: [], statements: [] });
    expect(state().renameEvent('a', 'Bell')).toBeNull();
    expect(state().renameEvent('b', 'Second bell')).toBeNull();
    expect(state().network.events.map((e) => e.name)).toEqual(['Bell', 'Second bell']);
  });

  it('frees the old name for another event', () => {
    const { state } = open();
    state().renameEvent('e4', 'Finale');
    expect(state().addEvent('Fireworks')).toBeNull();
    expect(state().renameEvent('e1', 'finale')).toMatch(/already an event/);
  });

  it('leaves the built-in samples as they were', () => {
    const before = structuredClone(SCENARIOS);
    for (const scenario of SCENARIOS) {
      const { state } = open(scenario.network);
      for (const event of scenario.network.events) state().renameEvent(event.id, `New ${event.id}`);
    }
    expect(SCENARIOS).toEqual(before);
  });
});

const KINDS: [string, Relation][] = [
  ['before', { kind: 'before', first: 'A', second: 'B' }],
  ['after', { kind: 'after', subject: 'B', reference: 'A' }],
  ['exactly', { kind: 'exactly', reference: 'A', target: 'B', minutes: 7 }],
  ['between', between('A', 'B', 3, 9)],
  ['at least', difference('A', 'B', 3, null)],
  ['at most, earlier', difference('A', 'B', null, -3)],
  ['both ends', difference('A', 'B', -8, -2)],
  ['one value', difference('A', 'B', 5, 5)],
  ['at', at('B', 600)],
];

describe('wording after a rename', () => {
  for (const [label, relation] of KINDS) {
    it(`rewrites a generated "${label}" description`, () => {
      const { state } = open(network(['A', 'B'], []));
      state().addStatement(relation, '');
      state().renameEvent('B', 'Bell');
      expect(said(state().network, 's1')).toBe(reading(state().network, relation));
      expect(said(state().network, 's1')).toContain('Bell');
      expect(state().network.statements[0]!.typed).toBeUndefined();
    });
  }

  it('keeps typed wording exactly, even when it names the old event', () => {
    const { state } = open(network(['A', 'B'], []));
    const words = '  A was done — before B, I think!  ';
    state().addStatement(between('A', 'B', 1, 2), words);
    state().renameEvent('A', 'Alpha');
    state().renameEvent('B', 'Beta');
    expect(said(state().network, 's1')).toBe(words.trim());
  });

  it('keeps typed wording that happens to match the generated text', () => {
    const { state } = open(network(['A', 'B'], []));
    state().addStatement({ kind: 'before', first: 'A', second: 'B' }, 'A is before B');
    state().renameEvent('A', 'Alpha');
    expect(said(state().network, 's1')).toBe('A is before B');
    const read = parseJson(serialise(state().network));
    expect(read.ok && read.network).toEqual(state().network);
  });

  it('keeps the wording of every sample statement', () => {
    for (const scenario of SCENARIOS) {
      const { state } = open(scenario.network);
      for (const event of scenario.network.events) state().renameEvent(event.id, `New ${event.id}`);
      expect(state().network.statements.map((s) => s.description)).toEqual(scenario.network.statements.map((s) => s.description));
    }
  });

  it('rewrites generated wording in files saved before wording was marked, disabled or not', () => {
    const start = network(['A', 'B'], [between('A', 'B', 1, 2)]);
    const old = { ...start.statements[0]!, description: 'B is 1 min to 2 min after A', enabled: false };
    const { state } = open({ ...start, statements: [old] });
    state().renameEvent('B', 'Bell');
    expect(said(state().network, 's1')).toBe('Bell is 1 min to 2 min after A');
  });

  it('leaves statements about other events alone', () => {
    const { state } = open(network(['A', 'B', 'C'], []));
    state().addStatement(between('A', 'B', 1, 2), '');
    state().addStatement(between('B', 'C', 1, 2), '');
    const [first] = state().network.statements;
    state().renameEvent('C', 'Cat');
    expect(state().network.statements[0]).toBe(first);
  });

  const modes: [string, DragMode, string][] = [
    ['clock', { kind: 'absolute' }, 'Set by dragging: Percussion at Day 1 18:12'],
    ['offset', { kind: 'relative', referenceId: 'e1' }, 'Set by dragging: Percussion +12 min from Gates open'],
  ];
  for (const [label, mode, expected] of modes) {
    it(`rewrites a ${label} drag assumption, which a later drag still replaces`, () => {
      const { state } = open();
      const drag = (value: number) => {
        const start = startDrag(state().network, 'e2', mode);
        if (!start.ok) throw new Error(start.reason);
        state().replaceNetwork(commitDrag(state().network, start.session, value)!, 'move');
      };
      const value = mode.kind === 'absolute' ? 18 * 60 + 12 : 12;
      drag(value);
      state().renameEvent('e2', 'Percussion');
      const pin = state().network.statements.at(-1)!;
      expect(pin.description).toBe(expected);
      expect(pin.origin).toBe('drag');
      drag(value + 2);
      expect(state().network.statements.filter((s) => s.origin === 'drag')).toHaveLength(1);
    });
  }

  it('writes a drag assumption as it will be read back, so identical tabs compare alike', () => {
    const { state } = open();
    const start = startDrag(state().network, 'e2', { kind: 'absolute' });
    if (!start.ok) throw new Error(start.reason);
    const next = commitDrag(state().network, start.session, 18 * 60 + 12)!;
    const read = parseJson(serialise(next));
    expect(read.ok && serialise(read.network)).toBe(serialise(next));
    expect(dragWording(next.statements.at(-1)!.relation, namesIn(next))).toBe(next.statements.at(-1)!.description);
  });
});

describe('finding an old name in typed wording', () => {
  it('matches whole words in any case, and nothing inside another word', () => {
    expect(mentions('The TEA was poured', 'Tea')).toBe(true);
    expect(mentions('Steam rose from the teapot', 'Tea')).toBe(false);
    expect(mentions('Then Bell (north) rang.', 'bell (north)')).toBe(true);
    expect(mentions('Après le thé, on partit', 'thé')).toBe(true);
    expect(mentions('théière', 'thé')).toBe(false);
  });

  it('takes any name literally', async () => {
    await fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), (name) => {
        expect(mentions(`: ${name} :`, name)).toBe(true);
      }),
    );
  });
});

describe('editing wording', () => {
  const start = () => {
    const app = open(network(['A', 'B', 'C'], []));
    app.state().addStatement(between('A', 'B', 1, 2), '');
    return app;
  };
  const only = (state: ReturnType<typeof start>['state']) => state().network.statements[0]!;

  it('marks words the user types, and unmarks them when the box is cleared', () => {
    const { state } = start();
    state().updateStatement('s1', only(state).relation, 'Juno saw it');
    expect(only(state)).toMatchObject({ description: 'Juno saw it', typed: true });
    state().updateStatement('s1', between('A', 'B', 3, 4), 'Juno saw it');
    expect(only(state)).toMatchObject({ description: 'Juno saw it', typed: true });
    state().updateStatement('s1', only(state).relation, '  ');
    expect(only(state).description).toBe('B is 3 min to 4 min after A');
    expect(only(state).typed).toBeUndefined();
  });

  it('after a rename, still follows the relation for generated wording', () => {
    const { state } = start();
    state().renameEvent('B', 'Bell');
    state().updateStatement('s1', between('A', 'C', 5, 6), only(state).description);
    expect(only(state).description).toBe('C is 5 min to 6 min after A');
    expect(only(state).typed).toBeUndefined();
  });

  it('after a rename, keeps typed wording when the relation changes', () => {
    const { state } = start();
    state().updateStatement('s1', only(state).relation, 'B rang');
    state().renameEvent('B', 'Bell');
    state().updateStatement('s1', between('A', 'B', 5, 6), 'B rang');
    expect(only(state)).toMatchObject({ description: 'B rang', typed: true });
  });

  it('rejects a mark that is not true or false', () => {
    const data = JSON.parse(serialise(start().state().network));
    data.statements[0].typed = 'yes';
    expect(parseJson(JSON.stringify(data))).toEqual({ ok: false, error: 'Statement "typed" must be true or false.' });
  });
});

describe('explanations after a rename', () => {
  it('uses the new name in chains and in contradictions', () => {
    const { state } = open();
    state().renameEvent('e4', 'Grand finale');
    const chain = boundChain(state().solution, ORIGIN, 'e4', 'earliest')!;
    const sentences = chain.steps.map((s) => stepSentence(s, 'earliest', namesIn(state().network))).join(' ');
    expect(sentences).toContain('Grand finale');
    expect(sentences).not.toContain('Fireworks');

    state().updateStatement('s6', between('e1', 'e4', 0, 40), said(state().network, 's6'));
    const { components, graph } = state().solution;
    const loop = explainConflict(components.find((c) => c.conflict)!.conflict!, graph.nodes, state().network);
    const bounds = loop.steps.map((s) => s.bound).join(' ');
    expect(bounds).toContain('Grand finale');
    expect(bounds).not.toContain('Fireworks');
  });
});

describe('undo, redo, reload and export', () => {
  const names = (n: Network) => n.events.map((e) => e.name);

  it('undoes and redoes a rename as one step, wording and all', () => {
    const { state, storage } = open();
    state().addStatement(difference('e1', 'e4', 0, null), '');
    const before = state().network;
    const steps = state().history.past.length;
    state().renameEvent('e4', 'Finale');
    const after = state().network;
    expect(state().history.past).toHaveLength(steps + 1);

    state().undo();
    expect(state().network).toBe(before);
    expect(storage.data[KEY]).toBe(serialise(before));
    state().redo();
    expect(state().network).toBe(after);
    expect(storage.data[KEY]).toBe(serialise(after));
  });

  it('undoes two renames one at a time', () => {
    const { state } = open();
    state().renameEvent('e4', 'One');
    state().renameEvent('e4', 'Two');
    state().undo();
    expect(nameOf(state().network, 'e4')).toBe('One');
    state().undo();
    expect(nameOf(state().network, 'e4')).toBe('Fireworks');
    state().redo();
    state().redo();
    expect(nameOf(state().network, 'e4')).toBe('Two');
  });

  it('walks back through a rename, an edit and a deletion', () => {
    const { state } = open();
    const seen = [state().network];
    for (const step of [
      () => state().renameEvent('e2', 'Percussion'),
      () => state().updateStatement('s2', between('e1', 'e2', 11, 19), said(state().network, 's2')),
      () => state().removeEvent('e2'),
    ]) {
      step();
      seen.push(state().network);
    }
    expect(state().history.past.at(-1)!.label).toBe('delete event “Percussion” and 3 statements');
    for (let i = seen.length - 2; i >= 0; i--) {
      state().undo();
      expect(state().network).toBe(seen[i]);
    }
  });

  it('survives a reload, an export and an import', () => {
    const { state, storage } = open();
    state().addStatement(between('e1', 'e4', 0, 200), '');
    state().renameEvent('e4', 'Finale 🎆 “loud”');
    const renamed = state().network;

    expect(createAppStore(storage).getState().network).toEqual(renamed);
    const read = parseJson(serialise(renamed));
    expect(read.ok && read.network).toEqual(renamed);
    const other = open(read.ok ? read.network : lantern);
    expect(names(other.state().network)).toContain('Finale 🎆 “loud”');
  });

  it('starts a new history after a reload', () => {
    const { state, storage } = open();
    state().renameEvent('e4', 'Finale');
    const reloaded = createAppStore(storage).getState();
    expect(reloaded.history.past).toEqual([]);
    expect(nameOf(reloaded.network, 'e4')).toBe('Finale');
  });

  it('recovers: unreadable data is kept and a new case can be renamed', () => {
    const storage = memory({ [KEY]: '{oops' });
    const store = createAppStore(storage);
    store.getState().addEvent('A');
    expect(store.getState().renameEvent('e1', 'B')).toBeNull();
    expect(store.getState().backup).toBe('{oops');
  });
});

describe('renaming with two tabs', () => {
  function twoTabs() {
    const { storage } = open();
    const first = createAppStore(storage);
    const second = createAppStore(storage);
    return { storage, first: () => first.getState(), second: () => second.getState() };
  }

  it('refuses a rename from the tab that is behind, leaving the newer rename', () => {
    const { storage, first, second } = twoTabs();
    first().renameEvent('e4', 'From the first');
    const newer = storage.data[KEY];
    expect(second().renameEvent('e4', 'From the second')).toBe(STALE);
    expect(second().renameEvent('e1', 'Doors')).toBe(STALE);
    second().setEnabled('s6', false);
    second().undo();
    expect(storage.data[KEY]).toBe(newer);
    expect(second().stale).toBe(true);

    second().loadNewer();
    expect(nameOf(second().network, 'e4')).toBe('From the first');
    expect(second().renameEvent('e1', 'Doors')).toBeNull();
    first().checkStorage();
    expect(first().stale).toBe(true);
  });

  it('notices a rename elsewhere before undo can put an old name back', () => {
    const { storage, first, second } = twoTabs();
    first().renameEvent('e1', 'Doors');
    second().loadNewer();
    second().renameEvent('e4', 'Finale');
    const newer = storage.data[KEY];
    first().undo();
    expect(storage.data[KEY]).toBe(newer);
    expect(first().stale).toBe(true);
  });
});

/** Networks with events named e0, e1, ..., every other statement in generated wording and the rest typed. */
const worded = arbitraryNetwork(5, 8).map((n): Network => ({
  events: n.events,
  clocks: [],
  statements: n.statements.map((s, i) =>
    i % 2 ? { ...s, description: `said ${i}`, typed: true } : { ...s, description: describeRelation(s.relation, namesIn(n)) },
  ),
}));
const freshName = fc.string({ maxLength: 20 }).map((s) => `New ${s}`.trim());

describe('renaming, for any case and name', () => {
  it('keeps every bound and reference, and keeps wording current or untouched', async () => {
    await fc.assert(
      fc.property(worded, fc.nat(), freshName, (start, pick, name) => {
        const { id, name: old } = start.events[pick % start.events.length]!;
        const next = renameIn(start, id, name);
        const before = solve(start);
        const after = solve(next);
        expect(after.consistent).toBe(before.consistent);
        expect(after.distances).toEqual(before.distances);
        next.statements.forEach((s, i) => {
          expect(s.relation).toBe(start.statements[i]!.relation);
          if (s.typed) expect(s).toBe(start.statements[i]);
          else {
            expect(s.description).toBe(describeRelation(s.relation, namesIn(next)));
            expect(isGenerated(s, namesIn(next))).toBe(true);
          }
        });
        const read = parseJson(serialise(next));
        expect(read.ok && read.network).toEqual(next);
        expect(renameIn(next, id, old)).toEqual(start);
      }),
      { numRuns: 500 },
    );
  });

  it('accepts exactly the names that are free once trimmed', async () => {
    const anyName = fc.oneof(
      fc.string({ maxLength: 100 }),
      fc.constantFrom('e0', ' E1 ', '', '   ', '\t\n'),
      fc.array(fc.constantFrom(' ', '\t', '\u00a0', '\u2003'), { maxLength: 5 }).map((a) => a.join('')),
    );
    await fc.assert(
      fc.property(worded, anyName, (start, name) => {
        const { state } = open(start);
        const trimmed = name.trim();
        const taken = start.events.some((e) => e.id !== 'e0' && e.name === trimmed.toLowerCase());
        const allowed = trimmed !== '' && trimmed.length <= LIMITS.name && !taken;
        const before = state().network;
        expect(state().renameEvent('e0', name) === null).toBe(allowed);
        if (allowed) expect(nameOf(state().network, 'e0')).toBe(trimmed);
        else expect(state().network).toBe(before);
      }),
      { numRuns: 500 },
    );
  });
});
