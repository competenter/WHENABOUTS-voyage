// An independent check of the application's answers, which imports nothing from it.
// Every bound must match a separate solver, be proved by a chain of statements,
// and be reached by an assignment of times.
import { clockNode, clockOf, greatest, holds, nodesOf, ORIGIN, type Case, type Statement, type Value } from './meaning';
import { allowedBy, betweenChecks, contested, fits, sightings, solveReference, type Reference } from './reference';

export * from './meaning';
export { contested };

export interface Edge {
  from: string;
  to: string;
  weight: number;
  statementId: string;
  /** A second statement that the bound also needs. */
  withId?: string;
}

export interface Claim {
  nodes: string[];
  componentOf: number[];
  components: {
    eventIds: string[];
    clockIds: string[];
    anchored: boolean;
    consistent: boolean;
    conflict: Contradiction | null;
  }[];
  /** Clocks whose own statements cannot all be true. */
  clashes: { clockId: string; contested: string[]; unused: string[]; conflicts: Contradiction[] }[];
  consistent: boolean;
  /** The claimed bound t[b] - t[a] <= distance(a, b). */
  distance: (a: number, b: number) => number;
  /** The window shown for an event's clock time. */
  window: (event: string) => Window;
  /** The window shown for one event measured from another. */
  relative: (reference: string, event: string) => Window;
}

export interface Window {
  status: string;
  min: number | null;
  max: number | null;
}

export interface Contradiction {
  statementIds: string[];
  cycle: Edge[];
  total: number;
  sentences: string[];
}

export type Side = 'earliest' | 'latest';

export interface Chain {
  value: number;
  steps: {
    statementId: string;
    withId?: string;
    from: string;
    to: string;
    weight: number;
    nodeId: string;
    limit: number;
    sentence: string;
    limitSentence: string | null;
  }[];
}

export type Without = { status: 'bounded'; min: number | null; max: number | null } | { status: 'disconnected' };

/** The bracket drawn for one reading, measured from the origin or an event. */
export interface ReadingClaim {
  statementId: string;
  setAside: boolean;
  basis: 'own' | 'linked' | null;
  min: number | null;
  max: number | null;
}

interface Range {
  min: number | null;
  max: number | null;
}

/** What is shown of one clock's error over time. */
export interface HistoryClaim {
  moments: { statementId: string; time: Range; error: Range }[];
  steps: { from: string; to: string; passed: Range; drift: number | null }[];
  /** Minutes ahead at one true time. */
  errorAt(time: number): Range;
}

/** The application under test, reached only through this. */
export interface Subject {
  solve(c: Case): Claim;
  /** Null for a clock that is set aside. */
  history(c: Case, clock: string): HistoryClaim | null;
  readings(c: Case, reference: string): ReadingClaim[];
  chain(c: Case, reference: string, event: string, side: Side): Chain | null;
  without(c: Case, reference: string, event: string, statementId: string): Without;
  tighten(c: Case, extra: Statement): Claim | null;
}

const drifts = (c: Case, s: Statement) => c.rates?.[clockOf(s.relation) ?? ''] !== undefined;

/**
 * Do the statements this step names prove t[to] - t[from] <= weight by themselves?
 * One is enough unless its clock can drift, and then both must be needed.
 */
function proved(c: Case, step: Edge, allowed: readonly Statement[], still = false): boolean {
  const { from, to, weight, statementId, withId } = step;
  const first = allowed.find((s) => s.id === statementId);
  if (!first) return false;
  if (withId === undefined) {
    const [a, b] = nodesOf(first.relation);
    if ((drifts(c, first) && !still) || !((from === a && to === b) || (from === b && to === a))) return false;
    return greatest(first.relation, from, to) <= weight;
  }
  const second = allowed.find((s) => s.id === withId);
  if (!second || !drifts(c, first) || clockOf(first.relation) !== clockOf(second.relation)) return false;
  const alone = Math.min(allowedBy(c, [first], from, to), allowedBy(c, [second], from, to));
  return allowedBy(c, [first, second], from, to) <= weight && alone > weight;
}

/**
 * Is there one moment that all of these speak of, so that even a drifting clock had
 * one error for them? Either one event, or one check and limits that always hold.
 */
