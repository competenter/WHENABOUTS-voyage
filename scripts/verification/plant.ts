// npm run verify:plant - shows that the checker fails on deliberate mistakes.
// Each fault goes into its own temporary copy of the engine; the sources are untouched.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DRIFT_FAULTS, EXPLAIN_FAULTS, FAULTS, MARK_FAULTS, RESET_FAULTS, SCENARIO_FAULTS } from './faults';

const DRIFT_ONLY = ['--cases', '0', '--clock-cases', '0', '--tiny', '0', '--tiny-clock', '0'];
const GENERAL = 'scripts/verification/run.ts';
const RESETS = 'scripts/verification/resets/run.ts';
const SCENARIOS = 'scripts/verification/scenarios/run.ts';
const FEWER = ['--no-controls', '--tiny', '600', '--tiny-drift', '400', '--plain', '300', '--histories', '40'];
const EXPLANATIONS = 'scripts/verification/explanations/run.ts';
const BRIEFLY = ['--no-controls', '--tiny', '400', '--tiny-drift', '400', '--histories', '8'];
const planted = [
  ...FAULTS.map((fault) => ({ ...fault, script: GENERAL, args: [] as string[] })),
  ...DRIFT_FAULTS.map((fault) => ({ ...fault, script: GENERAL, args: DRIFT_ONLY })),
  ...RESET_FAULTS.map((fault) => ({ ...fault, script: RESETS, args: [] as string[] })),
  ...SCENARIO_FAULTS.map((fault) => ({ ...fault, script: SCENARIOS, args: FEWER })),
  ...[...EXPLAIN_FAULTS, ...MARK_FAULTS].map((fault) => ({ ...fault, script: EXPLANATIONS, args: BRIEFLY })),
];

const work = mkdtempSync(join(tmpdir(), 'whenabouts-plant-'));
writeFileSync(join(work, 'package.json'), '{ "type": "module" }');

/** A copy of the engine, with the wording about explanations beside it. */
function copy(name: string) {
  const engine = join(work, name, 'engine');
  cpSync(new URL('../../src/engine', import.meta.url), engine, { recursive: true });
  for (const file of ['reasons.ts', 'explanation.ts']) {
    cpSync(new URL(`../../src/interaction/${file}`, import.meta.url), join(work, name, 'interaction', file));
  }
  return engine;
}

const check = (engine: string, script: string, args: string[] = []) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
    const child = spawn('npx', ['tsx', script, ...args], {
      cwd: new URL('../..', import.meta.url),
      env: { ...process.env, ENGINE: pathToFileURL(join(engine, 'index.ts')).href },
      // A fault that leaves the engine looping counts as missed, not as a hang here.
      timeout: 300_000,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => (stdout += data));
    child.stderr.on('data', (data) => (stderr += data));
    child.on('close', (status) => done({ status, stdout, stderr }));
  });

let missed = 0;
try {
  const unaltered = copy('unaltered');
  const controls = [check(unaltered, GENERAL), check(unaltered, RESETS), check(unaltered, SCENARIOS, FEWER), check(unaltered, EXPLANATIONS, BRIEFLY)];
  const results: string[] = [];
  const waiting = planted.map((fault, i) => ({ ...fault, i }));
  const worker = async () => {
    for (let fault = waiting.shift(); fault; fault = waiting.shift()) {
      const { name, file, from, to, script, args, i } = fault;
      const engine = copy(`fault-${i}`);
      const path = join(engine, file);
      const original = readFileSync(path, 'utf8');
      const found = original.split(from).length - 1;
      if (found !== 1) throw new Error(`Fault "${name}" matches ${found} places in ${file}.`);
      writeFileSync(path, original.replace(from, () => to));
      const result = await check(engine, script, args);

      const reason = /CHECK FAILED (.*)/.exec(result.stdout)?.[1];
      // The engine rejecting its own numbers is not the checker finding them.
      const caught = result.status !== 0 && reason !== undefined && !reason.startsWith('Statement s');
      if (!caught) missed++;
      results[i] = `${caught ? 'caught' : 'MISSED'} | ${name} | ${(reason ?? result.stderr.split('\n')[0] ?? '').slice(0, 90)}`;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism() >> 1)) }, worker));
  for (const { status, stdout, stderr } of await Promise.all(controls)) {
    if (status !== 0) throw new Error(`The unaltered copy fails:\n${stdout}${stderr}`);
  }
  console.log(['unaltered copy: passes', ...results].join('\n'));
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${planted.length - missed} of ${planted.length} planted faults caught`);
process.exit(missed ? 1 : 0);
