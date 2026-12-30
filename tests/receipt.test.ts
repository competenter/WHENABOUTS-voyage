import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { absoluteWindow, solve, type Bounds, type Network } from '../src/engine';
import { changedTimes, changeText } from '../src/interaction/receipt';
import { arbitraryNetwork, at, between, network } from './helpers';

const say = ({ min, max }: Bounds) => `${min} to ${max}`;
const told = (before: Network, after: Network) => {
  const changes = changedTimes(after, solve(before), solve(after));
  return changes.map((c) => changeText(c, c.eventId, say, String));
};

describe('what a change did', () => {
  const base = network(['A', 'B', 'C'], [at('A', 100), between('A', 'B', 10, 20), between('A', 'C', 5, 9)]);

  it('names only the events whose times moved, and which end', () => {
    expect(told(base, network(['A', 'B', 'C'], [at('A', 100), between('A', 'B', 10, 15), between('A', 'C', 5, 9)]))).toEqual(['B now ends at 115, was 120.']);
    expect(told(base, network(['A', 'B', 'C'], [at('A', 100), between('A', 'B', 12, 20), between('A', 'C', 5, 9)]))).toEqual(['B now starts at 112, was 110.']);
    expect(told(base, network(['A', 'B', 'C'], [at('A', 100), between('A', 'B', 11, 12), between('A', 'C', 5, 9)]))).toEqual(['B is now 111 to 112, was 110 to 120.']);
  });

  it('says when times are lost, gained or cannot be had', () => {
    const loose = network(['A', 'B', 'C'], [at('A', 100), between('A', 'C', 5, 9)]);
    expect(told(base, loose)).toEqual(['B has no possible times now, was 110 to 120.']);
    expect(told(loose, base)).toEqual(['B is now 110 to 120.']);
    const wrong = network(['A', 'B', 'C'], [at('A', 100), between('A', 'B', 10, 20), between('A', 'C', 5, 9), at('B', 90)]);
    expect(told(base, wrong)).toContain('No time fits B now.');
  });

  it('says nothing where there was nothing to compare with, or of a new event', () => {
    expect(changedTimes(base, null, solve(base))).toEqual([]);
    const more = network(['A', 'B', 'C', 'D'], [at('A', 100), between('A', 'B', 10, 20), between('A', 'C', 5, 9), at('D', 7)]);
    expect(told(base, more)).toEqual([]);
  });

  it('agrees with the engine about which events changed', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(), fc.nat(), (before, pick) => {
        fc.pre(before.statements.length > 0);
        const off = before.statements[pick % before.statements.length]!.id;
        const after = { ...before, statements: before.statements.filter((s) => s.id !== off) };
        const [a, b] = [solve(before), solve(after)];
        const moved = new Set(changedTimes(after, a, b).map((c) => c.eventId));
        for (const { id } of after.events) {
          const same = JSON.stringify(absoluteWindow(a, id)) === JSON.stringify(absoluteWindow(b, id));
          if (same) expect(moved.has(id)).toBe(false);
          else if (absoluteWindow(a, id).status !== absoluteWindow(b, id).status || absoluteWindow(b, id).status === 'absolute') expect(moved.has(id)).toBe(true);
        }
      }),
    );
  });
});
