import { writeFileSync } from 'node:fs';
import os from 'node:os';
import {
  boundChain,
  boundsWithoutEach,
  compile,
  epochsOf,
  explainConflict,
  ORIGIN,
  readingRanges,
  solve,
  type Network,
  type Statement,
} from '../src/engine';
import { dependsOn } from '../src/interaction/clockView';
import { consequences, removeReset, suggestedSides } from '../src/interaction/resets';
import { chartOf, partView } from '../src/interaction/resetView';
import { disputes, timelineGroups } from '../src/interaction/timelineModel';
import { resetSizeProblem } from '../src/persistence/schema';
import { AT_LIMITS, generate, shape } from './reset-cases';

function time(run: () => unknown, repeats: number): number {
  run(); // warm-up
  const samples = Array.from({ length: repeats }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return samples.sort((a, b) => a - b)[Math.floor(repeats / 2)]!;
}

/** The app holds at most 200 events, 20 clocks and 2,000 statements. */
const SHAPES = [
  shape(200, 500, 1, 0),
  shape(200, 500, 1, 4),
  shape(200, 500, 1, 20),
  shape(200, 500, 1, 40),
  shape(200, 800, 1, 100),
  shape(200, 500, 5, 3),
  shape(200, 500, 20, 2),
  shape(200, 500, 20, 5),
  shape(200, 2000, 5, 20),
  shape(200, 2000, 1, 100),
  ...AT_LIMITS,
  // Beyond the limits, which is why they are where they are.
  shape(200, 2000, 5, 20, 200),
  shape(200, 2000, 5, 20, 500),
  shape(200, 2000, 5, 40),
];

const rows = SHAPES.flatMap((size) =>
  [false, true].map((drift) => {
    const { network, times, plan } = generate({ ...size, drift });
    const solution = solve(network);
    if (!solution.consistent || solution.clashes.length > 0) throw new Error(`should be consistent: ${JSON.stringify(size)} ${drift}`);
    const clock = network.clocks[0]!;
    const repeats = network.statements.length > 1000 || size.resets * size.clocks >= 100 ? 3 : 7;
    const ms = (run: () => unknown) => time(run, repeats).toFixed(0);
    const last = `e${size.events - 1}`;

    /** An error that cannot be true beside what the middle part already says. */
    const middle = Math.floor(size.resets / 2);
    const badPart: Network = {
      ...network,
      statements: [
        ...network.statements,
        ...[50, 80].map((far, k): Statement => ({
          id: `w${k}`, description: '', enabled: true, origin: 'user',
          relation: {
            kind: 'offset', clock: clock.id, min: plan[0]!.ahead[middle]! + far, max: plan[0]!.ahead[middle]! + far,
            ...(middle > 0 && { epoch: clock.resets![middle - 1]!.id }),
          },
        })),
      ],
    };
    const bad = solve(badPart);
    if (bad.clashes.length === 0 && bad.consistent) throw new Error('expected a contradiction');

    /** The last reset said to have been a day before it was, which its order with the readings forbids. */
    const wrongTime: Network | null = clock.resets
      ? {
          ...network,
          statements: network.statements.map((s) =>
            s.relation.kind === 'within' && s.relation.event === clock.resets!.at(-1)!.event
              ? { ...s, relation: { ...s.relation, min: s.relation.min! - 1440, max: s.relation.max! - 1440 } }
              : s,
          ),
        }
      : null;

    return {
      events: size.events,
      statements: network.statements.length,
      clocks: size.clocks,
      'resets each': size.resets,
      'extra checks': size.checks,
      error: drift ? 'drifts' : 'constant',
      nodes: compile(network).nodes.length,
      allowed: resetSizeProblem(network) ? 'no' : 'yes',
      solve: ms(() => solve(network)),
      'one bad part': ms(() => solve(badPart)),
      'bad reset time': wrongTime ? ms(() => solve(wrongTime)) : '–',
      'explain clash': bad.clashes[0] ? ms(() => explainConflict(bad.clashes[0]!.conflicts[0]!, bad.graph.nodes, badPart)) : '–',
      'explain window': ms(() => {
        for (const side of ['earliest', 'latest'] as const) {
          const steps = boundChain(solution, ORIGIN, last, side)?.steps ?? [];
          boundsWithoutEach(network, ORIGIN, last, steps.map((step) => step.statementId));
        }
      }),
      'timeline': ms(() => {
        timelineGroups(network, solution, {});
        readingRanges(network, solution);
        disputes(network, solution);
      }),
      'open clock': ms(() => {
        if (clock.resets) {
          chartOf(solution, clock, epochsOf(clock).map((epoch) => partView(network, solution, epoch)));
        }
        dependsOn(network, solution, clock.id);
      }),
      'open reset form': ms(() => suggestedSides(network, clock.id, size.resets, { min: times.at(-1)!, max: times.at(-1)! })),
      'preview removal': clock.resets
        ? ms(() => consequences(network, removeReset(network, clock.id, clock.resets![middle]!.id).network))
        : '–',
    };
  }),
);

const keys = Object.keys(rows[0]!) as (keyof (typeof rows)[number])[];
const table = [
  `| ${keys.join(' | ')} |`,
  `|${keys.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${keys.map((k) => r[k]).join(' | ')} |`),
].join('\n');
const header = `Median times in milliseconds. ${os.cpus()[0]!.model}, Node ${process.version}, load average ${os.loadavg()[0]!.toFixed(1)}. Engine and view models only, excludes React rendering.`;

console.log(`${header}\n\n${table}`);
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../docs/evidence/stage-10/performance-engine.md', import.meta.url), `# Engine timings with clock resets\n\n${header}\n\n${table}\n`);
}
