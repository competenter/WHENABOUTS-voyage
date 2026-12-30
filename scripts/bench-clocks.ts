import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import {
  boundChain,
  boundsWithoutEach,
  explainConflict,
  ORIGIN,
  readingRanges,
  solve,
  tighten,
  type Network,
  type Relation,
  type Statement,
} from '../src/engine';
import { dependsOn } from '../src/interaction/clockView';

let seed = 1;
const random = (n: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};

const statement = (i: number | string, relation: Relation, enabled = true): Statement => ({
  id: `s${i}`,
  description: '',
  enabled,
  origin: 'user',
  relation,
});

/**
 * A connected, consistent network built around true times: a chain, then, up to
 * the wanted count, readings (two in five, when there are clocks) and gaps.
 */
function generate(n: number, total: number, clockCount: number) {
  seed = 1;
  const times = Array.from({ length: n }, (_, i) => i * 10 + random(5));
  const events = times.map((_, i) => ({ id: `e${i}`, name: `e${i}` }));
  const clocks = Array.from({ length: clockCount }, (_, i) => ({ id: `c${i}`, name: `c${i}` }));
  const ahead = clocks.map(() => random(21) - 10);
  const statements: Statement[] = [statement(0, { kind: 'at', event: 'e0', time: times[0]! })];
  const add = (relation: Relation) => statements.push(statement(statements.length, relation));
  const between = (a: number, b: number) => {
    const gap = times[b]! - times[a]!;
    add({ kind: 'between', reference: `e${a}`, target: `e${b}`, min: Math.max(0, gap - 20 - random(20)), max: gap + 20 + random(20) });
  };
  const read = (k: number, e: number) =>
    add({ kind: 'reading', clock: `c${k}`, event: `e${e}`, shown: times[e]! + ahead[k]!, early: 0, late: 1 });
  clocks.forEach((c, k) => add({ kind: 'offset', clock: c.id, min: ahead[k]! - 3, max: ahead[k]! + 3 }));
  for (let i = 1; i < n; i++) between(i - 1, i);
  clocks.forEach((_, k) => read(k, random(n)));
  while (statements.length < total) {
    if (clockCount > 0 && random(5) < 2) read(random(clockCount), random(n));
    else {
      const a = random(n);
      const b = random(n);
      if (a < b) between(a, b);
    }
  }
  return { network: { events, clocks, statements }, times, ahead };
}

function time(run: () => unknown, repeats: number): number {
  run(); // warm-up
  const samples = Array.from({ length: repeats }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return samples.sort((a, b) => a - b)[Math.floor(repeats / 2)]!;
}

/** What selecting an event costs: both chains and the what-if for every statement on them. */
function explainWindow(network: Network, solution: ReturnType<typeof solve>, eventId: string) {
  for (const side of ['earliest', 'latest'] as const) {
    const steps = boundChain(solution, ORIGIN, eventId, side)?.steps ?? [];
    boundsWithoutEach(network, ORIGIN, eventId, steps.map((step) => step.statementId));
  }
}

const sizes: [number, number][] = [
  [50, 100],
  [200, 320],
  [200, 2000],
];

const rows = sizes.flatMap(([n, total]) =>
  [0, 5, 20].map((clockCount) => {
    const { network, times, ahead } = generate(n, total, clockCount);
    const solution = solve(network);
    if (!solution.consistent) throw new Error('benchmark network should be consistent');
    const repeats = total >= 2000 ? 7 : 25;
    const extra = statement('x', { kind: 'between', reference: 'e0', target: `e${n - 1}`, min: 0, max: times[n - 1]! - times[0]! + 5 });
    /** An offset that cannot be true beside the one the clock already has. */
    const wrong = (k: number) => statement(`w${k}`, { kind: 'offset', clock: `c${k}`, min: ahead[k]! + 50, max: ahead[k]! + 51 });
    const withStatements = (...more: Statement[]) => ({ ...network, statements: [...network.statements, ...more] });
    const ms = (run: () => unknown) => time(run, repeats).toFixed(2);
    const clocksOnly = (run: () => () => unknown) => (clockCount === 0 ? '–' : ms(run()));
    return {
      events: n,
      statements: network.statements.length,
      clocks: clockCount,
      'full solve': ms(() => solve(network)),
      'incremental add': ms(() => tighten(solution, extra)),
      'explain window': ms(() => explainWindow(network, solution, `e${n - 1}`)),
      'one bad clock set aside': clocksOnly(() => {
        const bad = withStatements(wrong(0));
        if (solve(bad).clashes.length !== 1) throw new Error('expected one inconsistent clock');
        return () => solve(bad);
      }),
      'every clock bad': clocksOnly(() => {
        const bad = withStatements(...network.clocks.map((_, k) => wrong(k)));
        if (solve(bad).clashes.length !== clockCount) throw new Error('expected every clock inconsistent');
        return () => solve(bad);
      }),
      'explain clock clash': clocksOnly(() => {
        const bad = withStatements(wrong(0));
        const solved = solve(bad);
        return () => explainConflict(solved.clashes[0]!.conflicts[0]!, solved.graph.nodes, bad);
      }),
      'disable a clock statement': clocksOnly(() => {
        const off = { ...network, statements: network.statements.map((s) => (s.id === 's1' ? { ...s, enabled: false } : s)) };
        return () => solve(off);
      }),
      'clock inspector': clocksOnly(() => () => dependsOn(network, solution, 'c0')),
      'reading ranges': clocksOnly(() => () => readingRanges(network, solution)),
    };
  }),
);

const keys = Object.keys(rows[0]!) as (keyof (typeof rows)[number])[];
const table = [
  `| ${keys.join(' | ')} |`,
  `|${keys.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${keys.map((k) => r[k]).join(' | ')} |`),
].join('\n');

const header = `Median times in milliseconds. ${os.cpus()[0]!.model}, Node ${process.version}. Engine only, excludes React rendering.`;
const notes = [
  '- Two statements in five are clock readings when there are clocks, so rows differ in what the statements say as well as in the number of clocks.',
  '- "one bad clock set aside" and "every clock bad" are a full solve of a case holding those clashes, which includes finding a minimal contradiction for each.',
  '- "clock inspector" is the extra work of opening one clock: a second solve without it and a comparison of every pair of events.',
  '- "reading ranges" is the extra work the timeline does to place every clock reading.',
].join('\n');
const out = new URL('../docs/evidence/stage-7/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('performance.md', out), `# Timings with clocks\n\n${header}\n\n${table}\n\n${notes}\n`);
console.log(header);
console.log(table);
