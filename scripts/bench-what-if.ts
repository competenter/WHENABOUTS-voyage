import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { solve, suspects } from '../src/engine';
import { compare } from '../src/interaction/comparison';
import { whatIfCases } from './what-if-cases';

function time<T>(run: () => T, repeats: number): { ms: number; result: T } {
  let result = run(); // warm-up
  const samples = Array.from({ length: repeats }, () => {
    const start = performance.now();
    result = run();
    return performance.now() - start;
  });
  return { ms: samples.sort((a, b) => a - b)[Math.floor(repeats / 2)]!, result };
}

const rows = whatIfCases().map(({ label, network }) => {
  const repeats = network.statements.length > 1000 ? 3 : 9;
  const solved = time(() => solve(network), repeats);
  const solution = solved.result;
  if (solution.consistent) throw new Error(`should contradict: ${label}`);
  const listed = time(() => suspects(network, solution), repeats);
  const ids = listed.result.map((s) => s.statementId);
  // The first, the middle and the last, as someone switching between them would.
  const some = [...new Set([ids[0]!, ids[ids.length >> 1]!, ids.at(-1)!])];
  const previews = some.map((id) => time(() => compare(network, solution, id), repeats));
  return {
    case: label,
    'solve case': solved.ms.toFixed(0),
    suspects: ids.length,
    'list them': listed.ms.toFixed(1),
    'one preview, fastest': Math.min(...previews.map((p) => p.ms)).toFixed(0),
    'one preview, slowest': Math.max(...previews.map((p) => p.ms)).toFixed(0),
    'still contradicts': previews.filter((p) => !p.result.resolves).length + ` of ${some.length}`,
  };
});

const keys = Object.keys(rows[0]!) as (keyof (typeof rows)[number])[];
const table = [
  `| ${keys.join(' | ')} |`,
  `|${keys.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${keys.map((k) => r[k]).join(' | ')} |`),
].join('\n');
const header = `Median times in milliseconds. ${os.cpus()[0]!.model}, Node ${process.version}, load average ${os.loadavg()[0]!.toFixed(1)}. Engine and view models only, excludes React rendering. A preview is the whole case solved without one statement, then compared with the case as it stands.`;

console.log(`${header}\n\n${table}`);
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../docs/evidence/stage-11/performance-engine.md', import.meta.url), `# Engine timings for what-if previews\n\n${header}\n\n${table}\n`);
}