function atOnce(statements: readonly Statement[]): boolean {
  const moments = statements.flatMap(({ id, relation: r }) => (r.kind === 'reading' ? [r.event] : r.kind === 'offset' && r.at === undefined ? [] : [`check ${id}`]));
  return statements.every((s) => clockOf(s.relation) === clockOf(statements[0]!.relation)) && new Set(moments).size <= 1;
}

const statementsOf = (step: Edge) => (step.withId === undefined ? [step.statementId] : [step.statementId, step.withId]);

const duration = (s: string) => {
  const m = /^(−)?(?:(\d+) h)?(?: ?(\d+) min)?$/.exec(s);
  if (!m) throw new Error(`Not a duration: ${s}`);
  return (m[1] ? -1 : 1) * (Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
};

const moment = (s: string) => {
  const m = /^Day (-?\d+) (\d\d):(\d\d)$/.exec(s);
  if (!m) throw new Error(`Not a time: ${s}`);
  return (Number(m[1]) - 1) * 1440 + Number(m[2]) * 60 + Number(m[3]);
};

/** Reads an English bound back as [from, to, weight], meaning t[to] - t[from] <= weight. */
export function readSentence(s: string): [string, string, number] {
  let m;
  if ((m = /^(\w+) is (at least|no more than) (.+) (fast|slow)$/.exec(s))) {
    // Bounds on how far ahead the clock is, turned into bounds on its correction.
    const node = clockNode(m[1]!);
    const value = (m[4] === 'fast' ? 1 : -1) * duration(m[3]!);
    const lower = (m[2] === 'at least') === (m[4] === 'fast');
    return lower ? [ORIGIN, node, 0 - value] : [node, ORIGIN, value];
  }
  if ((m = /^(\w+) is not (fast|slow)$/.exec(s))) {
    return m[2] === 'slow' ? [ORIGIN, clockNode(m[1]!), 0] : [clockNode(m[1]!), ORIGIN, 0];
  }
  if ((m = /^(\w+) showed no (later|earlier) than (Day .+) for (\w+)$/.exec(s))) {
    return m[2] === 'later' ? [clockNode(m[1]!), m[4]!, moment(m[3]!)] : [m[4]!, clockNode(m[1]!), -moment(m[3]!)];
  }
  if ((m = /^(\w+) is no later than (Day.*)$/.exec(s))) return [ORIGIN, m[1]!, moment(m[2]!)];
  if ((m = /^(\w+) is no earlier than (Day.*)$/.exec(s))) return [m[1]!, ORIGIN, -moment(m[2]!)];
  if ((m = /^(\w+) is (?:no more than|at most) (.+) after (\w+)$/.exec(s))) return [m[3]!, m[1]!, duration(m[2]!)];
  if ((m = /^(\w+) is at least (.+) before (\w+)$/.exec(s))) return [m[3]!, m[1]!, -duration(m[2]!)];
  if ((m = /^(\w+) is at least (.+) after (\w+)$/.exec(s))) return [m[1]!, m[3]!, -duration(m[2]!)];
  if ((m = /^(\w+) is no more than (.+) before (\w+)$/.exec(s))) return [m[1]!, m[3]!, duration(m[2]!)];
  if ((m = /^(\w+) is at least ([+−]?.+) from (\w+)$/.exec(s))) return [m[1]!, m[3]!, -duration(m[2]!.replace('+', ''))];
  if ((m = /^(\w+) is at most ([+−]?.+) from (\w+)$/.exec(s))) return [m[3]!, m[1]!, duration(m[2]!.replace('+', ''))];
  throw new Error(`Unreadable sentence: ${s}`);
}

export const counts = {
  cases: 0,
  consistent: 0,
  conflicts: 0,
  bounds: 0,
  unbounded: 0,
  chains: 0,
  whatIfs: 0,
  sentences: 0,
  tightenings: 0,
  clashingClocks: 0,
  readingRanges: 0,
  checksApart: 0,
  histories: 0,
  errors: 0,
};

class Mismatch extends Error {
  constructor(why: string, c: Case) {
    super(`${why}\n${JSON.stringify(c)}`);
  }
}

function expect(condition: unknown, why: string, c: Case): asserts condition {
  if (!condition) throw new Mismatch(why, c);
}

/** Times stay far below this, so it stands for "as far as you like". */
const HUGE = 1e13;

const references = new WeakMap<Case, Reference>();

/** The separate solver's answer for a case, worked out once. */
export function referenceFor(c: Case): Reference {
  let known = references.get(c);
  if (!known) references.set(c, (known = solveReference(c)));
  return known;
}

/** The enabled statements that may be used: nothing from a clock that contradicts itself. */
export const usable = (c: Case): Statement[] => referenceFor(c).usable;

/** Two checks that a drifting clock could not have met, with the numbers given for it. */
function checkBetween(c: Case, edge: Edge, allowed: readonly Statement[], sentence: string) {
  counts.checksApart++;
  const clock = clockOf(allowed.find((s) => s.id === edge.statementId)!.relation)!;
  const found = betweenChecks(c, clock, edge.statementId, edge.withId ?? '');
  expect(found && edge.from === ORIGIN, 'not two checks of one clock', c);
  const { shown, gap, passed } = found;
  expect(edge.weight === gap - passed, 'how far two checks miss each other', c);
  let m;
  if ((m = /^(\w+) moved on by (no more than|at least) (.+) between the two, which takes (no more than|at least) (.+), but (at least|no more than) (.+) passed$/.exec(sentence))) {
    const sign = m[2] === 'no more than' ? 1 : -1;
    expect(m[4] === m[2] && m[6] !== m[2], `words: ${sentence}`, c);
    expect(
      m[1] === clock && sign * duration(m[3]!) === shown && sign * duration(m[5]!) === gap && sign * duration(m[7]!) === passed,
      `numbers: ${sentence}`,
      c,
    );
  } else if ((m = /^(\w+) went back by at least (.+) between the two, while at least (.+) passed$/.exec(sentence))) {
    expect(m[1] === clock && 0 - duration(m[2]!) === shown && duration(m[3]!) === passed, `numbers: ${sentence}`, c);
  } else throw new Mismatch(`Unreadable sentence: ${sentence}`, c);
}

/** A contradiction's loop must be closed, negative, and proved step by step. */
function checkLoop(c: Case, conflict: Contradiction, allowed: Statement[]) {
  const { cycle, total, sentences, statementIds } = conflict;
  let sum = 0;
  const still = atOnce(allowed.filter((s) => statementIds.includes(s.id)));
  cycle.forEach((edge, i) => {
    sum += edge.weight;
    expect(statementsOf(edge).every((id) => allowed.some((x) => x.id === id)), 'conflict uses a statement that is not in use', c);
    expect(edge.to === cycle[(i + 1) % cycle.length]!.from, 'conflict loop is open', c);
    counts.sentences++;
    if (edge.from === edge.to) return checkBetween(c, edge, allowed, sentences[i]!);
    expect(proved(c, edge, allowed, still), 'conflict step is not implied', c);
    const [from, to, weight] = readSentence(sentences[i]!);
    expect(from === edge.from && to === edge.to && weight === edge.weight, `conflict sentence: ${sentences[i]}`, c);
  });
  if (cycle.length > 1) expect(cycle.every((e) => e.from !== e.to), 'conflict step goes nowhere', c);
  expect(sum === total && total < 0, 'conflict total', c);
  expect(same([...new Set(cycle.flatMap(statementsOf))], statementIds), 'conflict lists other statements', c);
}

const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/** Exactly the self-contradicting clocks are set aside, whole, and nothing else changes. */
function checkClashes(c: Case, subject: Subject, claim: Claim) {
  const wrong = referenceFor(c).contested;
  const bad = [...wrong.keys()];
  expect(same(claim.clashes.map((x) => x.clockId), bad), 'wrong clocks judged inconsistent', c);
  for (const clash of claim.clashes) {
    counts.clashingClocks++;
    const own = c.statements.filter((s) => s.enabled && clockOf(s.relation) === clash.clockId);
    expect(same(clash.contested, wrong.get(clash.clockId)!), 'wrong statements blamed', c);
    expect(same(clash.unused, own.map((s) => s.id)), 'a set-aside clock is still partly in use', c);
    expect(clash.conflicts.length > 0, 'an inconsistent clock is not explained', c);
    for (const conflict of clash.conflicts) checkLoop(c, conflict, own);
  }
  if (bad.length === 0) return;
  const without: Case = {
    ...c,
    statements: c.statements.filter((s) => !bad.includes(clockOf(s.relation)!)),
  };
  const clean = subject.solve(without);
  for (const x of c.events) {
    expect(text(clean.window(x)) === text(claim.window(x)), `a bad clock changes the window of ${x}`, c);
    for (const y of c.events) {
      expect(text(clean.relative(x, y)) === text(claim.relative(x, y)), `a bad clock changes the gap ${x} to ${y}`, c);
    }
  }
}

/**
 * The earliest or latest assignment seen from node a, built from the claimed
 * distances and then checked against the statements themselves.
 */
function witnesses(c: Case, claim: Claim, statements: Statement[], members: Set<string>) {
  const { nodes } = claim;
  const n = nodes.length;
  const lowest = nodes.map((_, j) => {
    let least = Infinity;
    for (let i = 0; i < n; i++) least = Math.min(least, claim.distance(i, j));
    return least;
  });
  const within = statements.filter((s) => nodesOf(s.relation).every((v) => v === ORIGIN || members.has(v)));
  return (a: number, side: Side) => {
    const t = nodes.map((_, j) =>
      side === 'latest'
        ? Math.min(claim.distance(a, j), HUGE + lowest[j]!)
        : Math.max(-claim.distance(j, a), -HUGE + lowest[j]!),
    );
    const at: Value = (node) => t[nodes.indexOf(node)]! - t[0]!;
    return within.every((s) => drifts(c, s) || holds(s.relation, at)) && fits(c, within, at) ? t : null;
  };
}

const text = ({ status, min, max }: Window) => `${status} ${min} ${max}`;

/** The shown windows must say exactly what the bounds and groups say. */
function checkWindows(c: Case, claim: Claim) {
  const groups = referenceFor(c);
  const component = (node: string) => claim.components[claim.componentOf[claim.nodes.indexOf(node)]!]!;
  const bounds = (from: string, to: string) => {
    const a = claim.nodes.indexOf(from);
    const b = claim.nodes.indexOf(to);
    const low = claim.distance(b, a);
    const high = claim.distance(a, b);
    return { min: low === Infinity ? null : 0 - low, max: high === Infinity ? null : high };
  };
  const none = { min: null, max: null };
  for (const x of c.events) {
    const own = component(x);
    const shown = !own.consistent
      ? { status: 'conflicted', ...none }
      : !groups.anchored(x)
        ? { status: 'unanchored', ...none }
        : { status: 'absolute', ...bounds(ORIGIN, x) };
    expect(text(claim.window(x)) === text(shown), `shown window of ${x}`, c);
    for (const y of c.events) {
      const linked = groups.sameGroup(x, y) || (groups.anchored(x) && groups.anchored(y));
      const between =
        !own.consistent || !component(y).consistent
          ? { status: 'conflicted', ...none }
          : !linked
            ? { status: 'independent', ...none }
            : { status: 'related', ...bounds(x, y) };
      expect(text(claim.relative(x, y)) === text(between), `shown gap from ${x} to ${y}`, c);
    }
  }
}

const without = new WeakMap<Statement, WeakMap<Case, Case>>();

/** The case with one statement taken out, kept so that it is only solved once. */
function leaveOut(c: Case, statement: Statement): Case {
  let known = without.get(statement);
  if (!known) without.set(statement, (known = new WeakMap()));
  let rest = known.get(c);
  if (!rest) known.set(c, (rest = { ...c, statements: c.statements.filter((s) => s !== statement) }));
  return rest;
}

/**
 * What one reading may be shown to say. Its clock's error comes from what is said
 * of that clock directly, or else from the case as it stands without the reading.
 */
export function readingRange(c: Case, reading: Statement, reference: string): Omit<ReadingClaim, 'statementId'> {
  const nothing = { basis: null, min: null, max: null };
  const r = reading.relation;
  if (r.kind !== 'reading') throw new Error('not a reading');
  const whole = referenceFor(c);
  if (whole.contested.has(r.clock)) return { setAside: true, ...nothing };
  if (r.event === reference) return { setAside: false, ...nothing };
  const clock = clockNode(r.clock);

  // Where each other statement about this clock leads from, and so what it and the reading say together.
  const others = c.statements
    .filter((s) => s.enabled && s !== reading && clockOf(s.relation) === r.clock)
    .map((s) => ({ s, from: nodesOf(s.relation).find((node) => node !== clock)! }))
    .filter(({ from }) => from !== r.event);
  const pair = (s: Statement, from: string, to: string) => allowedBy(c, [s, reading], from, to);
  const direct = others.filter(({ from }) => from === reference);
  let max = Math.min(Infinity, ...direct.map(({ s }) => pair(s, reference, r.event)));
  let min = 0 - Math.min(Infinity, ...direct.map(({ s }) => pair(s, r.event, reference)));
  const own = max < Infinity || min > -Infinity;
  if (!own) {
    const rest = referenceFor(leaveOut(c, reading));
    // The clock may agree only because this reading is gone, but then nothing is shown for it.
    if (!whole.sound(clock) || !rest.sound(clock) || !rest.sound(reference)) return { setAside: false, ...nothing };
    if (c.rates?.[r.clock]) {
      max = Math.min(Infinity, ...others.map(({ s, from }) => rest.greatest(reference, from) + pair(s, from, r.event)));
      min = 0 - Math.min(Infinity, ...others.map(({ s, from }) => pair(s, r.event, from) + rest.greatest(from, reference)));
    } else {
      max = rest.greatest(reference, clock) + greatest(r, clock, r.event);
      min = 0 - (rest.greatest(clock, reference) + greatest(r, r.event, clock));
    }
  }
  if (max === Infinity && min === -Infinity) return { setAside: false, ...nothing };
  return { setAside: false, basis: own ? 'own' : 'linked', min: min === -Infinity ? null : min, max: max === Infinity ? null : max };
}

/** Every bracket is what its reading says, contains the window, and with the rest gives exactly the window. */
function checkReadings(c: Case, subject: Subject, claim: Claim) {
  const readings = c.statements.filter((s) => s.enabled && s.relation.kind === 'reading');
  if (readings.length === 0) return;
  for (const reference of [ORIGIN, ...c.events]) {
    const shown = subject.readings(c, reference);
    expect(shown.map((r) => r.statementId).join() === readings.map((s) => s.id).join(), 'readings shown', c);
    readings.forEach((s, i) => {
      counts.readingRanges++;
      const { statementId: _, ...said } = shown[i]!;
      expect(JSON.stringify(said) === JSON.stringify(readingRange(c, s, reference)),`range shown for ${s.id} from ${reference}`, c);
      if (!said.basis || s.relation.kind !== 'reading') return;
      const { event } = s.relation;
      const seen = (from: Claim) => (reference === ORIGIN ? from.window(event) : from.relative(reference, event));
      const window = seen(claim);
      if (window.min === null && window.max === null) return;
      expect(low(window.min) >= low(said.min) && high(window.max) <= high(said.max), `window of ${event} leaves a reading`, c);
      if (said.basis === 'own') return;
      const rest = seen(subject.solve(leaveOut(c, s)));
      expect(
        Math.max(low(rest.min), low(said.min)) === low(window.min) && Math.min(high(rest.max), high(said.max)) === high(window.max),
        `the reading ${s.id} and the rest do not give the window of ${event}`,
        c,
      );
    });
  }
}

const PERIOD = { hour: 3600, day: 86_400, week: 604_800 };
const low = (n: number | null) => n ?? -Infinity;
const high = (n: number | null) => n ?? Infinity;
const near = (a: number, b: number) => a === b || Math.abs(a - b) < 1e-6;

/**
 * A clock's possible error at a few times, each worked out from every sighting in
 * turn, and the time that may have passed between one sighting and the next.
 */
function checkHistories(c: Case, subject: Subject, error: ErrorAt | null) {
  const reference = referenceFor(c);
  for (const clock of c.clocks ?? []) {
    const history = subject.history(c, clock);
    expect((history === null) === reference.contested.has(clock), `whether ${clock} has a history`, c);
    if (!history) continue;
    counts.histories++;
    const rate = c.rates?.[clock];
    const slope = rate ? rate.seconds / PERIOD[rate.per] : 0;
    const { seen, always } = sightings(reference.usable, clock);
    const spots = seen.map((s) => {
      const known = s.moment === null && reference.sound(s.node) && reference.anchored(s.node);
      const [first, last] = s.moment ?? (known ? [0 - reference.greatest(s.node, ORIGIN), reference.greatest(ORIGIN, s.node)] : [-Infinity, Infinity]);
      return { ...s, first, last };
    });
    const ends = spots.flatMap((s) => [s.first, s.last]).filter(Number.isFinite);
    const times = [0, 777, ...ends, ...ends.map((t, i) => (t + ends[(i + 1) % ends.length]!) / 2)];
    const at = (time: number) => ({
      min: Math.max(-Infinity, ...always.map((a) => a.min), ...spots.map((s) => s.low - s.last - (slope && slope * Math.abs(time - s.last)))),
      max: Math.min(Infinity, ...always.map((a) => a.max), ...spots.map((s) => s.high - s.first + (slope && slope * Math.abs(time - s.first)))),
    });
    for (const time of times) {
      counts.errors++;
      const claimed = history.errorAt(time);
      const { min, max } = at(time);
      expect(near(low(claimed.min), min) && near(high(claimed.max), max), `error of ${clock} at ${time}: ${claimed.min} to ${claimed.max}, not ${min} to ${max}`, c);
      if (!error) continue;
      const really = error(clock, time);
      expect(really >= min - 1e-6 && really <= max + 1e-6, `the true error of ${clock} at ${time} is outside its range`, c);
    }

    expect(same(history.moments.map((m) => m.statementId), seen.map((s) => s.id)), `moments of ${clock}`, c);
    for (const m of history.moments) {
      const s = spots.find((x) => x.id === m.statementId)!;
      expect(low(m.time.min) === s.first && high(m.time.max) === s.last, `true time of ${m.statementId}`, c);
      // Nothing that is possible at any instant of the window may be left out.
      for (const time of [...times, s.first, s.last]) {
        if (!Number.isFinite(time) || time < s.first || time > s.last) continue;
        const { min, max } = at(time);
        const [least, most] = [Math.max(min, s.low - time), Math.min(max, s.high - time)];
        if (least > most) continue;
        expect(low(m.error.min) <= least + 1e-6 && high(m.error.max) >= most - 1e-6, `error of ${clock} for ${m.statementId}`, c);
      }
    }
    for (const step of history.steps) {
      const [a, b] = [step.from, step.to].map((id) => spots.find((s) => s.id === id)!);
      if (!rate || !reference.sound(a!.node) || !reference.sound(b!.node)) continue;
      const most = reference.greatest(a!.node, b!.node);
      const least = 0 - reference.greatest(b!.node, a!.node);
      // Exact between two events. With a check at either end it may be wider than it need be, never narrower.
      const events = a!.moment === null && b!.moment === null;
      const [first, last] = [low(step.passed.min), high(step.passed.max)];
      expect(events ? first === least && last === most : first <= least && last >= most, `time from ${step.from} to ${step.to}`, c);
      const longest = Math.max(Math.abs(first), Math.abs(last));
      const allowed = (longest * 60 * rate.seconds) / PERIOD[rate.per];
      expect(step.drift === null ? longest === Infinity : step.drift >= allowed && step.drift < allowed + 1, `drift from ${step.from} to ${step.to}`, c);
    }
  }
}

/** How far ahead a clock really was, for a made-up case. */
export type ErrorAt = (clock: string, time: number) => number;

/** These clocks and their rates. */
const only = (c: Case, clocks: string[]) => ({
  clocks,
  ...(c.rates && { rates: Object.fromEntries(Object.entries(c.rates).filter(([clock]) => clocks.includes(clock))) }),
});

/** Throws at the first thing the application claims that does not check out. */
export function verify(c: Case, subject: Subject, extra: Statement, truth: Value | null, error: ErrorAt | null = null): void {
  counts.cases++;
  const claim = subject.solve(c);
  const { nodes } = claim;
  const n = nodes.length;
  const live = usable(c);
  const clocks = c.clocks ?? [];

  expect(nodes.join() === [ORIGIN, ...c.events, ...clocks.map(clockNode)].join(), 'unexpected nodes', c);
  if (truth && !c.rates && c.statements.every((s) => !s.enabled || holds(s.relation, truth))) {
    expect(claim.consistent, 'a true timeline was judged inconsistent', c);
  }
  // With drift, a truth is only given when everything said is true. Its times fall between minutes.
  if (truth && c.rates) {
    expect(claim.consistent, 'a true history was judged inconsistent', c);
    const minute = (node: string) => Math.floor(truth(node));
    const inside = [ORIGIN, ...c.events].map((node) => nodes.indexOf(node));
    for (const a of inside)
      for (const b of inside)
        expect(minute(nodes[b]!) - minute(nodes[a]!) <= claim.distance(a, b), 'a true history was excluded', c);
  }
  expect(
    claim.consistent === (claim.clashes.length === 0 && claim.components.every((x) => x.consistent)),
    'overall consistency flag',
    c,
  );
  checkClashes(c, subject, claim);
  if (claim.consistent) counts.consistent++;

  const reference = referenceFor(c);
  const label = (node: string) => claim.componentOf[nodes.indexOf(node)]!;
  for (const x of nodes.slice(1)) {
    expect(reference.anchored(x) === claim.components[label(x)]!.anchored, `whether ${x} has known times`, c);
    expect(reference.sound(x) === claim.components[label(x)]!.consistent, `whether the group of ${x} is consistent`, c);
    for (const y of nodes.slice(1))
      expect(reference.sameGroup(x, y) === (label(x) === label(y)), `grouping of ${x} and ${y}`, c);
  }

  const membersOf = (component: Claim['components'][number]) =>
    new Set([...component.eventIds, ...component.clockIds.map(clockNode)]);

  for (const component of claim.components) {
    const members = membersOf(component);
    const own = live.filter((s) => nodesOf(s.relation).some((v) => members.has(v)));
    const alone: Case = { ...only(c, component.clockIds), events: component.eventIds, statements: own };
    const apart = subject.solve(alone);
    expect(apart.consistent === component.consistent, 'a group is affected by another', alone);
    if (component.consistent) {
      for (const id of component.eventIds)
        expect(text(apart.window(id)) === text(claim.window(id)), `window of ${id} depends on another group`, c);
    }
  }
  checkWindows(c, claim);
  checkReadings(c, subject, claim);
  checkHistories(c, subject, error);

  for (const component of claim.components) {
    const { conflict } = component;
    expect(component.consistent === (conflict === null), 'consistency flag and conflict disagree', c);
    if (conflict) {
      counts.conflicts++;
      checkLoop(c, conflict, live);
      const { statementIds } = conflict;
      for (const id of statementIds) {
        const rest: Case = { ...c, statements: live.filter((s) => statementIds.includes(s.id) && s.id !== id) };
        const solved = subject.solve(rest);
        const all = witnesses(rest, solved, rest.statements, new Set(nodes.slice(1)));
        const sound = nodes.every(referenceFor(rest).sound);
        expect(sound && solved.components.every((x) => x.consistent) && all(0, 'latest'), 'conflict is not minimal', c);
      }
      continue;
    }

    const members = membersOf(component);
    const reach = witnesses(c, claim, live, members);
    // A drifting clock has no one error to solve for.
    const inside = [...members, ...(component.anchored ? [ORIGIN] : [])]
      .filter((node) => !Object.keys(c.rates ?? {}).some((clock) => clockNode(clock) === node))
      .map((id) => nodes.indexOf(id));
    for (const a of inside) {
      const up = reach(a, 'latest');
      const down = reach(a, 'earliest');
      expect(up && down, 'no assignment of times reaches the claimed bounds', c);
      for (const b of inside) {
        if (a === b) continue;
        const d = claim.distance(a, b);
        const r = claim.distance(b, a);
        const second = reference.greatest(nodes[a]!, nodes[b]!);
        expect(d === second, `bound from ${nodes[a]} to ${nodes[b]} is ${d}, the reference solver says ${second}`, c);
        if (d === Infinity) {
          counts.unbounded++;
          expect(up[b]! - up[a]! >= 1e12, 'claimed unbounded but is not', c);
        } else {
          counts.bounds++;
          expect(up[b]! - up[a]! === d, `upper bound ${d} from ${nodes[a]} to ${nodes[b]} is never reached`, c);
        }
        if (r !== Infinity) expect(down[b]! - down[a]! === 0 - r, 'lower bound is never reached', c);
        // Explanations are measured from a known time or an event, and a clock
        // on its own is only ever explained against known times.
        if (nodes[b] === ORIGIN || component.anchored !== (nodes[a] === ORIGIN)) continue;
        if (nodes[a]!.startsWith('@clock:') || (!component.anchored && nodes[b]!.startsWith('@clock:'))) continue;
        for (const side of ['latest', 'earliest'] as const) checkChain(c, subject, claim, nodes[a]!, nodes[b]!, side);
      }
    }
  }

  const quick = subject.tighten(c, extra);
  if (quick) {
    counts.tightenings++;
    const full = subject.solve({ ...c, statements: [...c.statements, extra] });
    expect(quick.consistent === full.consistent, 'incremental consistency', c);
    expect(quick.componentOf.join() === full.componentOf.join(), 'incremental groups', c);
    const sound = (i: number) => i === 0 || full.components[full.componentOf[i]!]!.consistent;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (sound(i) && sound(j)) expect(quick.distance(i, j) === full.distance(i, j), 'incremental bounds', c);
  }
}

function checkChain(c: Case, subject: Subject, claim: Claim, from: string, to: string, side: Side) {
  const a = claim.nodes.indexOf(from);
  const b = claim.nodes.indexOf(to);
  const bound = side === 'latest' ? claim.distance(a, b) : claim.distance(b, a);
  const chain = subject.chain(c, from, to, side);
  if (!chain) return expect(bound === Infinity, 'a bound has no chain', c);
  counts.chains++;
  expect(chain.value === (side === 'latest' ? bound : 0 - bound), 'chain value', c);
  const ids = chain.steps.flatMap(statementsOf);
  expect(new Set(ids).size === ids.length, 'statement repeated in chain', c);

  let at = from;
  let run = 0;
  for (const step of chain.steps) {
    const [f, t] = side === 'latest' ? [step.from, step.to] : [step.to, step.from];
    expect(f === at, 'chain is broken', c);
    at = t;
    run += step.weight;
    expect(proved(c, step, usable(c)), 'chain step is not implied by usable statements', c);
    expect(step.limit === (side === 'latest' ? run : 0 - run), 'running limit', c);

    counts.sentences += 2;
    const said = readSentence(step.sentence);
    expect(said[0] === step.from && said[1] === step.to && said[2] === step.weight, `step: ${step.sentence}`, c);
    const limit = readSentence(step.limitSentence!);
    const want = side === 'latest' ? [from, step.nodeId, run] : [step.nodeId, from, run];
    expect(limit[0] === want[0] && limit[1] === want[1] && limit[2] === want[2], `limit: ${step.limitSentence}`, c);

    for (const id of statementsOf(step)) {
      counts.whatIfs++;
      const after = referenceFor(leaveOut(c, c.statements.find((s) => s.id === id)!));
      const rest = subject.without(c, from, to, id);
      const linked = (from !== ORIGIN && after.sameGroup(from, to)) || (after.anchored(from) && after.anchored(to));
      expect((rest.status === 'bounded') === linked, 'what-if link', c);
      if (rest.status !== 'bounded') continue;
      expect((rest.max ?? Infinity) === after.greatest(from, to), 'what-if upper bound', c);
      expect((rest.min === null ? Infinity : 0 - rest.min) === after.greatest(to, from), 'what-if lower bound', c);
    }
  }
  expect(at === to, 'chain does not reach its event', c);
}
