// The tests an answer about a case with resets has to pass.
import { ORIGIN } from '../meaning';
import type { Expected } from './examples';
import { epochOfStatement, epochsOf, type Answer, type ResetCase, type Window } from './model';
import { analyse, type Analysis } from './reference';
import { admits, search } from './search';

const show = (w: Window | undefined) => (w ? `${w.status} ${w.min} ${w.max}` : 'missing');
const sorted = (list: readonly string[]) => [...list].sort().join();

export function fail(why: string, c: ResetCase): never {
  throw new Error(`${why}\n${JSON.stringify(c)}`);
}

/** How an answer differs from one written down by hand, or null. */
export function misses(answer: Answer, expected: Expected): string | null {
  for (const [event, want] of Object.entries(expected.windows)) {
    const got = answer.windows[event]!;
    const wanted = typeof want === 'string' ? `${want} null null` : `absolute ${want[0]} ${want[1]}`;
    if (show(got) !== wanted) return `${event} is ${show(got)}, expected ${wanted}`;
  }
  for (const [pair, [min, max]] of Object.entries(expected.gaps ?? {})) {
    const got = answer.gaps[pair];
    if (got?.min !== min || got.max !== max) return `${pair} is ${show(got)}, expected ${min} to ${max}`;
  }
  for (const key of ['clashing', 'withheld', 'setAside', 'unassigned'] as const) {
    if (sorted(answer[key]) !== sorted(expected[key] ?? [])) return `${key} is [${answer[key]}], expected [${expected[key] ?? []}]`;
  }
  return null;
}

/** Where two answers to the same case differ, or null. */
export function difference(a: Answer, b: Answer): string | null {
  for (const part of ['windows', 'gaps', 'corrections'] as const) {
    for (const key of new Set([...Object.keys(a[part]), ...Object.keys(b[part])])) {
      if (show(a[part][key]) !== show(b[part][key])) return `${part} ${key}: ${show(a[part][key])} and ${show(b[part][key])}`;
    }
  }
  for (const key of ['clashing', 'withheld', 'setAside', 'conflicted', 'unassigned'] as const) {
    if (sorted(a[key]) !== sorted(b[key])) return `${key}: [${a[key]}] and [${b[key]}]`;
  }
  return null;
}

export const counts = { witnesses: 0, searched: 0, bounds: 0, exact: 0 };

const drifts = (c: ResetCase) => c.clocks.some((clock) => epochsOf(c, clock).some((e) => e.rate));

/** Times stay far below this, so it stands for "as far as you like". */
const HUGE = 1e8;

/**
 * For clocks that do not drift, every finite limit must be reached by a whole
 * history: times for events, resets and checks, and an error for each part of
 * each clock, tested against the statements themselves.
 */
export function witnessed(c: ResetCase, analysis: Analysis = analyse(c)) {
  if (drifts(c)) return;
  const nodes = analysis.nodes.filter((n) => !n.startsWith('@clock:'));
  const lowest = new Map(nodes.map((n) => [n, Math.min(...nodes.map((other) => analysis.most(other, n)))]));
  for (const from of [ORIGIN, ...c.events]) {
    if (analysis.answer.conflicted.includes(from)) continue;
    for (const late of [true, false]) {
      const raw = (n: string) =>
        late ? Math.min(analysis.most(from, n), HUGE + lowest.get(n)!) : Math.max(0 - analysis.most(n, from), lowest.get(n)! - HUGE);
      const zero = raw(ORIGIN);
      const time = (name: string) => {
        const node = name.startsWith('moment ') ? `@moment:${name.slice(7)}` : name;
        return nodes.includes(node) ? raw(node) - zero : 0;
      };
      if (!admits(c, time, analysis.left)) fail(`no history reaches the ${late ? 'latest' : 'earliest'} limits from ${from}`, c);
      counts.witnesses++;
    }
  }
}

/** Differences this large are taken to have no limit. Small cases only reach about half of it. */
const OPEN = 9;
const RANGE = 12;
/** How much further to look when the grid may have cut a limit short. */
const WIDER = 8;

/**
 * Against every history on a grid. No limit may be tighter than one that was
 * found. With no drift they must be equal; with drift, rounding outwards and an
 * uncertain reset time may leave up to `slack` minutes.
 */
export function searched(c: ResetCase, answer: Answer, left: Analysis['left'], slack = 4) {
  counts.searched++;
  const exact = !drifts(c);
  const steps = exact ? 1 : 2;
  const range = exact ? RANGE : 8;
  const open = exact ? OPEN : 6;
  const clean = answer.clashing.length + answer.setAside.length + answer.conflicted.length + answer.withheld.length === 0;
  const found = search(c, range, steps, left);
  if (exact && !found.feasible) fail('what was kept cannot all be true', c);
  if (!clean && exact && search(c, range, steps).feasible) fail('something was set aside although everything can be true', c);
  if (!found.feasible) return;
  // With drift, an error stated at a reset is carried to other times only through
  // what is stated about when the reset was, not through everything that narrows
  // it. Those limits may be loose, and are only checked for being safe.
  const loose = c.clocks.some((clock) =>
    epochsOf(c, clock).some(
      (e) => e.rate && c.statements.some((s) => s.enabled && s.relation.kind === 'offset' && typeof s.relation.at === 'string' && epochOfStatement(s) === e.key),
    ),
  );
  let wider: ReturnType<typeof search> | null = null;
  const further = (a: string, b: string) => (wider ??= search(c, range + WIDER, steps, left)).greatest(a, b);
  for (const a of [ORIGIN, ...c.events]) {
    for (const b of [ORIGIN, ...c.events]) {
      if (a === b) continue;
      const window = a === ORIGIN ? answer.windows[b]! : b === ORIGIN ? null : answer.gaps[`${a}>${b}`]!;
      const reverse = b === ORIGIN ? answer.windows[a]! : null;
      const shown = window ?? reverse!;
      if (shown.status === 'conflicted' || shown.status === 'unanchored' || shown.status === 'independent') continue;
      const max = window ? (window.max ?? Infinity) : (reverse!.min === null ? Infinity : 0 - reverse!.min);
      const seen = found.greatest(a, b);
      if (seen === -Infinity || (seen >= open && max >= open)) continue;
      counts.bounds++;
      if (max < seen - 1e-6) fail(`limit ${a} to ${b} is ${max}, but a history reaches ${seen}`, c);
      if (exact) counts.exact++;
      const near = (reached: number) => (exact ? max === reached : reached >= open - slack || max <= reached + slack);
      if (loose || near(seen)) continue;
      // With no limit at all, what is reached must keep pace with the grid.
      const again = further(a, b);
      if (max === Infinity ? again < seen + WIDER - 1 : !near(again)) fail(`limit ${a} to ${b} is ${max}, histories only reach ${again}`, c);
    }
  }
}
