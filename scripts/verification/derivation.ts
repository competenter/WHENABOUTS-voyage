// npm run verify:drift - checks the equations in docs/design/clock-drift.md without the application.
import { parseArgs } from 'node:util';
import { enumerateDrift } from './enumerate';
import { driftCase, random, tinyDriftCase } from './generate';
import { clockNode, ORIGIN, shownApart, type Case, type Rate } from './meaning';
import { extremeHistory, faultIn, furthest, solveReference } from './reference';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: '1' },
    pairs: { type: 'string', default: '20000' },
    tiny: { type: 'string', default: '200' },
    cases: { type: 'string', default: '2000' },
  },
});
const rng = random(Number(values.seed));
const { int, pick } = rng;
const PERIOD = { hour: 3600n, day: 86_400n, week: 604_800n };

/** The design's formula in exact arithmetic: shown / (1 - p), or shown / (1 + p) when negative, rounded up. */
function formula(shown: number, { seconds, per }: Rate): number {
  const top = BigInt(shown) * PERIOD[per];
  const bottom = PERIOD[per] + (shown < 0 ? 1n : -1n) * BigInt(seconds);
  const down = top / bottom;
  return Number(top > 0n && top % bottom !== 0n ? down + 1n : down);
}

function fail(why: string, c: unknown): never {
  console.log('CHECK FAILED', why, JSON.stringify(c));
  process.exit(1);
}

const tally = { pairs: 0, tooTight: 0, histories: 0, limitsTried: 0, tinyFeasible: 0, tinyInfeasible: 0, honest: 0, windows: 0, realHistories: 0, mostRounding: 0 };

// 1. One pair of sightings: the formula, against asking about each whole-minute gap.
for (let i = 0; i < Number(values.pairs); i++) {
  const per = pick(['hour', 'day', 'week'] as const);
  const rate: Rate = { seconds: int(1, Number(PERIOD[per]) / pick([2, 24, 1000])), per };
  const size = pick([5, 2000, 1_000_000, 1_000_000_000]);
  const shown = int(-size, size);
  tally.pairs++;
  if (furthest(shown, rate, 'whole') !== formula(shown, rate)) fail('pair formula', { shown, rate });
  // The rate taken against displayed time instead: shown * (1 + p). How often would it rule out something possible?
  const p = rate.seconds / Number(PERIOD[per]);
  if (Math.ceil(shown + Math.abs(shown) * p) < furthest(shown, rate, 'real') - 1e-6) tally.tooTight++;
}

// 2. Whole small cases, against every history on a grid that holds each limit exactly.
for (let i = 0; i < Number(values.tiny); i++) {
  const c = tinyDriftCase(rng);
  const real = solveReference(c, 'real');
  const whole = solveReference(c, 'whole');
  const RANGE = c.events.length > 2 ? 7 : 9;
  const found = enumerateDrift(c, real.usable, 3, RANGE);
  const sound = [...c.events, ...c.clocks!.map(clockNode)].every((node) => real.sound(node));
  if (found.feasible !== sound) fail('feasibility differs from trying every history', c);
  if (!sound) {
    tally.tinyInfeasible++;
    continue;
  }
  tally.tinyFeasible++;
  for (const a of [ORIGIN, ...c.events]) for (const b of [ORIGIN, ...c.events]) {
    const limit = real.greatest(a, b);
    const seen = found.greatest(a, b);
    // Near the edge of the grid a limit cannot be told from none.
    if (seen >= RANGE - 1 || limit >= RANGE - 1) continue;
    tally.limitsTried++;
    if (Math.abs(limit - seen) > 1e-6) fail(`${a} to ${b}: limit ${limit}, histories reach ${seen}`, c);
    if (whole.sound(a) && whole.sound(b) && whole.greatest(a, b) < seen - 1e-6) fail(`${a} to ${b}: rounding excludes ${seen}`, c);
  }
}

// 3. Larger cases: a real history reaches each limit, and true histories are never ruled out.
for (let i = 0; i < Number(values.cases); i++) {
  const { case: c, truth } = driftCase(rng);
  const real = solveReference(c, 'real');
  const whole = solveReference(c, 'whole');
  if (truth) {
    tally.honest++;
    if (whole.contested.size > 0 || !c.events.every((e) => whole.sound(e))) fail('a true history was judged impossible', c);
    for (const a of [ORIGIN, ...c.events]) for (const b of [ORIGIN, ...c.events]) {
      tally.windows++;
      if (truth(b) - truth(a) > whole.greatest(a, b) + 1e-6) fail(`the true gap ${a} to ${b} was ruled out`, c);
    }
  }
  if (![...c.events, ...c.clocks!.map(clockNode)].every((node) => real.sound(node))) continue;
  const from = pick([ORIGIN, ...c.events]);
  const to = pick([ORIGIN, ...c.events]);
  const history = from === to ? null : extremeHistory(c, from, to);
  if (!history) continue;
  tally.realHistories++;
  const fault = faultIn(c, history);
  if (fault) fail(`history from ${from} to ${to}: ${fault}`, c);
  const reached = history.time(to) - history.time(from);
  if (Math.abs(reached - real.greatest(from, to)) > 1e-4) fail(`history does not reach the limit ${from} to ${to}`, c);
  const rounding = whole.greatest(from, to) - reached;
  if (rounding < -1e-4) fail('rounding made a limit tighter', c);
  tally.mostRounding = Math.max(tally.mostRounding, rounding);
}

// 4. One gap worked by hand: 2 minutes shown, losing up to half a minute a minute, is up to 4 true minutes.
const { least, scale } = shownApart(3, { seconds: 1800, per: 'hour' });
const example: Case = {
  events: ['e1', 'e2'],
  clocks: ['k1'],
  rates: { k1: { seconds: 1800, per: 'hour' } },
  statements: [0, 2].map((shown, i) => ({ id: `s${i + 1}`, enabled: true, relation: { kind: 'reading', event: `e${i + 1}`, clock: 'k1', shown, early: 0, late: 0 } })),
};
tally.histories = enumerateDrift(example, example.statements, 3, 9).greatest('e1', 'e2');
if (least / scale !== 1.5 || tally.histories !== 4) fail('worked example', { least, scale, reached: tally.histories });

console.log('OK', JSON.stringify({ seed: Number(values.seed), ...tally }));
