import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { network as resetNetwork } from '../scripts/verification/resets/adapter';
import { historyCase, random, type Mistake } from '../scripts/verification/resets/generate';
import { absoluteWindow, scenario, solve, suspects, withEnabled, type Network, type Solution } from '../src/engine';
import { arbitraryNetwork } from './helpers';

const seeds = fc.integer({ min: 1, max: 2_000_000_000 });
const mistakes = fc.constantFrom<Mistake>('wrong check', 'misdated reset', 'wrong side', 'wrong second clock', 'wrong event time');
const history = fc
  .tuple(seeds, mistakes, fc.boolean(), fc.boolean())
  .map(([seed, mistake, drift, pair]) => resetNetwork(historyCase(random(seed), mistake, drift, pair).case));
const picked = fc.nat();

const seen = (n: Network, solution: Solution) => ({
  windows: n.events.map((e) => absoluteWindow(solution, e.id)),
  withheld: [...solution.graph.withheld].sort(),
  consistent: solution.consistent,
});

/** The case with the statement gone altogether, which must answer as it does switched off. */
const removed = (n: Network, id: string): Network => ({ ...n, statements: n.statements.filter((s) => s.id !== id) });

function leftOut(n: Network, pick: number) {
  const offered = suspects(n, solve(n));
  if (offered.length === 0) return;
  const id = offered[pick % offered.length]!.statementId;
  const given = JSON.stringify(n);
  const what = scenario(n, id);
  expect(seen(what.network, what.solution)).toEqual(seen(removed(n, id), solve(removed(n, id))));
  // Switching it on again gives back the case exactly.
  expect(withEnabled(what.network, id, true)).toEqual(n);
  expect(JSON.stringify(n)).toBe(given);
}

describe('leaving one statement out', () => {
  it('answers as if the statement had never been made, and changes nothing', async () => {
    await fc.assert(fc.property(arbitraryNetwork(4, 8), picked, leftOut), { numRuns: 300 });
    await fc.assert(fc.property(history, picked, leftOut), { numRuns: 60 });
  });

  it('offers every statement that would settle the case by itself', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(4, 8), (n) => {
        const solution = solve(n);
        const offered = suspects(n, solution).map((s) => s.statementId);
        if (solution.consistent) expect(offered).toEqual([]);
        else for (const { id } of n.statements) if (scenario(n, id).solution.consistent) expect(offered).toContain(id);
      }),
      { numRuns: 500 },
    );
  });
});
