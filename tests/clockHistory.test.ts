import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clockHistory, errorBetween, formatSpan, shortfall, solve, type Network, type Relation } from '../src/engine';
import { bandOf, describeError, describeSpan, errorScale, historySpan, setBy } from '../src/interaction/clockHistory';
import { draftErrors, draftFrom, emptyDraft, relationFrom } from '../src/interaction/statementDraft';

const DAY = 1440;

const caseOf = (relations: Relation[], drift: Network['clocks'][0]['drift'] = { seconds: 60, per: 'day' }): Network => ({
  events: [{ id: 'e1', name: 'Door' }, { id: 'e2', name: 'Van' }],
  clocks: [{ id: 'c1', name: 'Camera', drift }],
  statements: relations.map((relation, i) => ({ id: `s${i + 1}`, description: '', relation, enabled: true, origin: 'user' })),
});
const historyOf = (network: Network) => clockHistory(network, solve(network), 'c1')!;
const known = (min: number, max: number, at?: number): Relation => ({ kind: 'offset', clock: 'c1', min, max, ...(at !== undefined && { at }) });

describe('wording', () => {
  it('rounds errors outwards to whole seconds', () => {
    expect(describeError({ min: 3.501, max: 5 })).toBe('3 min 30 sec to 5 min fast');
    expect(describeError({ min: 1 / 3, max: 1 / 3 + 1e-12 })).toBe('exactly 20 sec fast');
    expect(describeError({ min: -0.51, max: 0.51 })).toBe('between 31 sec slow and 31 sec fast');
    expect(describeError({ min: null, max: -2 })).toBe('at least 2 min slow');
    expect(describeError({ min: 0, max: 0 })).toBe('exactly right');
  });

  it('gives long gaps in days', () => {
    expect([59, 60, DAY, 7 * DAY + 1, -DAY - 61].map(formatSpan)).toEqual(['59 min', '1 h', '1 d', '7 d 1 min', '−1 d 1 h 1 min']);
    expect(describeSpan({ min: DAY, max: DAY })).toBe('1 d');
    expect(describeSpan({ min: null, max: null })).toBe('any length of time');
  });
});

describe('the band', () => {
  it('widens at the rate from a known error, and closes on the next', () => {
    // Exactly 4 min fast on day 1 and exactly 6 on day 5: 2 min gained of the 4 allowed.
    const history = historyOf(caseOf([known(4, 4, 0), known(6, 6, 4 * DAY)]));
    expect(bandOf(history, [0, 4 * DAY])).toEqual([
      { time: 0, min: 4, max: 4 },
      { time: DAY, min: 3, max: 5 },
      { time: 3 * DAY, min: 5, max: 7 },
      { time: 4 * DAY, min: 6, max: 6 },
    ]);
    expect(setBy(history, DAY / 2)).toEqual({ least: 's1', most: 's1' });
    expect(setBy(history, 2 * DAY)).toEqual({ least: 's2', most: 's1' });
  });

  it('bends where a limit for the whole time cuts across it', () => {
    const history = historyOf(caseOf([known(4, 4, 0), known(3, 6)]));
    expect(bandOf(history, [0, 4 * DAY])).toEqual([
      { time: 0, min: 4, max: 4 },
      { time: DAY, min: 3, max: 5 },
      { time: 2 * DAY, min: 3, max: 6 },
      { time: 4 * DAY, min: 3, max: 6 },
    ]);
    expect(setBy(history, 3 * DAY)).toEqual({ least: null, most: null });
  });

  it('matches the possible error between its corners as well as at them', async () => {
    const moment = fc.record({ at: fc.integer({ min: 0, max: 5 * DAY }), min: fc.integer({ min: -9, max: 9 }), width: fc.integer({ min: 0, max: 9 }) });
    await fc.assert(
      fc.property(fc.array(moment, { minLength: 1, maxLength: 5 }), fc.option(fc.integer({ min: -9, max: 9 })), fc.nat(5 * DAY), (seen, floor, at) => {
        const relations = seen.map((m) => known(m.min, m.min + m.width, m.at));
        const network = caseOf(floor === null ? relations : [...relations, known(floor, 40)]);
        const history = clockHistory(network, solve(network), 'c1');
        if (!history) return;
        const band = bandOf(history, [0, 5 * DAY]);
        const next = Math.max(1, band.findIndex((p) => p.time >= at));
        const [a, b] = [band[next - 1]!, band[next]!];
        const share = b.time === a.time ? 0 : (at - a.time) / (b.time - a.time);
        const real = errorBetween(history, at);
        expect(a.min! + share * (b.min! - a.min!)).toBeCloseTo(real.min!, 6);
        expect(a.max! + share * (b.max! - a.max!)).toBeCloseTo(real.max!, 6);
      }),
    );
  });

  it('says how far two checks miss by when that is under a minute, and never more', async () => {
    // 4 min fast, then 6 min fast 4 days later at 25 sec a day: 2 min gained, 100 sec allowed.
    const near = historyOf(caseOf([known(4, 4, 0), known(6, 6, 4 * DAY)], { seconds: 25, per: 'day' }));
    expect(shortfall(near) * 60).toBeCloseTo(20, 6);
    expect(shortfall(historyOf(caseOf([known(4, 4, 0), known(6, 6, 4 * DAY)], { seconds: 30, per: 'day' })))).toBe(0);

    const moment = fc.record({ at: fc.integer({ min: 0, max: 5 * DAY }), ahead: fc.integer({ min: -6, max: 6 }) });
    await fc.assert(
      fc.property(fc.array(moment, { minLength: 2, maxLength: 5 }), fc.integer({ min: 1, max: 300 }), (seen, seconds) => {
        const network = caseOf(seen.map((m) => known(m.ahead, m.ahead, m.at)), { seconds, per: 'day' });
        const history = clockHistory(network, solve(network), 'c1');
        if (history) expect(shortfall(history)).toBeLessThan(1.01);
      }),
    );
  });

  it('has no span when nothing ties the clock to the true time', () => {
    const read = (event: string, shown: number): Relation => ({ kind: 'reading', event, clock: 'c1', shown, early: 0, late: 1 });
    const history = historyOf(caseOf([read('e1', 100), read('e2', 200)]));
    expect(historySpan(history)).toBeNull();
    expect(history.steps[0]!.drift).toBeGreaterThan(0);
  });

  it('includes zero on its scale only when that is near', () => {
    const scale = (min: number, max: number) => {
      const history = historyOf(caseOf([known(min, max, 0)]));
      return errorScale(bandOf(history, historySpan(history)!), history);
    };
    expect(scale(2, 6).ticks).toContain(0);
    expect(scale(120, 122).ticks).not.toContain(0);
    expect(scale(120, 122).ticks.length).toBeGreaterThan(2);
  });
});

describe('an error known at one moment', () => {
  it('goes to the form and back', () => {
    for (const relation of [known(4, 5, 540), known(-5, -4, 3 * DAY + 1), known(4, 5)]) {
      expect(relationFrom(draftFrom(relation))).toEqual(relation);
    }
  });

  it('needs a time only when it is for one moment', () => {
    const clocks = [{ id: 'c1', name: 'Camera' }];
    const draft = { ...emptyDraft, kind: 'offset' as const, clockId: 'c1', lo: '4', hi: '5', clock: '25:00' };
    expect(draftErrors({ ...draft, when: 'always' }, [], clocks)).toEqual({});
    expect(draftErrors({ ...draft, when: 'moment' }, [], clocks)).toHaveProperty('clock');
  });
});
