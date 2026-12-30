import { describe, expect, it } from 'vitest';
import { application } from '../scripts/verification/resets/adapter';
import { difference, misses } from '../scripts/verification/resets/check';
import { EXAMPLES } from '../scripts/verification/resets/examples';
import { historyCase, random, tinyResetCase, type Mistake } from '../scripts/verification/resets/generate';
import { analyse } from '../scripts/verification/resets/reference';

describe('worked examples with resets', () => {
  it.each(EXAMPLES)('$name', (example) => {
    expect(misses(application(example.case), example.expected)).toBeNull();
  });
});

describe('against the second solver', () => {
  it.each([false, true])('agrees on small cases (drifting: %s)', (drift) => {
    const r = random(drift ? 12 : 11);
    for (let i = 0; i < 300; i++) {
      const c = tinyResetCase(r, drift);
      expect(difference(application(c), analyse(c).answer), JSON.stringify(c)).toBeNull();
    }
  });

  it.each<Mistake>(['none', 'wrong check', 'misdated reset', 'wrong side'])('agrees on whole histories with: %s', (mistake) => {
    const r = random(31);
    for (let i = 0; i < 60; i++) {
      const { case: c } = historyCase(r, mistake, i % 3 === 0);
      expect(difference(application(c), analyse(c).answer), JSON.stringify(c)).toBeNull();
    }
  });
});
