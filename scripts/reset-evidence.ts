import { application } from './verification/resets/adapter';
import { EXAMPLES, type Expected } from './verification/resets/examples';
import type { Answer } from './verification/resets/model';
import { reference } from './verification/resets/reference';

const two = (n: number) => String(n).padStart(2, '0');
const clock = (t: number | null) =>
  t === null ? '…' : Math.abs(t) < 1440 ? `${t}` : `D${Math.floor(t / 1440) + 1} ${two(Math.floor((t % 1440) / 60))}:${two(t % 60)}`;
const range = (min: number | null, max: number | null) => (min !== null && min === max ? clock(min) : `${clock(min)} to ${clock(max)}`);
const list = (items: readonly string[]) => (items.length > 0 ? [...items].sort().join(', ') : 'none');

const window = (answer: Answer, event: string) => {
  const w = answer.windows[event]!;
  return w.status === 'absolute' ? range(w.min, w.max) : w.status;
};

let wrong = 0;
const line = (label: string, values: readonly string[], note = '') =>
  console.log(`  ${label.padEnd(16)}${values.map((v) => v.padEnd(34)).join('')}${note}`.trimEnd());
const row = (label: string, ...values: string[]) => {
  const agree = values.every((v) => v === values[0]);
  if (!agree) wrong++;
  line(label, values, agree ? '' : 'DIFFERS');
};

console.log('Times are day and clock time, or plain minutes where the example uses small numbers.');
for (const example of EXAMPLES) {
  const expected: Expected = example.expected;
  const answers = [application(example.case), reference(example.case)];
  console.log(`\n${example.name}`);
  line('', ['worked by hand', 'application', 'second solver']);
  for (const [event, bounds] of Object.entries(expected.windows)) {
    row(event, typeof bounds === 'string' ? bounds : range(...bounds), ...answers.map((a) => window(a, event)));
  }
  for (const [pair, bounds] of Object.entries(expected.gaps ?? {})) {
    row(pair, range(...bounds), ...answers.map((a) => range(a.gaps[pair]!.min, a.gaps[pair]!.max)));
  }
  for (const key of ['clashing', 'withheld', 'setAside', 'unassigned'] as const) {
    const said = expected[key];
    if (said) row(key, list(said), ...answers.map((a) => list(a[key])));
  }
}
console.log(`\n${EXAMPLES.length} examples, ${wrong} rows that differ.`);
if (wrong > 0) process.exit(1);
