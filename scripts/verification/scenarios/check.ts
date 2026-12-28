// What a set of what-if scenarios has to get right. Expected values come from the
// second solver for resets, given the case with the one statement switched off.
// Imports nothing from the application.
import { difference, fail, searched, witnessed } from '../resets/check';
import { clockOfStatement, epochOfStatement, epochsOf, unassigned, type Answer, type ResetCase, type ResetStatement, type Window } from '../resets/model';
import { analyse } from '../resets/reference';

export interface Scenarios {
  /** The statements offered for leaving out. */
  candidates(c: ResetCase): string[];
  /** The sets said to be unable to hold together. */
  loops(c: ResetCase): { kind: string; ids: string[] }[];
  /** The contradictions reported: parts of clocks, ties at resets, and how many within groups of events. */
  contradictions(c: ResetCase): { clocks: string[]; ties: string[]; groups: number };
  scenario(c: ResetCase, statementId: string): { answer: Answer; consistent: boolean };
}

export const clean = (a: Answer) => a.clashing.length + a.setAside.length + a.conflicted.length + a.withheld.length === 0;

export const without = (c: ResetCase, id: string): ResetCase => ({
  ...c,
  statements: c.statements.map((s) => (s.id === id ? { ...s, enabled: false } : s)),
});

export const only = (c: ResetCase, ids: readonly string[]): ResetCase => ({
  ...c,
  statements: c.statements.map((s) => ({ ...s, enabled: s.enabled && ids.includes(s.id) })),
});

const atReset = ({ relation: r }: ResetStatement) => r.kind === 'offset' && typeof r.at === 'string';

/**
 * The case with each part of a clock as a clock of its own and nothing about the
 * order a reset puts things in, which is where loops within a group are found.
 */
export function untied(c: ResetCase): ResetCase {
  const parts = c.clocks.flatMap((clock) => epochsOf(c, clock));
  return {
    events: c.events,
    clocks: parts.map((p) => p.key),
    rates: Object.fromEntries(parts.flatMap((p) => (p.rate ? [[p.key, p.rate]] : []))),
    statements: c.statements.map((s) => {
      if (!('clock' in s.relation)) return s;
      const { epoch: _, ...relation } = s.relation as typeof s.relation & { epoch?: string | null };
      return { ...s, relation: { ...relation, clock: epochOfStatement(s)! } };
    }),
  };
}

/** Whether `said` gives a limit that `held` does not support. */
function beyond(said: Window, held: Window): boolean {
  const limits = said.status === 'absolute' || said.status === 'related';
  if (!limits) return false;
  if (said.status !== held.status) return said.min !== null || said.max !== null;
  return (
    (said.min !== null && (held.min === null || said.min > held.min)) ||
    (said.max !== null && (held.max === null || said.max < held.max))
  );
}

export type Verdict = 'hidden contradiction' | 'unsupported windows' | 'wrong in another way';

/** What is wrong with what a subject says of one scenario, or null. */
export function verdict(got: { answer: Answer; consistent: boolean }, expected: Answer): [Verdict, string] | null {
  if (got.consistent && !clean(expected)) return ['hidden contradiction', 'it says nothing contradicts'];
  for (const part of ['windows', 'gaps', 'corrections'] as const) {
    for (const [key, window] of Object.entries(got.answer[part])) {
      if (beyond(window, expected[part][key]!)) return ['unsupported windows', `${part} ${key}`];
    }
  }
  const why = difference(got.answer, expected);
  if (why) return ['wrong in another way', why];
  if (got.consistent !== clean(expected)) return ['wrong in another way', 'it reports a contradiction that is not there'];
  return null;
}

export const tally = { cases: 0, contradictory: 0, scenarios: 0, resolves: 0, remains: 0, withoutTimes: 0, resolvers: 0, loops: 0 };

/**
 * One case, against everything a subject says of it. `grid` also checks each
 * scenario against every history on a grid, which only tiny cases allow.
 */
