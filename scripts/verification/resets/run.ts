// npm run verify:resets - clocks that are reset, checked against answers worked
// by hand, a second solver, and every history of small cases. The application
// has to give the hand answers and agree with the second solver throughout.
import { parseArgs } from 'node:util';
import { application } from './adapter';
import { counts, difference, fail, misses, searched, witnessed } from './check';
import { EXAMPLES } from './examples';
import { MISREADINGS } from './faults';
import { historyCase, MISTAKES, random, tinyResetCase, type Mistake } from './generate';
import type { Answer, ResetCase, Subject } from './model';
import { analyse, reference } from './reference';

const { values } = parseArgs({
  options: {
    tiny: { type: 'string', default: '3000' },
    'tiny-drift': { type: 'string', default: '6000' },
    histories: { type: 'string', default: '1500' },
    others: { type: 'string', default: '500' },
    seed: { type: 'string', default: '1' },
  },
});
const seed = Number(values.seed);

/** The first thing wrong with a subject: a worked answer it misses, or a small case it gets wrong. */
function objection(subject: Subject, tiny: number, tinyDrift: number): string | null {
  for (const example of EXAMPLES) {
    const why = misses(subject(example.case), example.expected);
    if (why) return `${example.name}: ${why}`;
  }
  const rng = random(seed);
  for (let i = 0; i < tiny + tinyDrift; i++) {
    const c = tinyResetCase(rng, i >= tiny);
    try {
      searched(c, subject(c), analyse(c).left);
    } catch (error) {
      return `case ${i}: ${(error as Error).message.split('\n')[0]}`;
    }
  }
  return null;
}

let histories = 0;
let compared = 0;

function agrees(c: ResetCase, expected: Answer) {
  let why: string | null;
  try {
    why = difference(application(c), expected);
  } catch (error) {
    why = `it threw ${(error as Error).message.split('\n')[0]}`;
  }
  if (why) fail(`the application differs: ${why}`, c);
  compared++;
}

/** The histories run in full, with one clock reset. */
const FIRST: readonly Mistake[] = ['none', 'wrong check', 'misdated reset', 'wrong side'];
const isolation: Record<string, { cases: number; detected: number; windows: number; kept: number }> = {};

try {
  for (const example of EXAMPLES) {
    const analysis = analyse(example.case);
    const why = misses(analysis.answer, example.expected);
    if (why) fail(`${example.name}: ${why}`, example.case);
    witnessed(example.case, analysis);
    const own = misses(application(example.case), example.expected);
    if (own) fail(`the application, ${example.name}: ${own}`, example.case);
    agrees(example.case, analysis.answer);
  }

  const rng = random(seed);
  for (let i = 0; i < Number(values.tiny) + Number(values['tiny-drift']); i++) {
    const c = tinyResetCase(rng, i >= Number(values.tiny));
    const analysis = analyse(c);
    witnessed(c, analysis);
    searched(c, analysis.answer, analysis.left);
    agrees(c, analysis.answer);
  }

  // Histories that happened: nothing true may be called a clash or ruled out.
  // With one mistake that is noticed, no window shown may leave out the truth.
  // Done with the camera alone reset, then with both clocks.
  for (const pair of [false, true]) {
    const world = random(seed + (pair ? 79 : 77));
    for (const mistake of MISTAKES) {
      const tally = (isolation[pair ? `both reset, ${mistake}` : mistake] = { cases: 0, detected: 0, windows: 0, kept: 0 });
      const runs = Number(!pair && FIRST.includes(mistake) ? values.histories : values.others);
      for (let i = 0; i < runs; i++) {
        const made = historyCase(world, mistake, i % 3 === 0, pair);
        if (made.mistake !== mistake) continue;
        histories++;
        const answer = reference(made.case);
        agrees(made.case, answer);
        const detected = answer.clashing.length + answer.setAside.length + answer.conflicted.length + answer.withheld.length > 0;
        if (mistake === 'none' && detected) fail('a true history was judged impossible', made.case);
        tally.cases++;
        if (mistake !== 'none' && !detected) continue;
        if (detected) tally.detected++;
        for (const [event, time] of Object.entries(made.truth)) {
          const window = answer.windows[event]!;
          tally.windows++;
          if (window.status !== 'absolute') continue;
          tally.kept++;
          const minute = Math.floor(time);
          if ((window.min ?? -Infinity) > minute || (window.max ?? Infinity) < minute) {
            fail(`the true time of ${event} was ruled out, with mistake: ${mistake}`, made.case);
          }
        }
      }
    }
  }

  const missed = MISREADINGS.filter((fault) => {
    const why = objection(fault.subject, 800, 200);
    console.log(`${why ? 'caught' : 'MISSED'} | ${fault.name} | ${(why ?? '').slice(0, 100)}`);
    return !why;
  });
  if (missed.length > 0) throw new Error(`${missed.length} deliberate mistakes were not noticed`);
  // The second solver must agree with itself when nothing is misread.
  for (const example of EXAMPLES) {
    const why = difference(reference(example.case), reference(structuredClone(example.case)));
    if (why) fail(why, example.case);
  }
} catch (error) {
  console.log('CHECK FAILED', error instanceof Error ? error.message : error);
  process.exit(1);
}
console.log('OK', JSON.stringify({ seed, examples: EXAMPLES.length, histories, compared, misreadings: MISREADINGS.length, ...counts }));
console.log('With one mistake, among the cases where it was noticed:', JSON.stringify(isolation));
