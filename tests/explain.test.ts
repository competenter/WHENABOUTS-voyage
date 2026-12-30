import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  boundChain,
  boundsWithout,
  limitSentence,
  ORIGIN,
  relativeWindow,
  solve,
  stepSentence,
  type BoundChain,
  type Network,
  type Side,
} from '../src/engine';
import { SCENARIOS } from '../src/samples/scenarios';
import { arbitraryNetwork, at, between, difference, network } from './helpers';

const lantern = SCENARIOS[0]!.network;
const greenhouse = SCENARIOS[1]!.network;
const chainOf = (n: Network, id: string, side: Side, reference = ORIGIN) => boundChain(solve(n), reference, id, side)!;
const ids = (chain: BoundChain) => chain.steps.map((s) => s.statementId);
const name = (n: Network) => (id: string) => n.events.find((e) => e.id === id)?.name ?? id;

describe('earliest-bound explanations', () => {
  it('lists the whole chain behind the fireworks’ earliest time', () => {
    const chain = chainOf(lantern, 'e4', 'earliest');
    expect(chain.value).toBe(18 * 60 + 45);
    expect(ids(chain)).toEqual(['s1', 's2', 's4', 's5']);
    expect(chain.steps.map((s) => s.limit)).toEqual([1080, 1090, 1095, 1125]);
    expect(stepSentence(chain.steps.at(-1)!, 'earliest', name(lantern))).toBe(
      'Fireworks is at least 30 min after First lantern',
    );
    expect(limitSentence(chain.steps.at(-1)!, 'earliest', ORIGIN, name(lantern))).toBe(
      'Fireworks is no earlier than Day 1 18:45',
    );
  });

  it('explains a lower bound that comes from a maximum elsewhere', () => {
    const n = network(['A', 'B'], [at('B', 600), between('A', 'B', 0, 30)]);
    const chain = chainOf(n, 'A', 'earliest');
    expect(chain.value).toBe(570);
    expect(ids(chain)).toEqual(['s1', 's2']);
    expect(stepSentence(chain.steps.at(-1)!, 'earliest', name(n))).toBe('A is no more than 30 min before B');
  });
});

describe('latest-bound explanations', () => {
  it('takes the direct statement rather than the longer route', () => {
    const chain = chainOf(lantern, 'e4', 'latest');
    expect(chain.value).toBe(19 * 60 + 30);
    expect(ids(chain)).toEqual(['s1', 's6']);
    expect(stepSentence(chain.steps.at(-1)!, 'latest', name(lantern))).toBe(
      'Fireworks is no more than 1 h 30 min after Gates open',
    );
  });

  it('explains an upper bound that comes from a minimum elsewhere', () => {
    const n = network(['A', 'B'], [at('B', 600), difference('A', 'B', 10, null)]);
    const chain = chainOf(n, 'A', 'latest');
    expect(chain.value).toBe(590);
    expect(stepSentence(chain.steps.at(-1)!, 'latest', name(n))).toBe('A is at least 10 min before B');
  });

  it('uses several statements when they add up to the bound', () => {
    const chain = chainOf(lantern, 'e3', 'latest');
    expect(ids(chain)).toEqual(['s1', 's2', 's4']);
    expect(chain.value).toBe(18 * 60 + 35);
  });

  it('prefers the shorter of two equally tight chains', () => {
    const n = network(['A', 'B', 'C'], [at('A', 0), between('A', 'B', 0, 5), between('B', 'C', 0, 5), between('A', 'C', 0, 10)]);
    expect(ids(chainOf(n, 'C', 'latest'))).toEqual(['s1', 's4']);
  });

  it('has nothing to say about a side with no limit', () => {
    const n = network(['A', 'B'], [at('A', 0), { kind: 'before', first: 'A', second: 'B' }]);
    expect(boundChain(solve(n), ORIGIN, 'B', 'latest')).toBeNull();
    expect(chainOf(n, 'B', 'earliest').value).toBe(1);
  });
});

describe('unanchored networks', () => {
  it('explains offsets from a chosen event and never mentions a clock time', () => {
    for (const side of ['earliest', 'latest'] as const) {
      const chain = chainOf(greenhouse, 'e3', side, 'e1');
      for (const step of chain.steps) {
        const text = `${stepSentence(step, side, name(greenhouse))} ${limitSentence(step, side, 'e1', name(greenhouse))}`;
        expect(text).not.toMatch(/Day \d/);
        expect(text).toContain('from Door unlocked');
      }
    }
    expect(chainOf(greenhouse, 'e3', 'latest', 'e1').value).toBe(14);
    expect(ids(chainOf(greenhouse, 'e3', 'latest', 'e1'))).toEqual(['s1', 's3']);
    expect(chainOf(greenhouse, 'e3', 'earliest', 'e1').value).toBe(1);
  });

  it('has no chain against the clock, or between unlinked events', () => {
    const solution = solve(greenhouse);
    expect(boundChain(solution, ORIGIN, 'e2', 'latest')).toBeNull();
    expect(boundChain(solution, 'e1', 'e5', 'latest')).toBeNull();
    expect(boundChain(solution, 'e1', 'e1', 'latest')).toBeNull();
  });

  it('explains nothing inside a contradiction', () => {
    const solution = solve(SCENARIOS[2]!.network);
    expect(boundChain(solution, ORIGIN, 'e2', 'earliest')).toBeNull();
    expect(boundChain(solution, 'e1', 'e2', 'earliest')).toBeNull();
  });
});

