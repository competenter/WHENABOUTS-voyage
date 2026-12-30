import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  boundChain,
  boundsWithout,
  ORIGIN,
  relativeWindow,
  solve,
  tighten,
  type Network,
} from '../src/engine';
import { timelineGroups } from '../src/interaction/timelineModel';
import { arbitraryNetwork, at, between, network, statement } from './helpers';

const noon = { status: 'absolute', bounds: { min: 720, max: 720 } };
/** Alpha is given two clock times; Lunch has its own. */
const clash = () => network(['Alpha', 'Lunch'], [at('Alpha', 600), at('Alpha', 660), at('Lunch', 720)]);

describe('a contradiction about one anchored event', () => {
  it('leaves an independently anchored event alone', () => {
    const solution = solve(clash());
    expect(absoluteWindow(solution, 'Alpha')).toEqual({ status: 'conflicted' });
    expect(absoluteWindow(solution, 'Lunch')).toEqual(noon);
    const conflicts = solution.components.flatMap((c) => (c.conflict ? [c.conflict] : []));
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.eventIds).toEqual(['Alpha']);
    expect([...conflicts[0]!.statementIds].sort()).toEqual(['s1', 's2']);
  });

  it('still explains and draws the other one', () => {
    const n = clash();
    const solution = solve(n);
    expect(boundChain(solution, ORIGIN, 'Lunch', 'earliest')?.steps.map((s) => s.statementId)).toEqual(['s3']);
    expect(boundChain(solution, ORIGIN, 'Alpha', 'earliest')).toBeNull();
    expect(boundsWithout(n, ORIGIN, 'Lunch', 's1')).toEqual({ status: 'bounded', bounds: { min: 720, max: 720 } });
    expect(timelineGroups(n, solution, {}).map((g) => g.eventIds)).toEqual([['Lunch']]);
  });

  it('counts two unrelated contradictions separately', () => {
    const n = clash();
    n.statements.push(statement('s4', at('Lunch', 780)));
    expect(solve(n).components.filter((c) => c.conflict)).toHaveLength(2);
  });

  it('survives an incremental addition to the other group', () => {
    const n = clash();
    const extra = statement('s4', between('Lunch', 'Alpha', 0, 5));
    const before = solve(n);
    expect(tighten(before, extra)).toBeNull();
    const unrelated = tighten(before, statement('s4', at('Lunch', 720)))!;
    expect(absoluteWindow(unrelated, 'Lunch')).toEqual(noon);
    expect(unrelated.components.filter((c) => !c.consistent)).toHaveLength(1);
  });

  it('spreads only when a statement really links the two', () => {
    const n = clash();
    n.statements.push(statement('s4', between('Alpha', 'Lunch', 0, 500)));
    expect(absoluteWindow(solve(n), 'Lunch')).toEqual({ status: 'conflicted' });
  });

  it('relates anchored groups through the clock', () => {
    const solution = solve(clash());
    expect(relativeWindow(solution, 'Lunch', 'Lunch')).toMatchObject({ status: 'related' });
    expect(relativeWindow(solution, 'Alpha', 'Lunch')).toEqual({ status: 'conflicted' });
  });
});

/** Two networks side by side with no statement between them. */
function side(a: Network, b: Network): Network {
  const rename = (n: Network, p: string): Network => ({
    events: n.events.map((e) => ({ id: p + e.id, name: p + e.id })),
    clocks: [],
    statements: n.statements.map((s) => {
      const relation = Object.fromEntries(
        Object.entries(s.relation).map(([k, v]) => [k, typeof v === 'string' && k !== 'kind' ? p + v : v]),
      ) as typeof s.relation;
      return { ...s, id: p + s.id, relation };
    }),
  });
  const x = rename(a, 'x');
  const y = rename(b, 'y');
  return { events: [...x.events, ...y.events], clocks: [], statements: [...x.statements, ...y.statements] };
}

describe('unrelated groups on random networks', () => {
  it('have the same windows together as apart, whatever is wrong with the other', async () => {
    let broken = 0;
    await fc.assert(
      fc.property(arbitraryNetwork(4, 7), arbitraryNetwork(4, 7), (a, b) => {
        const together = solve(side(a, b));
        for (const [prefix, alone] of [['x', a], ['y', b]] as const) {
          const solution = solve(alone);
          if (!together.consistent) broken++;
          for (const event of alone.events) {
            expect(absoluteWindow(together, prefix + event.id)).toEqual(absoluteWindow(solution, event.id));
          }
        }
      }),
      { numRuns: 500 },
    );
    expect(broken).toBeGreaterThan(100);
  });
});
