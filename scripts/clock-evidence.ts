import { writeFileSync } from 'node:fs';
import {
  absoluteWindow,
  boundChain,
  clockNode,
  describeAhead,
  describeRelation,
  explainConflict,
  flip,
  formatOffset,
  formatTime,
  ORIGIN,
  relativeWindow,
  solve,
  stepSentence,
  type Network,
  type Relation,
  type Solution,
} from '../src/engine';
import { namesIn } from '../src/interaction/wording';

const time = (h: number, m: number) => h * 60 + m;
const offset = (clock: string, min: number, max: number): Relation => ({ kind: 'offset', clock, min, max });
const at = (event: string, t: number): Relation => ({ kind: 'at', event, time: t });

/** `late` is 0 for a reading taken as exact, 1 for a display of hours and minutes. */
function example(late: number) {
  const reading = (clock: string, event: string, shown: number): Relation => ({
    kind: 'reading',
    clock,
    event,
    shown,
    early: 0,
    late,
  });
  const calibration = (clock: string, shown: number, min: number, max: number): Relation => ({
    kind: 'calibration',
    clock,
    shown,
    early: 0,
    late,
    min,
    max,
  });
  const camera = [offset('Camera', 8, 12), reading('Camera', 'Door', time(21, 14)), reading('Camera', 'Lights', time(21, 41))];
  return {
    '1. One clock, several events': [...camera, reading('Camera', 'Van', time(21, 20))],
    '1b. The same, with Door known to be at 21:05': [...camera, reading('Camera', 'Van', time(21, 20)), at('Door', time(21, 5))],
    '2. Two clocks recording one event': [...camera, offset('Server', -5, -2), reading('Server', 'Door', time(21, 2))],
    '3. Two clocks that cannot both be right': [...camera, offset('Server', -5, -2), reading('Server', 'Door', time(21, 10))],
    '4. A clock checked against a known time': [
      offset('Server', -5, -2),
      reading('Server', 'Backup', time(10, 32)),
      calibration('Server', time(11, 57), time(12, 0), time(12, 2)),
    ],
    '5. Two unrelated clock groups': [
      reading('Camera', 'Door', time(9, 0)),
      reading('Camera', 'Van', time(9, 10)),
      offset('Server', -5, -2),
      reading('Server', 'Backup', time(10, 32)),
      at('Backup', time(10, 50)),
    ],
    '6. Checks that contradict each other': [
      calibration('Camera', time(12, 10), time(12, 0), time(12, 0)),
      calibration('Camera', time(18, 25), time(18, 0), time(18, 0)),
      reading('Camera', 'Door', time(21, 14)),
      reading('Camera', 'Van', time(21, 20)),
      offset('Server', -5, -2),
      reading('Server', 'Van', time(21, 5)),
      reading('Server', 'Backup', time(22, 0)),
    ],
  };
}

function network(relations: Relation[]): Network {
  const ids = (key: 'event' | 'clock') => [...new Set(relations.flatMap((r) => (key in r ? [(r as never)[key] as string] : [])))];
  const base: Network = {
    events: ids('event').map((id) => ({ id, name: id })),
    clocks: ids('clock').map((id) => ({ id, name: id })),
    statements: [],
  };
  return {
    ...base,
    statements: relations.map((relation, i) => ({
      id: `s${i + 1}`,
      description: describeRelation(relation, namesIn(base)),
      relation,
      enabled: true,
      origin: 'user',
    })),
  };
}

function windows(solution: Solution, node: string) {
  const w = absoluteWindow(solution, node);
  if (w.status !== 'absolute') return w.status === 'unanchored' ? 'no clock time' : 'no window: contradiction';
  const { min, max } = w.bounds;
  return `${min === null ? '-' : formatTime(min)} to ${max === null ? '-' : formatTime(max)}`;
}

function report(title: string, relations: Relation[]): string {
  const net = network(relations);
  const solution = solve(net);
  const name = namesIn(net);
  const lines = [`## ${title}`, '', ...net.statements.map((s) => `  ${s.id}  ${s.description}`), ''];

  for (const clock of net.clocks) {
    const w = absoluteWindow(solution, clockNode(clock.id));
    const clash = solution.clashes.find((c) => c.clockId === clock.id);
    lines.push(
      `  ${clock.name}: ${clash ? 'inconsistent, none of its statements used' : w.status === 'absolute' ? describeAhead(flip(w.bounds)) : w.status === 'unanchored' ? 'error not known' : 'in a contradiction'}`,
    );
  }
  for (const event of net.events) {
    lines.push(`  ${event.name}: ${windows(solution, event.id)}`);
    if (absoluteWindow(solution, event.id).status !== 'absolute') continue;
    for (const side of ['earliest', 'latest'] as const) {
      const chain = boundChain(solution, ORIGIN, event.id, side);
      if (chain) lines.push(`      ${side}: ${chain.steps.map((step) => `${stepSentence(step, side, name)} (${step.statementId})`).join('; ')}`);
    }
  }
  const first = net.events[0]!;
  for (const other of net.events.slice(1)) {
    const gap = relativeWindow(solution, first.id, other.id);
    const bound = (n: number | null) => (n === null ? '-' : formatOffset(n));
    lines.push(
      `  ${first.name} to ${other.name}: ${gap.status === 'related' ? `${bound(gap.bounds.min)} to ${bound(gap.bounds.max)}` : gap.status === 'independent' ? 'not connected' : 'contradiction'}`,
    );
  }
  const conflicts = [...solution.clashes.flatMap((c) => c.conflicts), ...solution.components.flatMap((c) => c.conflict ?? [])];
  for (const conflict of conflicts) {
    const told = explainConflict(conflict, solution.graph.nodes, net);
    lines.push('', '  Contradiction:', ...told.steps.map((s) => `    ${s.statementId}: ${s.bound}`), `    ${told.summary}`);
  }
  return lines.join('\n');
}

const sections = [
  ['Readings taken as exact, as in section 4 of the design', 0],
  ['Displays of hours and minutes', 1],
] as const;
const text = sections
  .map(([heading, late]) => `# ${heading}\n\n${Object.entries(example(late)).map(([t, r]) => report(t, r)).join('\n\n')}`)
  .join('\n\n');
writeFileSync(new URL('../docs/evidence/stage-6/worked-examples.txt', import.meta.url), `${text}\n`);
console.log(text);
