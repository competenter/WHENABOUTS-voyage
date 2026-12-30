import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  bellmanFord,
  compile,
  deletionMinimise,
  explainConflict,
  findConflict,
  solve,
  type Network,
} from '../src/engine';
import { SCENARIOS } from '../src/samples/scenarios';
import { arbitraryNetwork, at, between, difference, network } from './helpers';

const conflictOf = (n: Network) => solve(n).components.find((c) => c.conflict)?.conflict ?? null;

describe('negative cycles', () => {
  it('returns a closed cycle with negative weight', () => {
    const graph = compile(SCENARIOS.find((s) => s.id === 'teapot')!.network);
    const { cycle } = bellmanFord(graph.nodes.length, graph.edges);
    expect(cycle).not.toBeNull();
    cycle!.forEach((edge, i) => expect(edge.to).toBe(cycle![(i + 1) % cycle!.length]!.from));
    expect(cycle!.reduce((sum, e) => sum + e.weight, 0)).toBeLessThan(0);
  });

  it('returns feasible potentials when there is none', () => {
    const graph = compile(SCENARIOS[0]!.network);
    const { cycle, potentials } = bellmanFord(graph.nodes.length, graph.edges);
    expect(cycle).toBeNull();
    for (const e of graph.edges) expect(potentials![e.to]! - potentials![e.from]!).toBeLessThanOrEqual(e.weight);
  });

  it('treats a zero-weight cycle as consistent', () => {
    expect(solve(network(['A', 'B'], [between('A', 'B', 5, 5)])).consistent).toBe(true);
  });
});

describe('explanations', () => {
  const teapot = SCENARIOS.find((s) => s.id === 'teapot')!.network;

  it('names exactly the statements that clash, with their own words', () => {
    const conflict = conflictOf(teapot)!;
    expect([...conflict.statementIds].sort()).toEqual(['s1', 's2', 's3']);
    expect(conflict.total).toBe(-15);
    const { steps, summary } = explainConflict(conflict, solve(teapot).graph.nodes, teapot);
    expect(steps.map((s) => s.description).sort()).toEqual(teapot.statements.map((s) => s.description).sort());
    expect(summary).toContain('0 ≤ −15 min');
  });

  it('leaves unrelated statements out', () => {
    const n = network(
      ['A', 'B', 'C', 'D'],
      [between('A', 'B', 10, 20), between('B', 'C', 1, 2), between('A', 'B', 30, 40), between('C', 'D', 1, 2)],
    );
    expect([...conflictOf(n)!.statementIds].sort()).toEqual(['s1', 's3']);
  });

  it('describes clashes with absolute times', () => {
    const n = network(['A', 'B'], [at('A', 600), at('B', 590), { kind: 'before', first: 'A', second: 'B' }]);
    const conflict = conflictOf(n)!;
    const bounds = explainConflict(conflict, solve(n).graph.nodes, n).steps.map((s) => s.bound);
    expect(bounds.join(' | ')).toContain('A is no earlier than Day 1 10:00');
    expect(bounds.join(' | ')).toContain('B is no later than Day 1 09:50');
  });

  it('resolves when any one member is disabled', () => {
    for (const id of conflictOf(teapot)!.statementIds) {
      const statements = teapot.statements.map((s) => (s.id === id ? { ...s, enabled: false } : s));
      expect(solve({ ...teapot, statements }).consistent).toBe(true);
    }
  });

  it('spoils only the group that contains the contradiction', () => {
    const n = network(['A', 'B', 'C', 'D'], [difference('A', 'B', 5, null), difference('A', 'B', null, 1), between('C', 'D', 1, 2)]);
    const solution = solve(n);
    expect(solution.consistent).toBe(false);
    expect(absoluteWindow(solution, 'A')).toEqual({ status: 'conflicted' });
    expect(absoluteWindow(solution, 'C')).toEqual({ status: 'unanchored' });
    expect(solution.components.filter((c) => c.conflict)).toHaveLength(1);
  });

  it('finds separate contradictions in separate groups', () => {
    const clash = (a: string, b: string) => [difference(a, b, 5, null), difference(a, b, null, 1)];
    const n = network(['A', 'B', 'C', 'D'], [...clash('A', 'B'), ...clash('C', 'D')]);
    expect(solve(n).components.filter((c) => c.conflict)).toHaveLength(2);
  });
});

describe('deletion-based minimisation', () => {
  // Every statement links exactly two events, so dropping one statement from a
  // simple negative cycle leaves an open chain, which is always satisfiable.
  // Minimisation therefore removes nothing today. It is kept for statement types
  // that could link more events; this test will notice if that changes.
  it('finds the first negative cycle already minimal', async () => {
    let seen = 0;
    await fc.assert(
      fc.property(arbitraryNetwork(6, 12), (n) => {
        const { nodes, edges } = compile(n);
        const first = bellmanFord(nodes.length, edges).cycle;
        if (!first) return;
        seen++;
        expect(new Set(findConflict(nodes, edges)!.statementIds)).toEqual(new Set(first.map((e) => e.statementId)));
      }),
      { numRuns: 500 },
    );
    expect(seen).toBeGreaterThan(100);
  });

  it('is inclusion-minimal but not necessarily smallest', () => {
    // Infeasible if it contains {1} or {2,3}. Order decides which survives.
    const infeasible = (set: number[]) => set.includes(1) || (set.includes(2) && set.includes(3));
    expect(deletionMinimise([1, 2, 3], infeasible)).toEqual([2, 3]);
    expect(deletionMinimise([2, 3, 1], infeasible)).toEqual([1]);
  });
});
