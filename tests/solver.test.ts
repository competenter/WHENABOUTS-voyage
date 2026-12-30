import { describe, expect, it } from 'vitest';
import {
  absoluteWindow,
  compile,
  formatTime,
  relationError,
  relativeWindow,
  solve,
  toMinutes,
  type Network,
  type Relation,
} from '../src/engine';
import { at, between, difference, network, statement } from './helpers';

const window = (n: Network, id: string) => absoluteWindow(solve(n), id);
const rel = (n: Network, a: string, b: string) => relativeWindow(solve(n), a, b);
const related = (min: number | null, max: number | null) => ({ status: 'related', bounds: { min, max } });
const absolute = (min: number | null, max: number | null) => ({ status: 'absolute', bounds: { min, max } });

describe('compilation', () => {
  const edgesOf = (relation: Relation) => {
    const { graph } = { graph: compile(network(['A', 'B'], [relation])) };
    return graph.edges.map((e) => `${graph.nodes[e.from]}>${graph.nodes[e.to]}:${e.weight}`);
  };

  it('gets the direction of both inequalities right', () => {
    // 10 <= t(B) - t(A) <= 20
    expect(edgesOf(between('A', 'B', 10, 20))).toEqual(['A>B:20', 'B>A:-10']);
  });

  it('compiles every statement type', () => {
    expect(edgesOf({ kind: 'before', first: 'A', second: 'B' })).toEqual(['B>A:-1']);
    expect(edgesOf({ kind: 'after', subject: 'A', reference: 'B' })).toEqual(['A>B:-1']);
    expect(edgesOf({ kind: 'exactly', reference: 'A', target: 'B', minutes: 7 })).toEqual(['A>B:7', 'B>A:-7']);
    expect(edgesOf(difference('A', 'B', null, -3))).toEqual(['A>B:-3']);
    expect(edgesOf(at('B', 600))).toEqual(['@origin>B:600', 'B>@origin:-600']);
  });

  it('never produces a negative zero weight', () => {
    const weights = compile(network(['A', 'B'], [between('A', 'B', 0, 0)])).edges.map((e) => e.weight);
    expect(weights.every((w) => Object.is(w, 0))).toBe(true);
  });

  it('skips disabled statements and rejects unknown events', () => {
    const n = network(['A', 'B'], []);
    n.statements.push(statement('s1', between('A', 'B', 1, 2), false));
    expect(compile(n).edges).toEqual([]);
    expect(() => compile(network(['A'], [between('A', 'Z', 1, 2)]))).toThrow(/unknown event/);
  });

  it('rejects malformed input', () => {
    expect(relationError(between('A', 'B', 5, 4))).toMatch(/minimum/);
    expect(relationError(between('A', 'B', -1, 4))).toMatch(/0 or more/);
    expect(relationError({ kind: 'exactly', reference: 'A', target: 'B', minutes: 1.5 })).toMatch(/whole minutes/);
    expect(relationError(at('A', NaN))).toMatch(/whole minutes/);
    expect(relationError(difference('A', 'B', null, null))).toMatch(/at least one/);
    expect(relationError({ kind: 'before', first: 'A', second: 'A' })).toMatch(/two different/);
  });
});

