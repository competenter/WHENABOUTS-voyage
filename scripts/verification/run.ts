// npm run verify - checks the solver's answers on random cases.
import { parseArgs } from 'node:util';
import { application } from './adapter';
import { clockNode, contested, counts, nodesOf, ORIGIN, usable, verify, type Case } from './checker';
import { enumerate, enumerateDrift } from './enumerate';
import { clockCase, clocklessCase, driftCase, random, tinyClockCase, tinyClocklessCase, tinyDriftCase } from './generate';
import { errorAt } from './reference';

const { values } = parseArgs({
  options: {
    cases: { type: 'string', default: '10000' },
    'clock-cases': { type: 'string', default: '10000' },
    'drift-cases': { type: 'string', default: '5000' },
    tiny: { type: 'string', default: '600' },
    'tiny-clock': { type: 'string', default: '600' },
    'tiny-drift': { type: 'string', default: '60' },
    seed: { type: 'string', default: '1' },
  },
});

/** Compares with exhaustive search. Above `open`, a difference is taken to have no limit. */
function exhaustively(c: Case, range: number, open: number) {
  const claim = application.solve(c);
  const truth = enumerate(claim.nodes, usable(c), range);
  const fail = (why: string): never => {
    throw new Error(`${why}\n${JSON.stringify(c)}`);
  };
  if (claim.components.every((x) => x.consistent) !== truth.feasible) fail('feasibility differs from exhaustive search');
  if (!truth.feasible) return;
  claim.nodes.forEach((_, a) =>
    claim.nodes.forEach((_, b) => {
      const bound = claim.distance(a, b);
      const seen = truth.greatest[a]![b]!;
      if (bound === Infinity ? seen <= open : seen !== bound) fail(`bound ${a} to ${b} is ${bound}, search found ${seen}`);
    }),
  );
}

/** A clock is inconsistent exactly when no assignment satisfies its own statements. */
function clocksExhaustively(c: Case, range: number) {
  for (const clock of c.clocks ?? []) {
    const own = c.statements.filter((s) => s.enabled && nodesOf(s.relation).includes(clockNode(clock)));
    const nodes = application.solve(c).nodes;
    const searched = !enumerate(nodes, own, range).feasible;
    const reported = application.solve(c).clashes.some((x) => x.clockId === clock);
    if (searched !== reported || searched !== contested(c, clock).length > 0) {
      throw new Error(`clock ${clock}: search says ${searched ? 'in' : ''}consistent, the application disagrees\n${JSON.stringify(c)}`);
    }
  }
}

/** Each bracket against a search over every error the clock could have without that reading. */
function readingsExhaustively(c: Case, range: number, open: number) {
  const nodes = application.solve(c).nodes;
  if (!enumerate(nodes, usable(c), range).feasible) return;
  for (const claim of application.readings(c, ORIGIN)) {
    if (claim.setAside) continue;
    const reading = c.statements.find((s) => s.id === claim.statementId)!;
    if (reading.relation.kind !== 'reading') continue;
    const { clock, event, shown, early, late } = reading.relation;
    const stated = usable(c).filter((s) => nodesOf(s.relation).join() === [ORIGIN, clockNode(clock)].join());
    const basis = stated.length > 0 ? stated : usable(c).filter((s) => s !== reading);
    const node = nodes.indexOf(clockNode(clock));
    const { greatest } = enumerate(nodes, basis, range);
    const most = greatest[0]![node]!;
    const least = 0 - greatest[node]![0]!;
    const max = most > open ? null : shown + late + most;
    const min = least < -open ? null : shown - early + least;
    exhaustiveReadings++;
    if (claim.min !== min || claim.max !== max) {
      throw new Error(`${reading.id} for ${event} is drawn ${claim.min} to ${claim.max}, search found ${min} to ${max}\n${JSON.stringify(c)}`);
    }
  }
}

/** With drift, against every history: a limit may be looser by rounding, never tighter. */
function driftExhaustively(c: Case) {
  const RANGE = c.events.length > 2 ? 7 : 9;
  const claim = application.solve(c);
  const found = enumerateDrift(c, usable(c), 3, RANGE);
  const fail = (why: string): never => {
    throw new Error(`${why}\n${JSON.stringify(c)}`);
  };
  if (!found.feasible) return;
  if (!claim.components.every((x) => x.consistent)) fail('a possible history was judged impossible');
  const nodes = [ORIGIN, ...c.events];
  for (const a of nodes)
    for (const b of nodes) {
      const seen = found.greatest(a, b);
      const bound = claim.distance(claim.nodes.indexOf(a), claim.nodes.indexOf(b));
      if (seen >= RANGE - 1 || bound >= RANGE - 1) continue;
      exhaustiveDrift++;
      // Whole minutes stand for the minute they begin, so a possible gap may span one more.
      if (bound < seen - 1e-6 || bound > seen + 3) fail(`bound ${a} to ${b} is ${bound}, histories reach ${seen}`);
    }
}

/** The band drawn for a drifting clock, against asking which displays were possible at that moment. */
function errorsDirectly(c: Case) {
  const claim = application.solve(c);
  if (!claim.components.every((x) => x.consistent)) return;
  for (const clock of Object.keys(c.rates ?? {})) {
    const history = application.history(c, clock);
    if (!history) continue;
    for (const time of [0, 45]) {
      const said = history.errorAt(time);
      const { min, max } = errorAt(c, clock, time);
      directErrors++;
      if ((said.min ?? -Infinity) > min + 1e-4 || (said.max ?? Infinity) < max - 1e-4) {
        throw new Error(`error of ${clock} at ${time} is given as ${said.min} to ${said.max}, but ${min} to ${max} is possible\n${JSON.stringify(c)}`);
      }
    }
  }
}

let exhaustiveDrift = 0;
let directErrors = 0;
let exhaustiveReadings = 0;
const seed = Number(values.seed);
const rng = random(seed);
// Its own sequence, so that a seed still gives the other cases it always has.
const driftRng = random(seed + 1_000_003);
let exhaustive = 0;
try {
  for (let i = 0; i < Number(values.cases); i++) {
    const { case: c, extra, truth } = clocklessCase(rng);
    verify(c, application, extra, truth);
  }
  for (let i = 0; i < Number(values['clock-cases']); i++) {
    const { case: c, extra, truth } = clockCase(rng);
    verify(c, application, extra, truth);
  }
  for (let i = 0; i < Number(values['drift-cases']); i++) {
    const { case: c, extra, truth, error } = driftCase(driftRng);
    verify(c, application, extra, truth, error);
    if (i % 25 === 0) errorsDirectly(c);
  }
  for (let i = 0; i < Number(values.tiny); i++, exhaustive++) exhaustively(tinyClocklessCase(rng), 20, 9);
  for (let i = 0; i < Number(values['tiny-clock']); i++, exhaustive++) {
    const c = tinyClockCase(rng);
    clocksExhaustively(c, 6);
    // Every finite bound is at most 12, and with no limit the search gets to 14 or more.
    exhaustively(c, 18, 12);
    readingsExhaustively(c, 18, 12);
  }
  for (let i = 0; i < Number(values['tiny-drift']); i++, exhaustive++) {
    const c = tinyDriftCase(driftRng);
    verify(c, application, c.statements[0]!, null);
    driftExhaustively(c);
  }
} catch (error) {
  console.log('CHECK FAILED', error instanceof Error ? error.message : error);
  process.exit(1);
}
console.log('OK', JSON.stringify({ seed, ...counts, exhaustive, exhaustiveReadings, exhaustiveDrift, directErrors }));
