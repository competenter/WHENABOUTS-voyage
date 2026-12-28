// npm run verify:explanations - why each window is what it is, in cases and in
// what-ifs of them, checked against the second solver.
import { parseArgs } from 'node:util';
import { EXAMPLES } from '../resets/examples';
import { historyCase, MISTAKES, random, tinyResetCase } from '../resets/generate';
import { withBystanders } from '../scenarios/check';
import { application } from './adapter';
import { judge, tally, type Explainer } from './check';
import { wrongExplanations } from './wrong';

const { values } = parseArgs({
  options: {
    tiny: { type: 'string', default: '1500' },
    'tiny-drift': { type: 'string', default: '1500' },
    histories: { type: 'string', default: '60' },
    seed: { type: 'string', default: '1' },
    controls: { type: 'boolean', default: true },
  },
  allowNegative: true,
});
const seed = Number(values.seed);

function every(subject: Explainer, tiny: number, tinyDrift: number, runs: number) {
  EXAMPLES.forEach((example, i) => judge(example.case, subject, i));
  const rng = random(seed + 11);
  for (let i = 0; i < tiny + tinyDrift; i++) {
    const c = tinyResetCase(rng, i >= tiny);
    judge(c, subject, i);
    // Several groups of events and clocks, one of them contradicting itself.
    if (i % 10 === 0) judge(withBystanders(c), subject, i);
  }
  for (const pair of [false, true]) {
    const world = random(seed + (pair ? 211 : 223));
    for (const mistake of MISTAKES) {
      for (let i = 0; i < runs; i++) judge(historyCase(world, mistake, i % 3 === 0, pair).case, subject, i);
    }
  }
}

/** The first thing wrong with a subject, or null. */
function objection(subject: Explainer): string | null {
  try {
    every(subject, 300, 300, 4);
    return null;
  } catch (error) {
    return (error as Error).message.split('\n')[0]!;
  }
}

try {
  every(application, Number(values.tiny), Number(values['tiny-drift']), Number(values.histories));
  const checked = { ...tally };
  if (values.controls) {
    let missed = 0;
    for (const { name, subject } of wrongExplanations(application)) {
      const why = objection(subject);
      if (!why) missed++;
      console.log(`${why ? 'caught' : 'MISSED'} | ${name} | ${(why ?? '').slice(0, 100)}`);
    }
    if (missed > 0) throw new Error(`${missed} deliberately wrong explanations were not noticed`);
  }
  console.log('OK', JSON.stringify({ seed, ...checked }));
} catch (error) {
  console.log('CHECK FAILED', error instanceof Error ? error.message : error);
  process.exit(1);
}