describe('bounds', () => {
  it('chains simple ordered events', () => {
    const n = network(
      ['A', 'B', 'C'],
      [
        { kind: 'before', first: 'A', second: 'B' },
        { kind: 'before', first: 'B', second: 'C' },
      ],
    );
    expect(rel(n, 'A', 'C')).toEqual(related(2, null));
    expect(rel(n, 'C', 'A')).toEqual(related(null, -2));
  });

  it('intersects multiple overlapping intervals', () => {
    const n = network(['A', 'B'], [between('A', 'B', 0, 30), between('A', 'B', 10, 50), between('A', 'B', 5, 20)]);
    expect(rel(n, 'A', 'B')).toEqual(related(10, 20));
  });

  it('tightens through an indirect path (the example from the brief)', () => {
    const n = network(
      ['A', 'B', 'C', 'D'],
      [
        between('A', 'B', 10, 20),
        { kind: 'before', first: 'C', second: 'D' },
        between('B', 'D', 5, 15),
      ],
    );
    expect(rel(n, 'A', 'D')).toEqual(related(15, 35));
    expect(rel(n, 'A', 'C')).toEqual(related(null, 34));
  });

  it('is unchanged by repeated constraints', () => {
    const once = network(['A', 'B'], [between('A', 'B', 3, 9)]);
    const thrice = network(['A', 'B'], Array(3).fill(between('A', 'B', 3, 9)));
    expect(solve(thrice).distances).toEqual(solve(once).distances);
  });

  it('supports zero-duration relationships', () => {
    const n = network(['A', 'B'], [{ kind: 'exactly', reference: 'A', target: 'B', minutes: 0 }]);
    expect(rel(n, 'A', 'B')).toEqual(related(0, 0));
    expect(solve(n).consistent).toBe(true);
  });

  it('treats before and after as strict at minute precision', () => {
    const together: Relation = { kind: 'exactly', reference: 'A', target: 'B', minutes: 0 };
    expect(solve(network(['A', 'B'], [{ kind: 'before', first: 'A', second: 'B' }, together])).consistent).toBe(false);
    expect(solve(network(['A', 'B'], [{ kind: 'after', subject: 'A', reference: 'B' }, together])).consistent).toBe(false);
    expect(
      solve(network(['A', 'B'], [{ kind: 'before', first: 'A', second: 'B' }, between('A', 'B', 0, 1)])).consistent,
    ).toBe(true);
  });
});

describe('anchors and components', () => {
  it('gives absolute windows from an anchor, forwards and backwards', () => {
    const n = network(['A', 'B', 'C'], [at('B', 600), between('A', 'B', 10, 20), between('B', 'C', 5, 15)]);
    expect(window(n, 'A')).toEqual(absolute(580, 590));
    expect(window(n, 'B')).toEqual(absolute(600, 600));
    expect(window(n, 'C')).toEqual(absolute(605, 615));
  });

  it('gives no clock times to an unanchored timeline', () => {
    const n = network(['A', 'B'], [between('A', 'B', 10, 20)]);
    expect(window(n, 'A')).toEqual({ status: 'unanchored' });
    expect(window(n, 'B')).toEqual({ status: 'unanchored' });
    expect(rel(n, 'A', 'B')).toEqual(related(10, 20));
  });

  it('keeps independent groups apart', () => {
    const n = network(['A', 'B', 'C', 'D'], [at('A', 0), between('A', 'B', 1, 2), between('C', 'D', 3, 4)]);
    expect(rel(n, 'A', 'C')).toEqual({ status: 'independent' });
    expect(window(n, 'C')).toEqual({ status: 'unanchored' });
    expect(window(n, 'B')).toEqual(absolute(1, 2));
  });

  it('relates two separately anchored groups through absolute time', () => {
    const n = network(['A', 'B'], [at('A', 600), at('B', 720)]);
    expect(rel(n, 'A', 'B')).toEqual(related(120, 120));
  });

  it('reports one-sided and fully open windows', () => {
    const n = network(
      ['A', 'B', 'C'],
      [
        at('A', 100),
        { kind: 'before', first: 'A', second: 'B' },
        { kind: 'before', first: 'C', second: 'B' },
      ],
    );
    expect(window(n, 'B')).toEqual(absolute(101, null));
    expect(window(n, 'C')).toEqual(absolute(null, null));
  });

  it('removes a disabled constraint from the result', () => {
    const n = network(['A', 'B'], [between('A', 'B', 0, 30), between('A', 'B', 10, 20)]);
    n.statements[1]!.enabled = false;
    expect(rel(n, 'A', 'B')).toEqual(related(0, 30));
  });
});

describe('time formatting', () => {
  it('round-trips day and clock', () => {
    expect(toMinutes(1, '18:00')).toBe(1080);
    expect(formatTime(toMinutes(3, '07:05')!)).toBe('Day 3 07:05');
    expect(formatTime(-1)).toBe('Day 0 23:59');
    expect(toMinutes(1, '24:00')).toBeNull();
  });
});
