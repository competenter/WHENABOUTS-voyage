import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { keptWhy, ORIGIN, scenario, solve, suspects, windowWhy } from '../src/engine';
import { compare } from '../src/interaction/comparison';
import { sideChanges } from '../src/interaction/reasons';
import { longChain, whatIfCases } from './what-if-cases';

function time<T>(run: () => T, repeats: number): { ms: number; result: T } {
  let result = run(); // warm-up
  const samples = Array.from({ length: repeats }, () => {
    const start = performance.now();
    result = run();
    return performance.now() - start;
  });
  return { ms: samples.sort((a, b) => a - b)[Math.floor(repeats / 2)]!, result };
}

const rows = [...whatIfCases(), longChain()].map(({ label, network }) => {
  const repeats = network.statements.length > 1000 ? 5 : 15;
  const solution = solve(network);
  // The statement put in to spoil the case, where it can be picked out, so that there are chains to explain.
  const offered = suspects(network, solution).map((s) => s.statementId);
  const id = offered.find((s) => s === 'w0') ?? offered[0]!;
  const what = scenario(network, id);
  const changed = compare(network, solution, id).events.filter((e) => e.change !== 'same');
  // The end of the chain of events, where explanations are longest, then the rows shown first.
  const last = network.events.at(-1)!.id;
  const shown = [...new Set([last, ...changed.slice(0, 20).map((e) => e.eventId)])];

  const explain = (event: string) => {
    const now = { network, solution, why: windowWhy(network, solution, ORIGIN, event) };
    const then = { network: what.network, solution: what.solution, why: windowWhy(what.network, what.solution, ORIGIN, event) };
    return { now, then, changes: sideChanges(now, then) };
  };
  const one = time(() => explain(last), repeats);
  const all = time(() => shown.map(explain), 3);
  keptWhy(what.network, what.solution, ORIGIN, last);
  const again = time(() => keptWhy(what.network, what.solution, ORIGIN, last), repeats);
  const chains = all.result.flatMap(({ now, then }) =>
    [now.why, then.why].flatMap((w) => [w.earliest.chain, w.latest.chain].map((c) => c?.steps.length ?? 0)),
  );
  return {
    case: label,
    'one window, both sides': one.ms.toFixed(1),
    [`${20} rows and the last event`]: all.ms.toFixed(0),
    'asked again': again.ms.toFixed(3),
    'longest chain (steps)': Math.max(...chains),
  };
});

const keys = Object.keys(rows[0]!) as (keyof (typeof rows)[number])[];
const table = [
  `| ${keys.join(' | ')} |`,
  `|${keys.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${keys.map((k) => r[k]).join(' | ')} |`),
].join('\n');
const header = `Median times in milliseconds. ${os.cpus()[0]!.model}, Node ${process.version}, load average ${os.loadavg()[0]!.toFixed(1)}. Engine and view models only, excludes React rendering. "One window, both sides" is the explanation of one event in the case and in the what-if, and what differs, from cases already solved.`;

console.log(`${header}\n\n${table}`);
if (process.argv.includes('--write')) {
  mkdirSync(new URL('../docs/evidence/stage-12/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../docs/evidence/stage-12/performance-engine.md', import.meta.url), `# Engine timings for explanations\n\n${header}\n\n${table}\n`);
}
