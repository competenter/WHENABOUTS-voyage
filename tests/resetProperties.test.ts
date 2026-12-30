import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { network } from '../scripts/verification/resets/adapter';
import { historyCase, random, type Mistake } from '../scripts/verification/resets/generate';
import { absoluteWindow, solve, type Network, type Solution } from '../src/engine';

const seeds = fc.integer({ min: 1, max: 2_000_000_000 });
const mistakes = fc.constantFrom<Mistake>('none', 'wrong check', 'misdated reset', 'wrong side');
const history = (seed: number, mistake: Mistake, drift: boolean) => network(historyCase(random(seed), mistake, drift).case);

const windows = (n: Network, solution: Solution = solve(n)) => n.events.map((e) => absoluteWindow(solution, e.id));

describe('clocks that were reset', () => {
  it('gives the same answer in whatever order the statements were made', async () => {
    await fc.assert(
      fc.property(seeds, mistakes, fc.boolean(), (seed, mistake, drift) => {
        const made = history(seed, mistake, drift);
        const backwards = { ...made, statements: [...made.statements].reverse() };
        const [a, b] = [solve(made), solve(backwards)];
        expect(windows(backwards, b)).toEqual(windows(made, a));
        expect([...b.graph.withheld].sort()).toEqual([...a.graph.withheld].sort());
        expect(b.consistent).toBe(a.consistent);
      }),
      { numRuns: 60 },
    );
  });

  it('never narrows a window when a statement of a consistent case is disabled', async () => {
    await fc.assert(
      fc.property(seeds, fc.boolean(), fc.nat(), (seed, drift, pick) => {
        const made = history(seed, 'none', drift);
        const before = solve(made);
        expect(before.consistent).toBe(true);
        const off = made.statements[pick % made.statements.length]!.id;
        const after = { ...made, statements: made.statements.map((s) => (s.id === off ? { ...s, enabled: false } : s)) };
        windows(after).forEach((wider, i) => {
          const was = windows(made, before)[i]!;
          if (wider.status !== 'absolute') return;
          expect(was.status).toBe('absolute');
          if (was.status !== 'absolute') return;
          expect(wider.bounds.min ?? -Infinity).toBeLessThanOrEqual(was.bounds.min ?? -Infinity);
          expect(wider.bounds.max ?? Infinity).toBeGreaterThanOrEqual(was.bounds.max ?? Infinity);
        });
      }),
      { numRuns: 80 },
    );
  });

  it('changes nothing by a reset that no statement is on the far side of', async () => {
    await fc.assert(
      fc.property(seeds, fc.boolean(), (seed, drift) => {
        const made = history(seed, 'none', drift);
        const camera = made.clocks.find((c) => c.resets?.length)!;
        const extra: Network = {
          ...made,
          events: [...made.events, { id: 'later', name: 'Later' }],
          clocks: made.clocks.map((c) => (c === camera ? { ...c, resets: [...c.resets!, { id: 'r99', event: 'later' }] } : c)),
        };
        expect(windows(extra).slice(0, -1)).toEqual(windows(made));
      }),
      { numRuns: 60 },
    );
  });
});
