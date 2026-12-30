import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { boundChain, boundsWithoutEach, ORIGIN, solve, tighten, type Network, type Statement } from '../src/engine';
import { previewDrag, startDrag } from '../src/interaction/drag';
import { timelineGroups } from '../src/interaction/timelineModel';

let seed = 1;
const random = (n: number) => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};

const statement = (i: number, a: string, b: string, min: number, max: number): Statement => ({
  id: `s${i}`,
  description: '',
  enabled: true,
  origin: 'user',
  relation: { kind: 'between', reference: a, target: b, min, max },
});

/** One connected, consistent network: a chain plus random shortcuts around true times. */
function generate(n: number): { network: Network; times: number[] } {
  const times = Array.from({ length: n }, (_, i) => i * 10 + random(5));
  const events = times.map((_, i) => ({ id: `e${i}`, name: `e${i}` }));
  const statements: Statement[] = [
    { id: 's0', description: '', enabled: true, origin: 'user', relation: { kind: 'at', event: 'e0', time: times[0]! } },
  ];
  const link = (a: number, b: number) => {
    const gap = times[b]! - times[a]!;
    statements.push(statement(statements.length, `e${a}`, `e${b}`, Math.max(0, gap - 20 - random(20)), gap + 20 + random(20)));
  };
  for (let i = 1; i < n; i++) link(i - 1, i);
  for (let i = 0; i < n; i++) {
    const a = random(n);
    const b = random(n);
    if (a < b) link(a, b);
  }
  return { network: { events, clocks: [], statements }, times };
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

/** Both chains for one event, plus the what-if for every statement on them: what selecting it costs. */
function explainWindow(network: Network, solution: ReturnType<typeof solve>, eventId: string) {
  for (const side of ['earliest', 'latest'] as const) {
    const steps = boundChain(solution, ORIGIN, eventId, side)?.steps ?? [];
    boundsWithoutEach(network, ORIGIN, eventId, steps.map((step) => step.statementId));
  }
}

const rows = [10, 25, 50, 100, 200].map((n) => {
  const { network, times } = generate(n);
  const solution = solve(network);
  if (!solution.consistent) throw new Error('benchmark network should be consistent');

  const extra = statement(9999, 'e0', `e${n - 1}`, 0, times[n - 1]! - times[0]! + 5);
  const clash = statement(9999, 'e0', `e${n - 1}`, times[n - 1]! + 1000, times[n - 1]! + 1001);
  const conflicting = { ...network, statements: [...network.statements, clash] };
  const session = startDrag(network, `e${n >> 1}`, { kind: 'absolute' });
  if (!session.ok) throw new Error(session.reason);

  const repeats = n >= 200 ? 7 : 25;
  return {
    events: n,
    statements: network.statements.length,
    'full solve ms': time(() => solve(network), repeats),
    'incremental add ms': time(() => tighten(solution, extra), repeats),
    'explain conflict ms': time(() => solve(conflicting), repeats),
    'drag preview ms': time(() => previewDrag(network, session.session, times[n >> 1]!), repeats),
    'invalid drag preview ms': time(() => previewDrag(network, session.session, 99_999), repeats),
    'timeline layout ms': time(() => timelineGroups(network, solution, {}), repeats),
    'explain window ms': time(() => explainWindow(network, solution, `e${n - 1}`), repeats),
  };
});

const keys = Object.keys(rows[0]!) as (keyof (typeof rows)[number])[];
const table = [
  `| ${keys.join(' | ')} |`,
  `|${keys.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${keys.map((k) => (k.endsWith('ms') ? r[k].toFixed(2) : r[k])).join(' | ')} |`),
].join('\n');

/** Worst case for explanation: one contradiction that runs through every event. */
function longLoop(n: number): Network {
  const events = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: `e${i}` }));
  const statements = events.slice(1).map((_, i) => statement(i, `e${i}`, `e${i + 1}`, 5, 10));
  statements.push(statement(n, 'e0', `e${n - 1}`, 0, 1));
  return { events, clocks: [], statements };
}

const worst = [50, 100, 200].map((n) => {
  const network = longLoop(n);
  return `| ${n} | ${time(() => solve(network), 3).toFixed(1)} |`;
});
const worstTable = ['| events in one contradiction loop | solve and minimise ms |', '|---|---|', ...worst].join('\n');

/** Worst case for window explanation: a bound that passes through every event. */
function longChain(n: number): Network {
  const events = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, name: `e${i}` }));
  const start: Statement = { id: 's0', description: '', enabled: true, origin: 'user', relation: { kind: 'at', event: 'e0', time: 0 } };
  return { events, clocks: [], statements: [start,...events.slice(1).map((_, i) => statement(i + 1, `e${i}`, `e${i + 1}`, 5, 10))] };
}

const chains = [50, 100, 200].map((n) => {
  const network = longChain(n);
  const solution = solve(network);
  return `| ${n} | ${time(() => explainWindow(network, solution, `e${n - 1}`), 3).toFixed(1)} |`;
});
const chainTable = ['| statements in one bound chain | chains and every what-if ms |', '|---|---|', ...chains].join('\n');

const header = `Median times. ${os.cpus()[0]!.model}, Node ${process.version}. Engine only, excludes React rendering.`;
writeFileSync(new URL('../docs/performance.md', import.meta.url), `# Performance\n\nWith clocks: [engine](evidence/stage-6/performance.md),\n[screen](evidence/stage-6/performance-screen.md) and\n[cases without clocks before and after](evidence/stage-6/performance-without-clocks.md).\nWith clocks that drift: [engine and screen](evidence/stage-8/performance.md).\n\n${header}\n\n${table}\n\n## Worst case\n\n${worstTable}\n\n${chainTable}\n`);
console.log(header);
console.log(table);
console.log(worstTable);
console.log(chainTable);
