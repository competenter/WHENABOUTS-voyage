import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  compile,
  normalForm,
  ORIGIN,
  relativeWindow,
  solve,
  tighten,
  type Network,
  type Relation,
} from '../src/engine';
import { startDrag, previewDrag } from '../src/interaction/drag';
import { arbitraryNetwork, at, difference, network, statement } from './helpers';

const RUNS = 500;

/** Does this assignment of times satisfy every enabled statement? */
function satisfies(n: Network, times: Map<string, number>): boolean {
  return n.statements
    .filter((s) => s.enabled)
    .every((s) => {
      const { reference, target, min, max } = normalForm(s.relation);
      const gap = times.get(target)! - times.get(reference)!;
      return (min === null || gap >= min) && (max === null || gap <= max);
    });
}

/**
 * An independent oracle that shares no graph code with the solver: try every
 * integer assignment in [-R, R] and record the extremes of each difference.
 */
function bruteForce(n: Network, R: number) {
  const ids = n.events.map((e) => e.id);
  const all = [ORIGIN, ...ids];
  const lo = all.map(() => all.map(() => Infinity));
  const hi = all.map(() => all.map(() => -Infinity));
  const times = new Map([[ORIGIN, 0]]);
  let feasible = false;
  const visit = (depth: number) => {
    if (depth === ids.length) {
      if (!satisfies(n, times)) return;
      feasible = true;
      all.forEach((a, i) =>
        all.forEach((b, j) => {
          const gap = times.get(b)! - times.get(a)!;
          lo[i]![j] = Math.min(lo[i]![j]!, gap);
          hi[i]![j] = Math.max(hi[i]![j]!, gap);
        }),
      );
      return;
    }
    for (let t = -R; t <= R; t++) {
      times.set(ids[depth]!, t);
      visit(depth + 1);
    }
  };
  visit(0);
  return { feasible, lo, hi };
}

