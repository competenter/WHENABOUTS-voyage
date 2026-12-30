import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { network as fromHistory } from '../scripts/verification/resets/adapter';
import { historyCase, random, type Mistake } from '../scripts/verification/resets/generate';
import { boundChain, ORIGIN, solve, statementsOf, troubles, type Conflict, type Network, type Solution } from '../src/engine';
import { hopText, routeOf, twoRoutes } from '../src/interaction/routes';
import { SCENARIOS } from '../src/samples/scenarios';
import { arbitraryNetwork, at, between, network } from './helpers';

/** Every limit in a case, as a route, checked against the engine's own chain. */
function checkRoutes(solution: Solution): number {
  let checked = 0;
  for (const { eventIds, anchored, conflict } of solution.components) {
    if (conflict) continue;
    const start = anchored ? ORIGIN : eventIds[0]!;
    for (const id of eventIds) {
      for (const side of ['earliest', 'latest'] as const) {
        const chain = boundChain(solution, start, id, side);
        if (!chain || chain.steps.length === 0) continue;
        const route = routeOf(chain, start);
        expect(route.end).toEqual({ nodeId: id, at: chain.value });
        expect(new Set(route.hops.flatMap((h) => h.ids))).toEqual(new Set(chain.steps.flatMap(statementsOf)));
        route.hops.forEach((hop, i) => {
          expect(hop.from).toEqual(i > 0 ? route.hops[i - 1]!.to : start === ORIGIN ? null : { nodeId: start, at: 0 });
        });
        checked++;
      }
    }
  }
  return checked;
}

const conflictsOf = (solution: Solution): Conflict[] => solution.components.flatMap((c) => (c.conflict ? [c.conflict] : []));

function checkTwo(solution: Solution): number {
  let drawn = 0;
  for (const conflict of conflictsOf(solution)) {
    const two = twoRoutes(conflict, solution.graph.nodes);
    if (!two) continue;
    expect(two.short).toBe(-conflict.total);
    expect(two.short).toBeGreaterThan(0);
    expect(two.earliest.end.nodeId).toBe(two.meetId);
    expect(two.latest.end.nodeId).toBe(two.meetId);
    const ids = [...two.earliest.hops, ...two.latest.hops].flatMap((h) => h.ids);
    expect(new Set(ids)).toEqual(new Set(conflict.statementIds));
    drawn++;
  }
  return drawn;
}

describe('routes', () => {
  it('end where the engine puts each limit, by the same statements, in every sample', () => {
    for (const { network } of SCENARIOS) {
      const solution = solve(network);
      const checked = checkRoutes(solution);
      if (solution.components.some((c) => !c.conflict && c.anchored)) expect(checked).toBeGreaterThan(0);
    }
  });

  it('do so in random cases', async () => {
    let checked = 0;
    await fc.assert(fc.property(arbitraryNetwork(5, 8), (n) => void (checked += checkRoutes(solve(n)))));
    expect(checked).toBeGreaterThan(100);
  });

  it('do so with clocks that drift or were reset', async () => {
    const mistakes = fc.constantFrom<Mistake>('none', 'wrong check', 'misdated reset', 'wrong side');
    let checked = 0;
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 2_000_000_000 }), mistakes, fc.boolean(), (seed, mistake, drift) => {
        const solution = solve(fromHistory(historyCase(random(seed), mistake, drift).case));
        checked += checkRoutes(solution);
        checkTwo(solution);
      }),
      { numRuns: 40 },
    );
    expect(checked).toBeGreaterThan(100);
  });
});

describe('two routes that miss each other', () => {
  it('miss by exactly what the engine says, and leave out no statement', async () => {
    let drawn = 0;
    await fc.assert(fc.property(arbitraryNetwork(4, 8, 4), (n) => void (drawn += checkTwo(solve(n)))), { numRuns: 200 });
    expect(drawn).toBeGreaterThan(20);
  });

  it('are drawn for the teapot', () => {
    const teapot = SCENARIOS.find((s) => /teapot/.test(s.title))!;
    expect(checkTwo(solve(teapot.network))).toBe(1);
  });

  it('are not drawn where they would not be the whole of it', async () => {
    const none: string[] = [];
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 2_000_000_000 }), (seed) => {
        const solution = solve(fromHistory(historyCase(random(seed), 'wrong check', true).case));
        for (const conflict of conflictsOf(solution)) {
          if (conflict.cycle.some((e) => e.drift || e.tie || !e.statementId)) {
            expect(twoRoutes(conflict, solution.graph.nodes)).toBeNull();
            none.push('list');
          }
        }
        expect(troubles(solution).length >= conflictsOf(solution).length).toBe(true);
      }),
      { numRuns: 40 },
    );
  });
});

describe('the words for a hop', () => {
  const n: Network = network(['A', 'B'], [at('A', 1080), between('A', 'B', 10, 20)]);
  const words = (side: 'earliest' | 'latest') =>
    routeOf(boundChain(solve(n), ORIGIN, 'B', side)!, ORIGIN).hops.map((h) => hopText(h, side, (id) => id));

  it('say which way each limit runs', () => {
    expect(words('earliest')).toEqual(['A at Day 1 18:00 or later', 'B at least 10 min after']);
    expect(words('latest')).toEqual(['A at Day 1 18:00 or earlier', 'B at most 20 min after']);
  });
});