export function judge(c: ResetCase, subject: Scenarios, grid = false) {
  tally.cases++;
  const given = JSON.stringify(c);
  const base = analyse(c).answer;
  const dirty = !clean(base);
  const offered = subject.candidates(c);
  const byId = new Map(c.statements.map((s) => [s.id, s]));
  if (!dirty && offered.length > 0) fail(`statements are offered although nothing contradicts: ${offered}`, c);
  if (new Set(offered).size !== offered.length) fail(`a statement is offered twice: ${offered}`, c);
  for (const id of offered) {
    const statement = byId.get(id);
    if (!statement?.enabled || unassigned(statement)) fail(`${id} is offered but is not in use`, c);
  }
  if (!dirty) return;
  tally.contradictory++;

  const reported = subject.contradictions(c);
  const list = (items: readonly string[]) => [...items].sort().join();
  if (list(reported.clocks) !== list(base.clashing)) fail(`clocks reported as inconsistent are ${reported.clocks}, not ${base.clashing}`, c);
  if (list(reported.ties) !== list(base.setAside)) fail(`contradictions at resets cover ${reported.ties}, not ${base.setAside}`, c);
  if (reported.groups > 0 !== base.conflicted.length > 0) fail(`${reported.groups} contradictions among events are reported`, c);
  for (const id of base.withheld) if (!offered.includes(id)) fail(`${id} is set aside but not offered`, c);
  // Whatever one statement alone accounts for has to be among those offered.
  for (const s of c.statements) {
    if (!s.enabled || unassigned(s) || !clean(analyse(without(c, s.id)).answer)) continue;
    tally.resolvers++;
    if (!offered.includes(s.id)) fail(`leaving out ${s.id} alone settles everything, but it is not offered`, c);
    // Where a reset is involved, such a statement must not have been relied on either.
    if (base.setAside.length > 0 && !base.withheld.includes(s.id) && !base.clashing.includes(epochOfStatement(s) ?? '')) {
      fail(`leaving out ${s.id} alone settles everything, but it is still in use`, c);
    }
  }
  const loops = subject.loops(c);
  for (const { kind, ids } of loops) {
    tally.loops++;
    // A clash at a reset is minimal only against the ties of the sides it was found
    // on, so only that it is a clash is checked. An error stated at a reset cannot
    // be told apart from its reset, so those loops are checked the same way.
    if (kind === 'reset' || ids.some((id) => atReset(byId.get(id)!))) {
      if (clean(analyse(only(c, ids)).answer)) fail(`a ${kind} loop, ${ids}, can all be true`, c);
      continue;
    }
    const apart = untied(c);
    if (clean(analyse(only(apart, ids)).answer)) fail(`a ${kind} loop, ${ids}, can all be true`, c);
    for (const id of ids) {
      if (!clean(analyse(only(apart, ids.filter((other) => other !== id))).answer)) fail(`a ${kind} loop, ${ids}, does not need ${id}`, c);
    }
  }
  // Nothing is offered that has no part in any contradiction.
  const named = new Set([...base.withheld, ...loops.flatMap((l) => l.ids)]);
  const moments = c.clocks.flatMap((clock) =>
    epochsOf(c, clock)
      .filter((e) => base.clashing.includes(e.key))
      .flatMap((e) => [e.begin?.event, e.end?.event]),
  );
  for (const id of offered) {
    const s = byId.get(id)!;
    const r = s.relation;
    const inClash = clockOfStatement(s) !== null && base.clashing.includes(epochOfStatement(s)!);
    const times = (r.kind === 'at' || r.kind === 'within') && moments.includes(r.event);
    if (!named.has(id) && !inClash && !times) fail(`${id} is offered but takes no part in any contradiction`, c);
  }

  for (const id of offered) {
    const left = without(c, id);
    const analysis = analyse(left);
    const got = subject.scenario(c, id);
    const wrong = verdict(got, analysis.answer);
    if (wrong) fail(`without ${id}, ${wrong[0]}: ${wrong[1]}`, c);
    tally.scenarios++;
    if (clean(analysis.answer)) tally.resolves++;
    else tally.remains++;
    if (Object.values(analysis.answer.windows).every((w) => w.status !== 'absolute')) tally.withoutTimes++;
    witnessed(left, analysis);
    if (grid) searched(left, got.answer, analysis.left);
  }
  if (JSON.stringify(c) !== given) fail('the case was changed', c);
}

/** Groups that share nothing with the case: one that holds and one that cannot. */
export const withBystanders = (c: ResetCase): ResetCase => ({
  ...c,
  events: [...c.events, 'x1', 'x2', 'y1', 'y2'],
  clocks: [...c.clocks, 'kx'],
  statements: [
    ...c.statements,
    ...(
      [
        ['u1', { kind: 'reading', event: 'x1', clock: 'kx', shown: 100, early: 0, late: 1 }],
        ['u2', { kind: 'difference', reference: 'x1', target: 'x2', min: 1, max: 2 }],
        ['u3', { kind: 'at', event: 'x1', time: 50 }],
        ['v1', { kind: 'difference', reference: 'y1', target: 'y2', min: 1, max: 1 }],
        ['v2', { kind: 'difference', reference: 'y1', target: 'y2', min: 3, max: 3 }],
      ] as const
    ).map(([id, relation]) => ({ id, relation, enabled: true })),
  ],
});

/** Unrelated groups must be neither offered, nor settled, nor altered by a scenario. */
export function apart(c: ResetCase, subject: Scenarios) {
  const joined = withBystanders(c);
  const offered = subject.candidates(joined);
  const before = subject.candidates(c);
  const expected = [...before, 'v1', 'v2'];
  if ([...offered].sort().join() !== expected.sort().join()) fail(`with other groups added, offered ${offered} and not ${expected}`, c);
  const base = analyse(joined).answer;
  for (const id of before) {
    const { answer, consistent } = subject.scenario(joined, id);
    if (consistent) fail(`leaving out ${id} settled a contradiction it has nothing to do with`, c);
    for (const event of ['x1', 'x2', 'y1', 'y2']) {
      if (JSON.stringify(answer.windows[event]) !== JSON.stringify(base.windows[event])) fail(`leaving out ${id} altered ${event}`, c);
    }
  }
  const own = analyse(c).answer;
  const { answer } = subject.scenario(joined, 'v1');
  for (const event of c.events) {
    if (JSON.stringify(answer.windows[event]) !== JSON.stringify(own.windows[event])) fail(`leaving out v1 altered ${event}`, c);
  }
}