describe('against a brute-force oracle', () => {
  it('agrees on feasibility and on the tightest bounds', async () => {
    // 3 events plus the origin, offsets within ±3. A finite shortest distance
    // uses at most 3 edges, so it is at most 9, and it is attained by times
    // within ±18. An unbounded difference reaches at least R − 6 = 14 inside the
    // search box. So anything above 9 in the box means "no bound".
    const R = 20;
    await fc.assert(
      fc.property(arbitraryNetwork(3, 5, 3), (n) => {
        const solution = solve(n);
        const truth = bruteForce(n, R);
        expect(solution.consistent).toBe(truth.feasible);
        if (!truth.feasible) return;
        const size = solution.graph.nodes.length;
        for (let i = 0; i < size; i++) {
          for (let j = 0; j < size; j++) {
            const d = solution.distances[i * size + j]!;
            if (d === Infinity) expect(truth.hi[i]![j]!).toBeGreaterThan(9);
            else expect(d).toBe(truth.hi[i]![j]!);
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});

/** A secret true timeline plus statements that are true of it. */
const truthfulNetwork = fc
  .array(fc.integer({ min: -2000, max: 2000 }), { minLength: 2, maxLength: 9 })
  .chain((times) => {
    const names = times.map((_, i) => `e${i}`);
    const index = fc.integer({ min: 0, max: times.length - 1 });
    const slack = fc.option(fc.integer({ min: 0, max: 100 }));
    const relative = fc
      .tuple(index, index, slack, slack)
      .filter(([a, b, below, above]) => a !== b && (below !== null || above !== null))
      .map(([a, b, below, above]): Relation => {
        const gap = times[b]! - times[a]!;
        return difference(names[a]!, names[b]!, below === null ? null : gap - below, above === null ? null : gap + above);
      });
    const order = fc
      .tuple(index, index)
      .filter(([a, b]) => times[a]! < times[b]!)
      .map(([a, b]): Relation => ({ kind: 'before', first: names[a]!, second: names[b]! }));
    const anchor = index.map((a): Relation => at(names[a]!, times[a]!));
    const exists = new Set(times).size > 1;
    const relation = fc.oneof(relative, anchor, ...(exists ? [order] : []));
    return fc.array(relation, { maxLength: 20 }).map((relations) => ({ network: network(names, relations), times }));
  });

describe('soundness on generated true timelines', () => {
  it('stays feasible and keeps the true times inside every bound', async () => {
    await fc.assert(
      fc.property(truthfulNetwork, ({ network: n, times }) => {
        const solution = solve(n);
        expect(solution.consistent).toBe(true);
        n.events.forEach((a, i) => {
          const window = absoluteWindow(solution, a.id);
          if (window.status === 'absolute') {
            const { min, max } = window.bounds;
            if (min !== null) expect(times[i]!).toBeGreaterThanOrEqual(min);
            if (max !== null) expect(times[i]!).toBeLessThanOrEqual(max);
          }
          n.events.forEach((b, j) => {
            const relative = relativeWindow(solution, a.id, b.id);
            if (relative.status !== 'related') return;
            const { min, max } = relative.bounds;
            if (min !== null) expect(times[j]! - times[i]!).toBeGreaterThanOrEqual(min);
            if (max !== null) expect(times[j]! - times[i]!).toBeLessThanOrEqual(max);
          });
        });
      }),
      { numRuns: RUNS },
    );
  });
});

describe('structural properties', () => {
  it('every reported conflict is infeasible and inclusion-minimal', async () => {
    let seen = 0;
    await fc.assert(
      fc.property(arbitraryNetwork(5, 10), (n) => {
        for (const component of solve(n).components) {
          const conflict = component.conflict;
          if (!conflict) continue;
          seen++;
          const members = n.statements.filter((s) => conflict.statementIds.includes(s.id));
          expect(solve({ ...n, statements: members }).consistent).toBe(false);
          for (const left of members) {
            expect(solve({ ...n, statements: members.filter((s) => s !== left) }).consistent).toBe(true);
          }
          expect(new Set(conflict.cycle.map((e) => e.statementId))).toEqual(new Set(conflict.statementIds));
          expect(conflict.total).toBeLessThan(0);
        }
      }),
      { numRuns: RUNS },
    );
    expect(seen).toBeGreaterThan(50);
  });

  it('incremental additions agree with a full solve', async () => {
    let fast = 0;
    await fc.assert(
      fc.property(arbitraryNetwork(6, 10), (n) => {
        let current = solve({ ...n, statements: [] });
        for (let i = 0; i < n.statements.length; i++) {
          const prefix = { ...n, statements: n.statements.slice(0, i + 1) };
          const full = solve(prefix);
          const quick = tighten(current, n.statements[i]!);
          if (quick) {
            fast++;
            expect(quick.consistent).toBe(full.consistent);
            expect(quick.componentOf).toEqual(full.componentOf);
            expect(quick.components.map((c) => [c.anchored, c.consistent])).toEqual(
              full.components.map((c) => [c.anchored, c.consistent]),
            );
            if (full.consistent) expect(quick.distances).toEqual(full.distances);
          }
          current = quick ?? full;
        }
      }),
      { numRuns: RUNS },
    );
    expect(fast).toBeGreaterThan(500);
  });

  it('the fast path does not modify the previous solution', () => {
    const before = solve(network(['A', 'B'], [difference('A', 'B', 0, 10)]));
    const copy = before.distances.slice();
    tighten(before, statement('s9', difference('A', 'B', 2, 3)));
    expect(before.distances).toEqual(copy);
    expect(before.graph.edges).toHaveLength(2);
  });

  it('does not depend on statement order', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(5, 8), (n) => {
        const forward = solve(n);
        const backward = solve({ ...n, statements: [...n.statements].reverse() });
        expect(backward.consistent).toBe(forward.consistent);
        if (forward.consistent) expect(backward.distances).toEqual(forward.distances);
      }),
      { numRuns: RUNS },
    );
  });

  it('translating all anchors translates all absolute windows', async () => {
    await fc.assert(
      fc.property(truthfulNetwork, fc.integer({ min: -500, max: 500 }), ({ network: n }, shift) => {
        const moved: Network = {
          ...n,
          statements: n.statements.map((s) =>
            s.relation.kind === 'at' ? { ...s, relation: { ...s.relation, time: s.relation.time + shift } } : s,
          ),
        };
        const a = solve(n);
        const b = solve(moved);
        for (const e of n.events) {
          const wa = absoluteWindow(a, e.id);
          const wb = absoluteWindow(b, e.id);
          expect(wb.status).toBe(wa.status);
          if (wa.status === 'absolute' && wb.status === 'absolute') {
            expect(wb.bounds.min).toBe(wa.bounds.min === null ? null : wa.bounds.min + shift);
            expect(wb.bounds.max).toBe(wa.bounds.max === null ? null : wa.bounds.max + shift);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('compiles at most two edges per statement', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(), (n) => {
        expect(compile(n).edges.length).toBeLessThanOrEqual(2 * n.statements.length);
      }),
    );
  });
});

describe('dragging windows', () => {
  it('accepts every value inside the window and rejects just outside', async () => {
    await fc.assert(
      fc.property(truthfulNetwork, fc.nat(), fc.nat(), ({ network: n }, pick, offset) => {
        const solution = solve(n);
        const anchored = n.events.filter((e) => absoluteWindow(solution, e.id).status === 'absolute');
        if (anchored.length === 0) return;
        const event = anchored[pick % anchored.length]!;
        const start = startDrag(n, event.id, { kind: 'absolute' });
        if (!start.ok) throw new Error(start.reason);
        const { min, max } = start.session.allowed;
        const inside = [min, max].filter((v): v is number => v !== null);
        if (min !== null && max !== null) inside.push(min + (offset % (max - min + 1)));
        for (const value of inside) expect(previewDrag(n, start.session, value).valid).toBe(true);
        if (min !== null) expect(previewDrag(n, start.session, min - 1).valid).toBe(false);
        if (max !== null) expect(previewDrag(n, start.session, max + 1).valid).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
