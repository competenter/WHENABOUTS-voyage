import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { solve } from '../src/engine';
import { boundsFor, handleValue, timelineGroups, widen } from '../src/interaction/timelineModel';
import { arbitraryNetwork } from './helpers';

const open = { min: null, max: null };

describe('widening the axis after a pointer drag', () => {
  it('makes room only at an open end that was reached', () => {
    expect(widen([0, 100], 100, { min: 0, max: null })).toEqual([0, 125]);
    expect(widen([0, 100], 0, { min: null, max: 50 })).toEqual([-25, 100]);
    expect(widen([0, 40], 40, open)).toEqual([0, 55]);
  });

  it('stays put away from the ends, or where there is a limit', () => {
    expect(widen([0, 100], 50, open)).toEqual([0, 100]);
    expect(widen([0, 100], 100, { min: 0, max: 80 })).toEqual([0, 100]);
    expect(widen([0, 100], 0, { min: 20, max: null })).toEqual([0, 100]);
  });

  it('never leaves a limit off the axis, so only open ends can be out of reach', async () => {
    await fc.assert(
      fc.property(arbitraryNetwork(5, 7, 2000), (n) => {
        const solution = solve(n);
        for (const { eventIds, mode, domain } of timelineGroups(n, solution, {})) {
          for (const id of eventIds) {
            const bounds = boundsFor(solution, mode, id)!;
            for (const limit of [bounds.min, bounds.max, handleValue(bounds, domain)]) {
              if (limit === null) continue;
              expect(limit).toBeGreaterThan(domain[0]);
              expect(limit).toBeLessThan(domain[1]);
            }
          }
        }
      }),
      { numRuns: 500 },
    );
  });
});
