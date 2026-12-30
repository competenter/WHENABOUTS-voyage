import { mkdirSync, writeFileSync } from 'node:fs';
import {
  absoluteWindow,
  boundChain,
  boundsWithout,
  describeRelation,
  explainConflict,
  formatOffset,
  formatTime,
  limitSentence,
  ORIGIN,
  relativeWindow,
  solve,
  stepSentence,
  type Network,
} from '../src/engine';
import { SCENARIOS } from '../src/samples/scenarios';

// Stage 1's copies in docs/evidence/ are left as they were.
const dir = new URL('../docs/evidence/stage-3/', import.meta.url);
mkdirSync(dir, { recursive: true });

const byId = (id: string) => SCENARIOS.find((s) => s.id === id)!.network;

function mermaid(network: Network): string {
  const { graph } = solve(network);
  const names = new Map(network.events.map((e) => [e.id, e.name]));
  const node = (i: number) => (i === 0 ? 'Z((time 0))' : `n${i}["${names.get(graph.nodes[i]!)}"]`);
  const lines = graph.edges.map((e) => `  ${node(e.from)} -->|"${e.weight} (${e.statementId})"| ${node(e.to)}`);
  return ['```mermaid', 'flowchart LR', ...lines, '```'].join('\n');
}

function report(network: Network): string {
  const solution = solve(network);
  const name = (id: string) => network.events.find((e) => e.id === id)!.name;
  const out = ['Statements:'];
  for (const s of network.statements) {
    out.push(`  ${s.id}  "${s.description}"  =>  ${describeRelation(s.relation, name)}`);
  }
  out.push('', `Consistent: ${solution.consistent}`, '', 'Windows:');
  for (const e of network.events) {
    const w = absoluteWindow(solution, e.id);
    if (w.status === 'absolute') {
      const { min, max } = w.bounds;
      out.push(`  ${e.name}: ${min === null ? '…' : formatTime(min)}  to  ${max === null ? '…' : formatTime(max)}`);
    } else {
      const rel = relativeWindow(solution, network.events[0]!.id, e.id);
      const text = rel.status === 'related' ? `[${rel.bounds.min ?? '…'}, ${rel.bounds.max ?? '…'}] min` : rel.status;
      out.push(`  ${e.name}: ${w.status}; relative to ${network.events[0]!.name}: ${text}`);
    }
  }
  for (const component of solution.components) {
    if (!component.conflict) continue;
    const { steps, summary } = explainConflict(component.conflict, solution.graph.nodes, network);
    out.push('', `Conflicting statements: ${component.conflict.statementIds.join(', ')}`);
    for (const step of steps) out.push(`  ${step.statementId}: ${step.bound}  (weight ${step.weight})`);
    out.push(`  ${summary}`);
  }
  return out.join('\n');
}

function explanation(network: Network, eventId: string, referenceId: string): string {
  const solution = solve(network);
  const name = (id: string) => network.events.find((e) => e.id === id)?.name ?? id;
  const format = referenceId === ORIGIN ? formatTime : formatOffset;
  const out = [`${name(eventId)}${referenceId === ORIGIN ? '' : `, measured from ${name(referenceId)}`}`];
  for (const side of ['earliest', 'latest'] as const) {
    const chain = boundChain(solution, referenceId, eventId, side);
    out.push(`  ${side}: ${chain ? format(chain.value) : 'no limit'}`);
    for (const step of chain?.steps ?? []) {
      const running = limitSentence(step, side, referenceId, name);
      const rest = boundsWithout(network, referenceId, eventId, step.statementId);
      const value = rest.status === 'bounded' ? (side === 'earliest' ? rest.bounds.min : rest.bounds.max) : undefined;
      const without = value === undefined ? 'disconnected' : value === null ? 'no limit' : format(value);
      out.push(`    ${step.statementId}: ${stepSentence(step, side, name)}${running && running !== stepSentence(step, side, name) ? ` -> ${running}` : ''}   [without it: ${without}]`);
    }
  }
  return out.join('\n');
}

writeFileSync(
  new URL('window-explanations.txt', dir),
  `${[
    explanation(byId('lantern'), 'e4', ORIGIN),
    explanation(byId('lantern'), 'e3', ORIGIN),
    explanation(byId('greenhouse'), 'e3', 'e1'),
  ].join('\n\n')}\n`,
);
writeFileSync(new URL('02-constraint-graph.md', dir), `# Constraint graph: lantern festival\n\nAn edge u → v with weight w means t(v) − t(u) ≤ w.\n\n${mermaid(byId('lantern'))}\n`);
writeFileSync(new URL('03-solver-output.txt', dir), `${report(byId('lantern'))}\n\n---- unanchored ----\n\n${report(byId('greenhouse'))}\n`);
writeFileSync(new URL('04-contradiction.txt', dir), `${report(byId('teapot'))}\n`);
console.log(report(byId('lantern')), '\n\n', report(byId('greenhouse')), '\n\n', report(byId('teapot')));
