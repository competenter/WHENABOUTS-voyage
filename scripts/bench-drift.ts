import { writeFileSync } from 'node:fs';
import os from 'node:os';
import {
  boundChain,
  boundsWithoutEach,
  clockHistory,
  explainConflict,
  ORIGIN,
  readingRanges,
  solve,
  statementsOf,
  tighten,
  type Network,
  type Relation,
  type Solution,
  type Statement,
} from '../src/engine';
import { bandOf, errorScale, historySpan } from '../src/interaction/clockHistory';
import { dependsOn } from '../src/interaction/clockView';

let seed = 1;
const random = (n: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};
const statement = (id: string, relation: Relation): Statement => ({ id, description: '', enabled: true, origin: 'user', relation });

/** Events over about six days. Every error is really constant, so both kinds of clock agree with it. */
function generate(n: number, total: number, clockCount: number, checked: boolean): Network {
  seed = 1;
  const times = Array.from({ length: n }, (_, i) => i * 43 + random(20));
  const ahead = Array.from({ length: clockCount }, () => random(21) - 10);
  const statements: Statement[] = [];
  const add = (relation: Relation) => statements.push(statement(`s${statements.length}`, relation));
  const between = (a: number, b: number) => {
    const gap = times[b]! - times[a]!;
    add({ kind: 'between', reference: `e${a}`, target: `e${b}`, min: Math.max(0, gap - 20 - random(20)), max: gap + 20 + random(20) });
  };
  const read = (k: number, e: number) => add({ kind: 'reading', clock: `c${k}`, event: `e${e}`, shown: times[e]! + ahead[k]!, early: 0, late: 1 });
  add({ kind: 'at', event: 'e0', time: times[0]! });
  if (checked) ahead.forEach((x, k) => add({ kind: 'calibration', clock: `c${k}`, shown: 100 + x, early: 0, late: 1, min: 100, max: 100 }));
  for (let i = 1; i < n; i++) between(i - 1, i);
  ahead.forEach((_, k) => read(k, random(n)));
  while (statements.length < total) {
    const [a, b] = [random(n), random(n)];
    if (random(5) < 2) read(random(clockCount), a);
    else if (a < b) between(a, b);
  }
  return {
    events: times.map((_, i) => ({ id: `e${i}`, name: `e${i}` })),
    clocks: ahead.map((_, k) => ({ id: `c${k}`, name: `c${k}` })),
    statements,
  };
}

const drifting = (network: Network): Network => ({
  ...network,
  clocks: network.clocks.map((c) => ({ ...c, drift: { seconds: 30, per: 'day' as const } })),
});

/** The median, after a warm-up, of at least 5 runs and at most about a third of a second of them. */
function time(run: () => unknown): string {
  run();
  const start = performance.now();
  run();
  const once = performance.now() - start;
  const samples = Array.from({ length: Math.max(5, Math.min(15, Math.round(300 / Math.max(once, 1)))) }, () => {
    const from = performance.now();
    run();
    return performance.now() - from;
  });
  return samples.sort((a, b) => a - b)[samples.length >> 1]!.toFixed(2);
}

function explainWindow(network: Network, solution: Solution, eventId: string) {
  for (const side of ['earliest', 'latest'] as const) {
    const steps = boundChain(solution, ORIGIN, eventId, side)?.steps ?? [];
    if (steps.length > 0) boundsWithoutEach(network, ORIGIN, eventId, [...new Set(steps.flatMap(statementsOf))]);
  }
}

const rows = ([[50, 100], [200, 320], [200, 2000]] as const).flatMap(([n, total]) =>
  [1, 5, 20].flatMap((clockCount) =>
    (['fixed', 'drifting'] as const).map((kind) => {
      const make = (checked: boolean) => (kind === 'fixed' ? (x: Network) => x : drifting)(generate(n, total, clockCount, checked));
      const network = make(true);
      const unchecked = make(false);
      const [solution, loose] = [solve(network), solve(unchecked)];
      if (!solution.consistent || !loose.consistent) throw new Error('benchmark network should be consistent');
      const last = `e${n - 1}`;
      const known = boundChain(solution, ORIGIN, last, 'latest')!.value;
      const extra = statement('x', { kind: 'at', event: last, time: known });
      const against = { ...network, statements: [...network.statements, statement('x', { kind: 'at', event: last, time: known + 500 })] };
      const conflicted = solve(against);
      const { conflict } = conflicted.components.find((c) => c.conflict)!;
      const clash = { ...network, statements: [...network.statements, statement('x', { kind: 'calibration', clock: 'c0', shown: 400, early: 0, late: 1, min: 100, max: 100 })] };
      if (solve(clash).clashes.length !== 1) throw new Error('expected one inconsistent clock');
      return {
        events: n,
        statements: network.statements.length,
        readings: network.statements.filter((s) => s.relation.kind === 'reading').length,
        clocks: `${clockCount} ${kind}`,
        'full solve': time(() => solve(network)),
        'incremental add': time(() => tighten(solution, extra)),
        'solve to a contradiction': time(() => solve(against)),
        'explain it': time(() => explainConflict(conflict!, conflicted.graph.nodes, against)),
        'one clock inconsistent': time(() => solve(clash)),
        'explain window': time(() => explainWindow(network, solution, last)),
        'reading ranges, checked': time(() => readingRanges(network, solution)),
        'reading ranges, unchecked': time(() => readingRanges(unchecked, loose)),
        'clock history': time(() => {
          const history = clockHistory(network, solution, 'c0')!;
          errorScale(bandOf(history, historySpan(history)!), history);
        }),
        'what rests on a clock': time(() => dependsOn(network, solution, 'c0')),
      };
    }),
  ),
);

const keys = Object.keys(rows[0]!) as (keyof (typeof rows)[number])[];
const table = [`| ${keys.join(' | ')} |`, `|${keys.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${keys.map((k) => r[k]).join(' | ')} |`)].join('\n');
const header = `Median times in milliseconds. ${os.cpus()[0]!.model}, Node ${process.version}. Engine only, excludes React rendering.`;
console.log(`${header}\n\n${table}`);
if (process.argv[2]) writeFileSync(process.argv[2], `${header}\n\n${table}\n`);
