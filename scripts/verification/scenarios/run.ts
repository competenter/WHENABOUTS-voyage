// npm run verify:scenarios - what-if scenarios, checked against the second solver,
// every history of small cases, and histories with a mistake put into them.
import { parseArgs } from 'node:util';
import { fail } from '../resets/check';
import { EXAMPLES } from '../resets/examples';
import { historyCase, MISTAKES, random, tinyResetCase } from '../resets/generate';
import type { ResetCase } from '../resets/model';
import { analyse } from '../resets/reference';
import { application } from './adapter';
import { apart, clean, judge, tally, verdict, without, type Scenarios, type Verdict } from './check';
import { wrongScenarios } from './wrong';

const { values } = parseArgs({
  options: {
    tiny: { type: 'string', default: '2000' },
    'tiny-drift': { type: 'string', default: '2000' },
    plain: { type: 'string', default: '1500' },
    histories: { type: 'string', default: '250' },
    seed: { type: 'string', default: '1' },
    controls: { type: 'boolean', default: true },
  },
  allowNegative: true,
});
const seed = Number(values.seed);

/** The same case with no clock ever reset, which the application solves by another path. */
function neverReset(c: ResetCase): ResetCase {
  const { resets: _, ...rest } = c;
  return {
    ...rest,
    statements: c.statements.map((s) => {
      if (!('clock' in s.relation)) return s;
      const { epoch: __, ...relation } = s.relation as typeof s.relation & { epoch?: string | null };
      return { ...s, relation: 'at' in relation && typeof relation.at === 'string' ? { ...relation, at: undefined } : relation };
    }),
  };
}

const spread = { 'the mistake was noticed': 0, 'went unnoticed': 0, 'second mistake still shown': 0 };

/** Histories that happened, with one statement wrong, or two. */
function histories(subject: Scenarios, runs: number) {
  for (const pair of [false, true]) {
    const world = random(seed + (pair ? 191 : 193));
    for (const mistake of MISTAKES) {
      for (let i = 0; i < runs; i++) {
        const made = historyCase(world, mistake, i % 3 === 0, pair);
        judge(made.case, subject);
        if (!made.mistaken) continue;
        if (clean(analyse(made.case).answer)) {
          spread['went unnoticed']++;
          continue;
        }
        spread['the mistake was noticed']++;
        // Everything else is true, so leaving out the wrong one has to settle it.
        if (!subject.candidates(made.case).includes(made.mistaken)) fail(`${made.mistaken} is wrong and is not offered`, made.case);
        const got = subject.scenario(made.case, made.mistaken);
        if (!got.consistent) fail(`without ${made.mistaken}, which is wrong, something still contradicts`, made.case);
        for (const [event, time] of Object.entries(made.truth)) {
          const window = got.answer.windows[event]!;
          const minute = Math.floor(time);
          if (window.status === 'absolute' && ((window.min ?? -Infinity) > minute || (window.max ?? Infinity) < minute)) {
            fail(`without ${made.mistaken}, the true time of ${event} was ruled out`, made.case);
          }
        }

        // A second mistake: an event stated at a time it did not happen.
        const event = Object.keys(made.truth)[i % Object.keys(made.truth).length]!;
        const wrong = { id: 'm2', relation: { kind: 'at' as const, event, time: made.truth[event]! + 7000 }, enabled: true };
        const both = { ...made.case, statements: [...made.case.statements, wrong] };
        const expected = analyse(without(both, made.mistaken)).answer;
        const found = verdict(subject.scenario(both, made.mistaken), expected);
        if (found) fail(`with two mistakes, ${found[0]}: ${found[1]}`, both);
        if (!clean(expected)) spread['second mistake still shown']++;
      }
    }
  }
}

function every(subject: Scenarios, tiny: number, tinyDrift: number, plain: number, runs: number) {
  for (const example of EXAMPLES) judge(example.case, subject);
  const rng = random(seed + 5);
  for (let i = 0; i < tiny + tinyDrift; i++) {
    const c = tinyResetCase(rng, i >= tiny);
    judge(c, subject, true);
    if (i % 4 === 0) apart(c, subject);
  }
  const other = random(seed + 9);
  for (let i = 0; i < plain; i++) judge(neverReset(tinyResetCase(other, i % 2 === 0)), subject, true);
  histories(subject, runs);
}

/** The first thing wrong with a subject, or null. */
function objection(subject: Scenarios): string | null {
  try {
    every(subject, 250, 250, 100, 12);
    return null;
  } catch (error) {
    return (error as Error).message.split('\n')[0]!;
  }
}

try {
  every(application, Number(values.tiny), Number(values['tiny-drift']), Number(values.plain), Number(values.histories));
  const checked = { ...tally };
  if (values.controls) {
    const caught: Partial<Record<Verdict | 'wrong offer', number>> = {};
    const controls = wrongScenarios(application);
    let missed = 0;
    for (const { name, subject } of controls) {
      const why = objection(subject);
      if (!why) missed++;
      else {
        const kind = (['hidden contradiction', 'unsupported windows', 'wrong in another way'] as const).find((v) => why.includes(v)) ?? 'wrong offer';
        caught[kind] = (caught[kind] ?? 0) + 1;
      }
      console.log(`${why ? 'caught' : 'MISSED'} | ${name} | ${(why ?? '').slice(0, 100)}`);
    }
    if (missed > 0) throw new Error(`${missed} deliberately wrong scenarios were not noticed`);
    console.log('Wrong scenarios, by the first thing objected to:', JSON.stringify(caught));
  }
  console.log('OK', JSON.stringify({ seed, ...checked }));
  console.log('Histories with a mistake:', JSON.stringify(spread));
} catch (error) {
  console.log('CHECK FAILED', error instanceof Error ? error.message : error);
  process.exit(1);
}