describe('what disabling a statement would do', () => {
  const without = (id: string, event = 'e4') => boundsWithout(lantern, ORIGIN, event, id);

  it('widens the window', () => {
    expect(without('s5')).toEqual({ status: 'bounded', bounds: { min: 1080, max: 1170 } });
    expect(without('s6')).toEqual({ status: 'bounded', bounds: { min: 1125, max: null } });
    expect(without('s4')).toEqual({ status: 'bounded', bounds: { min: 1121, max: 1170 } });
  });

  it('can remove the clock time altogether', () => {
    expect(without('s1')).toEqual({ status: 'disconnected' });
  });

  it('changes nothing when another statement gives the same limit', () => {
    const n = network(['A', 'B'], [at('A', 0), between('A', 'B', 5, 9), difference('A', 'B', 5, 9)]);
    expect(boundsWithout(n, ORIGIN, 'B', 's2')).toEqual({ status: 'bounded', bounds: { min: 5, max: 9 } });
  });

  it('agrees with what the solver finds once the statement is really disabled', () => {
    for (const statement of lantern.statements) {
      const statements = lantern.statements.map((s) => (s === statement ? { ...s, enabled: false } : s));
      const window = absoluteWindow(solve({ ...lantern, statements }), 'e4');
      const predicted = without(statement.id);
      expect(window).toEqual(
        predicted.status === 'bounded' ? { status: 'absolute', bounds: predicted.bounds } : { status: 'unanchored' },
      );
    }
  });
});

/** Every ordered pair of distinct nodes with a bound to explain, in consistent groups. */
function eachBound(n: Network, visit: (reference: string, event: string, side: Side, chain: BoundChain) => void) {
  const solution = solve(n);
  const size = solution.graph.nodes.length;
  solution.graph.nodes.forEach((reference, i) => {
    solution.graph.nodes.forEach((event, j) => {
      const component = solution.components[solution.componentOf[j]!]!;
      if (event === ORIGIN || i === j || !component.consistent) return;
      // The same group, or clock time against a group that has one.
      const linked = reference === ORIGIN ? component.anchored : solution.componentOf[i] === solution.componentOf[j];
      if (!linked) return;
      for (const side of ['earliest', 'latest'] as const) {
        const d = side === 'latest' ? solution.distances[i * size + j]! : solution.distances[j * size + i]!;
        const chain = boundChain(solution, reference, event, side);
        if (d === Infinity) expect(chain).toBeNull();
        else {
          expect(chain!.value).toBe(side === 'latest' ? d : 0 - d);
          visit(reference, event, side, chain!);
        }
      }
    });
  });
}

describe('explanations on random networks', () => {
  it('are unbroken chains of real statements that add up to the solver’s bound', async () => {
    let chains = 0;
    await fc.assert(
      fc.property(arbitraryNetwork(5, 9), (n) => {
        eachBound(n, (reference, event, side, chain) => {
          chains++;
          let at = reference;
          let total = 0;
          for (const step of chain.steps) {
            const [near, far] = side === 'latest' ? [step.from, step.to] : [step.to, step.from];
            expect(near).toBe(at);
            expect(step.nodeId).toBe(far);
            expect(n.statements.some((s) => s.id === step.statementId && s.enabled)).toBe(true);
            total += step.weight;
            at = far;
          }
          expect(at).toBe(event);
          expect(chain.value).toBe(side === 'latest' ? total : 0 - total);
          expect(new Set(ids(chain)).size).toBe(chain.steps.length);
        });
      }),
      { numRuns: 300 },
    );
    expect(chains).toBeGreaterThan(1000);
  });

  it('are sufficient: the named statements alone give the same bound', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(5, 9), (n) => {
        eachBound(n, (reference, event, side, chain) => {
          const only = { ...n, statements: n.statements.filter((s) => ids(chain).includes(s.id)) };
          const alone = solve(only);
          const size = alone.graph.nodes.length;
          const i = alone.graph.index.get(reference)!;
          const j = alone.graph.index.get(event)!;
          const d = side === 'latest' ? alone.distances[i * size + j]! : alone.distances[j * size + i]!;
          expect(side === 'latest' ? d : 0 - d).toBe(chain.value);
        });
      }),
      { numRuns: 150 },
    );
  });

  it('give every event on the way its own bound, which is what the timeline draws', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(5, 9), (n) => {
        const solution = solve(n);
        const size = solution.graph.nodes.length;
        eachBound(n, (reference, _event, side, chain) => {
          for (const step of chain.steps) {
            const i = solution.graph.index.get(reference)!;
            const j = solution.graph.index.get(step.nodeId)!;
            const d = side === 'latest' ? solution.distances[i * size + j]! : solution.distances[j * size + i]!;
            expect(step.limit).toBe(side === 'latest' ? d : 0 - d);
          }
        });
      }),
      { numRuns: 200 },
    );
  });

  it('predict exactly what disabling a statement does', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(4, 7), fc.nat(), (n, pick) => {
        const statement = n.statements[pick % (n.statements.length || 1)];
        if (!statement) return;
        const rest = { ...n, statements: n.statements.filter((s) => s !== statement) };
        const after = solve(rest);
        if (!after.consistent) return;
        for (const a of n.events) {
          for (const b of n.events) {
            if (a === b) continue;
            const window = relativeWindow(after, a.id, b.id);
            const predicted = boundsWithout(n, a.id, b.id, statement.id);
            expect(predicted).toEqual(
              window.status === 'related' ? { status: 'bounded', bounds: window.bounds } : { status: 'disconnected' },
            );
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
