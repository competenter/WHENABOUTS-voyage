// Whether each explanation proves what it is shown beside. Everything expected
// comes from the second solver for resets, and every shown sentence is read back
// into the limit it states. Imports nothing from the application.
import { readSentence } from '../checker';
import { clockNode, ORIGIN, type Rate } from '../meaning';
import { close, furthest } from '../reference';
import { fail } from '../resets/check';
import { allEpochs, displayOf, unassigned, type ResetCase, type ResetRelation, type ResetStatement, type Window } from '../resets/model';
import { analyse, limitsFrom, type Analysis } from '../resets/reference';
import { clean, only, untied, without } from '../scenarios/check';

export interface Step {
  statementId: string;
  also: string[];
  drift: { key: string; shown: number | null; gap: number | null } | null;
  tie: { resetId: string; side: 'before' | 'after' | 'order' } | null;
  from: string;
  to: string;
  weight: number;
  nodeId: string;
  limit: number;
  sentence: string;
  running: string | null;
  notes: string[];
}

export interface Chain {
  value: number;
  steps: Step[];
}

export type End = 'earliest' | 'latest';

export interface Side {
  chain: Chain | null;
  open: { events: string[]; clocks: string[] } | null;
  openWords: string[] | null;
}

export interface Explained {
  status: string;
  min: number | null;
  max: number | null;
  earliest: Side;
  latest: Side;
  conflicts: string[][];
  group: string[];
  missing: string[];
  clocks: {
    key: string;
    rate: Rate | null;
    ahead: { min: number | null; max: number | null } | null;
    narrowedBy: { side: End; chain: Chain }[];
    words: string[];
  }[];
  resets: {
    resetId: string;
    event: string;
    time: Window;
    shownBefore: string[];
    shownAfter: string[];
    setAside: string[];
    words: string[];
  }[];
  unused: { statementId: string; why: string }[];
}

export interface Change {
  side: End;
  change: string;
  restored: string[];
  dropped: string[];
  restoredTies: string[];
  droppedTies: string[];
  rerouted: boolean;
  words: string[];
}

export interface Reason {
  statementId: string;
  ground: string;
  text: string;
  kind: string;
}

export interface Explainer {
  explain(c: ResetCase, without: string | null, reference: string, event: string): Explained;
  changes(c: ResetCase, without: string, event: string): Change[];
  reasons(c: ResetCase): Reason[];
  suspects(c: ResetCase): string[];
}

export const tally = { cases: 0, scenarios: 0, windows: 0, chains: 0, steps: 0, sentences: 0, open: 0, clocks: 0, resets: 0, changes: 0, reasons: 0, conflicts: 0 };

const PERIOD = { hour: 3600, day: 86_400, week: 604_800 };
const ENDS = ['earliest', 'latest'] as const;

const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
const listOf = (text: string) => text.split(/, | and /);
const idsOf = (step: Step) => (step.statementId ? [step.statementId, ...step.also] : []);
const cited = (chain: Chain | null) => [...new Set((chain?.steps ?? []).flatMap(idsOf))];
const tiesIn = (chain: Chain | null) => [...new Set((chain?.steps ?? []).flatMap((s) => (s.tie ? [`${s.tie.resetId} ${s.tie.side}`] : [])))];

/** A word in a sentence, back to the node or part of a clock it names. */
const key = (token: string) => token.replace('__', '@');
const node = (token: string) =>
  token.startsWith('@clock:') ? token.replace('__', '@') : token.startsWith('moment__') ? `@moment:${token.slice('moment__'.length)}` : token;

function read(sentence: string): [string, string, number] {
  let m;
  if ((m = /^(\w+) came no earlier than (\w+)$/.exec(sentence))) return [node(m[1]!), node(m[2]!), 0];
  if ((m = /^(\w+) came no later than (\w+)$/.exec(sentence))) return [node(m[2]!), node(m[1]!), 0];
  const [from, to, weight] = readSentence(sentence);
  return [node(from), node(to), weight + 0];
}

function units(text: string, pattern: RegExp, sizes: number[]): number {
  const m = pattern.exec(text);
  if (!m) throw new Error(`Not a length of time: ${text}`);
  return (m[1] ? -1 : 1) * sizes.reduce((sum, size, i) => sum + size * Number(m[i + 2] ?? 0), 0);
}
const minutes = (text: string) => units(text, /^(−)?(?:(\d+) h)?(?: ?(\d+) min)?$/, [60, 1]);
const seconds = (text: string) => units(text, /^(−)?(?:(\d+) h)?(?: ?(\d+) min)?(?: ?(\d+) sec)?$/, [3600, 60, 1]);
const moment = (text: string) => {
  const m = /^Day (-?\d+) (\d\d):(\d\d)$/.exec(text);
  if (!m) throw new Error(`Not a time: ${text}`);
  return (Number(m[1]) - 1) * 1440 + Number(m[2]) * 60 + Number(m[3]);
};

/** "3 min to 5 min fast" and the like, as bounds on how far ahead. */
function ahead(text: string): [number | null, number | null] {
  let m;
  if (text === 'out by an unknown amount') return [null, null];
  if (text === 'exactly right') return [0, 0];
  if (text === 'not slow') return [0, null];
  if (text === 'not fast') return [null, 0];
  if ((m = /^exactly (.+) (fast|slow)$/.exec(text))) {
    const value = (m[2] === 'fast' ? 1 : -1) * minutes(m[1]!);
    return [value, value];
  }
  if ((m = /^between (.+) slow and (.+) fast$/.exec(text))) return [0 - minutes(m[1]!), minutes(m[2]!)];
  if ((m = /^at least (.+) fast$/.exec(text))) return [minutes(m[1]!), null];
  if ((m = /^no more than (.+) slow$/.exec(text))) return [0 - minutes(m[1]!), null];
  if ((m = /^no more than (.+) fast$/.exec(text))) return [null, minutes(m[1]!)];
  if ((m = /^at least (.+) slow$/.exec(text))) return [null, 0 - minutes(m[1]!)];
  if ((m = /^(.+) to (.+) fast$/.exec(text))) return [minutes(m[1]!), minutes(m[2]!)];
  if ((m = /^(.+) to (.+) slow$/.exec(text))) return [0 - minutes(m[2]!), 0 - minutes(m[1]!)];
  throw new Error(`Not an error: ${text}`);
}

const rateSaid = (text: string): Rate => {
  const m = /^up to (.+) (?:an|a) (hour|day|week)$/.exec(text);
  if (!m) throw new Error(`Not a rate: ${text}`);
  return { seconds: seconds(m[1]!), per: m[2] as Rate['per'] };
};
const sameRate = (a: Rate | null, b: Rate | null) => a?.seconds === b?.seconds && a?.per === b?.per;

/** One scenario: the case as the explanations should see it. */
interface Ground {
  c: ResetCase;
  analysis: Analysis;
  byId: Map<string, ResetStatement>;
}

const ground = (c: ResetCase): Ground => ({ c, analysis: analyse(c), byId: new Map(c.statements.map((s) => [s.id, s])) });
const inUse = ({ byId, analysis }: Ground, id: string) => Boolean(byId.get(id)?.enabled) && !analysis.left.statements.has(id);

function mustUse(g: Ground, ids: readonly string[], what: string) {
  for (const id of ids) {
    if (!g.byId.has(id)) fail(`${what} cites ${id}, which does not exist`, g.c);
    if (!g.byId.get(id)!.enabled) fail(`${what} cites ${id}, which is left out`, g.c);
    if (!inUse(g, id)) fail(`${what} cites ${id}, which is set aside`, g.c);
  }
}

function resetNamed({ c }: Ground, resetId: string) {
  for (const clock of c.clocks) {
    const resets = c.resets?.[clock] ?? [];
    const i = resets.findIndex((r) => r.id === resetId);
    if (i >= 0) return { clock, resets, i, event: resets[i]!.event };
  }
  throw new Error(`No reset ${resetId}`);
}

const epochIn = (r: ResetRelation) => ('epoch' in r ? (r.epoch ?? null) : null);

/** A tie is the order a reset puts one statement's moment in, or two resets. */
function checkTie(g: Ground, step: Step) {
  const tie = step.tie!;
  const { clock, resets, i, event } = resetNamed(g, tie.resetId);
  if (g.analysis.left.ties.has(`${tie.resetId} ${tie.side}`)) fail(`relies on the order ${tie.side} ${tie.resetId}, which is set aside`, g.c);
  if (g.analysis.left.resets.has(tie.resetId)) fail(`relies on reset ${tie.resetId}, whose event is contradicted`, g.c);
  let want: [string, string, number];
  if (!step.statementId) {
    // The reset before it whose time is not contradicted.
    const previous = resets.slice(0, i).reverse().find((r) => !g.analysis.left.resets.has(r.id));
    if (tie.side !== 'order' || !previous) fail('an order step with no statement', g.c);
    want = [event, previous!.event, 0];
  } else {
    if (step.also.length > 0 || tie.side === 'order') fail('a tie resting on more than its statement', g.c);
    const r = g.byId.get(step.statementId)!.relation;
    const part = tie.side === 'before' ? (i === 0 ? null : resets[i - 1]!.id) : tie.resetId;
    if (!('clock' in r) || r.clock !== clock || epochIn(r) !== part) fail(`${step.statementId} is not from the ${tie.side} side of ${tie.resetId}`, g.c);
    if (r.kind === 'reading' || r.kind === 'calibration') {
      const seen = r.kind === 'reading' ? r.event : `@moment:${step.statementId}`;
      want = tie.side === 'before' ? [event, seen, 0] : [seen, event, 0];
    } else if (r.kind === 'offset' && typeof r.at === 'number') {
      want = tie.side === 'before' ? [event, ORIGIN, 0 - r.at] : [ORIGIN, event, r.at];
    } else return fail(`${step.statementId} says nothing of order`, g.c);
  }
  if (step.from !== want[0] || step.to !== want[1] || step.weight !== want[2] + 0) fail(`a tie says ${step.from} to ${step.to} ≤ ${step.weight}`, g.c);
}

/** What these statements alone allow t[to] - t[from] to be. */
function allowed({ c }: Ground, ids: readonly string[], from: string, to: string): number {
  const limits = limitsFrom(c, new Set(ids));
  const nodes = [...new Set([ORIGIN, from, to, ...limits.flatMap((l) => [l.from, l.to])])];
  return close(nodes, limits)?.get(from)!.get(to)! ?? -Infinity;
}

/** The moments at which these statements have a clock showing something. */
function seenBy(g: Ground, ids: readonly string[]) {
  return ids.flatMap((id) => {
    const r = g.byId.get(id)!.relation;
    if (r.kind === 'reading') return [{ node: r.event, low: r.shown - r.early, high: r.shown + r.late, from: 0, to: 0 }];
    if (r.kind === 'calibration') {
      const shown = { low: r.shown - r.early, high: r.shown + r.late };
      return [
        { ...shown, node: `@moment:${id}`, from: 0, to: 0 },
        { ...shown, node: ORIGIN, from: r.min, to: r.max },
      ];
    }
    if (r.kind === 'offset' && typeof r.at === 'number') {
      const at: number = r.at;
      return [{ node: ORIGIN, low: at + (r.min ?? -Infinity), high: at + (r.max ?? Infinity), from: at, to: at }];
    }
    return [];
  });
}

function checkStep(g: Ground, step: Step) {
  tally.steps++;
  const ids = idsOf(step);
  mustUse(g, ids, 'a step');
  if (step.tie) return checkTie(g, step);
  if (ids.length === 0) fail('a step rests on nothing', g.c);
  const got = allowed(g, ids, step.from, step.to);
  if (!(got <= step.weight)) fail(`${ids} do not give ${step.from} to ${step.to} ≤ ${step.weight}, only ${got}`, g.c);
  if (ids.length > 1) {
    for (const id of ids) {
      if (allowed(g, ids.filter((other) => other !== id), step.from, step.to) <= step.weight) fail(`a step cites ${id}, which it does not need`, g.c);
    }
  }
  if (step.drift?.shown == null) return;
  const { shown, gap } = step.drift;
  const rate = allEpochs(g.c).find((e) => e.key === step.drift!.key)!.rate!;
  if (gap !== furthest(shown, rate, 'whole')) fail(`at most ${gap} passed while it moved ${shown}`, g.c);
  const seen = seenBy(g, ids);
  const between = seen.some((a) =>
    seen.some((b) => b.high - a.low === shown && a.to + gap - b.from === step.weight && a.node === step.from && b.node === step.to),
  );
  if (!between) fail(`no two of ${ids} are ${shown} apart`, g.c);
}

function checkNotes(g: Ground, step: Step) {
  const notes = [...step.notes];
  const next = () => notes.shift() ?? fail('something a step rests on is not said', g.c);
  if (step.tie) {
    const { clock, event } = resetNamed(g, step.tie.resetId);
    const note = next();
    const want = step.statementId
      ? `${step.statementId} is filed ${step.tie.side} the reset of ${clock} at ${event}.`
      : `The resets of ${clock} happened in the order they are listed.`;
    if (note !== want) fail(`note: ${note}`, g.c);
  }
  if (step.drift && step.drift.shown !== null) {
    const rate = allEpochs(g.c).find((e) => e.key === step.drift!.key)!.rate!;
    const first = next();
    let m =
      /^Between the two readings (\w+) (moved on by at most|went back by at least) (.+)\. Drifting (up to .+?), (?:at most (.+) can truly have passed|the second was at least (.+) before the first)\.$/.exec(
        first,
      );
    if (!m) return fail(`unreadable: ${first}`, g.c);
    const shown = (m[2] === 'moved on by at most' ? 1 : -1) * minutes(m[3]!);
    const gap = m[5] !== undefined ? minutes(m[5]) : 0 - minutes(m[6]!);
    if (key(m[1]!) !== step.drift.key || shown !== step.drift.shown || gap !== step.drift.gap || !sameRate(rateSaid(m[4]!), rate)) {
      fail(`drift: ${first}`, g.c);
    }
    const second = next();
    m = /^Over that time its error can have changed by at most (.+)\. That is the most you allow, not a measured rate\.$/.exec(second);
    if (!m || seconds(m[1]!) !== Math.ceil((Math.abs(gap) * 60 * rate.seconds) / PERIOD[rate.per])) fail(`allowance: ${second}`, g.c);
  } else if (step.drift) {
    for (const id of idsOf(step)) {
      const r = g.byId.get(id)!.relation;
      if (r.kind !== 'offset') continue;
      const rate = allEpochs(g.c).find((e) => e.key === step.drift!.key)!.rate!;
      const note = next();
      const m =
        r.at === undefined
          ? /^(\w+) limits how far out (\w+) was at every moment, so drift needs no allowance\.$/.exec(note)
          : /^(\w+) says how far out (\w+) was at a reset\. It is carried here allowing drift (up to .+?), the most you allow\.$/.exec(note);
      if (!m || m[1] !== id || key(m[2]!) !== step.drift.key || (m[3] && !sameRate(rateSaid(m[3]), rate))) fail(`note: ${note}`, g.c);
    }
  }
  if (notes.length > 0) fail(`more is said of a step than holds: ${notes[0]}`, g.c);
}

/** A chain is unbroken from its reference to its event, and every step of it holds. */
function checkChain(g: Ground, chain: Chain, reference: string, target: string, end: End) {
  tally.chains++;
  const latest = end === 'latest';
  let at = reference;
  let run = 0;
  for (const step of chain.steps) {
    const [from, to] = latest ? [step.from, step.to] : [step.to, step.from];
    if (from !== at) fail(`the ${end} chain for ${target} is broken at ${at}`, g.c);
    at = to;
    run += step.weight;
    if (step.limit !== (latest ? run : 0 - run) || step.nodeId !== (latest ? step.to : step.from)) fail('a running limit is wrong', g.c);
    checkStep(g, step);
    checkNotes(g, step);

    tally.sentences++;
    const said = read(step.sentence);
    if (said[0] !== step.from || said[1] !== step.to || said[2] !== step.weight) fail(`step: ${step.sentence}`, g.c);
    if (step.nodeId === ORIGIN) {
      if (step.running !== null) fail(`a limit is stated for the zero point: ${step.running}`, g.c);
      continue;
    }
    tally.sentences++;
    const limit = read(step.running!);
    const [from_, to_] = latest ? [reference, step.nodeId] : [step.nodeId, reference];
    if (limit[0] !== from_ || limit[1] !== to_ || limit[2] !== run + 0) fail(`limit: ${step.running}`, g.c);
  }
  if (at !== target) fail(`the ${end} chain does not reach ${target}`, g.c);
  if (chain.value !== (latest ? run : 0 - run)) fail('a chain does not add up to its bound', g.c);
}

/** What is said where a side has no limit: everything it is tied to, and why none of it gives one. */
function checkOpen(g: Ground, side: Side, reference: string, event: string, end: End) {
  tally.open++;
  const open = side.open!;
  const words = [...side.openWords!];
  const early = end === 'earliest';
  if (reference !== ORIGIN) {
    const want = `Nothing in use limits how long ${early ? 'before' : 'after'} ${reference} it can be.`;
    if (open.events.length + open.clocks.length > 0 || words.join() !== want) fail(`open gap: ${words}`, g.c);
    return;
  }
  const linked = (other: string) => (early ? g.analysis.most(event, other) : g.analysis.most(other, event)) < Infinity;
  const events = g.c.events.filter((other) => other !== event && linked(other));
  const clocks = allEpochs(g.c)
    .filter((e) => !e.rate && linked(clockNode(e.key)))
    .map((e) => e.key);
  if (!same(open.events, events)) fail(`an ${end} time rests on ${events}, not ${open.events}`, g.c);
  if (!same(open.clocks, clocks)) fail(`an ${end} time could come from clocks ${clocks}, not ${open.clocks}`, g.c);

  const saidEvents: string[] = [];
  const saidClocks: string[] = [];
  for (const word of words) {
    let m;
    if ((m = /^It is tied to (\w+), which has no (earliest|latest) time either\.$/.exec(word))) {
      const other = g.analysis.answer.windows[m[1]!]!;
      if (m[2] !== end || (early ? other.min : other.max) !== null) fail(`open: ${word}`, g.c);
      saidEvents.push(m[1]!);
    } else if ((m = /^It is tied to (\w+), and nothing in use limits how (fast|slow) \1 can have been\.$/.exec(word))) {
      // How fast it can have been is limited by the least that may be added to its readings.
      const correction = g.analysis.answer.corrections[key(m[1]!)]!;
      if ((m[2] === 'fast') !== early || (early ? correction.min : correction.max) !== null) fail(`open: ${word}`, g.c);
      saidClocks.push(key(m[1]!));
    } else if (word !== `Nothing in use limits how ${early ? 'early' : 'late'} it can be.` || events.length + clocks.length > 0) {
      fail(`open: ${word}`, g.c);
    }
  }
  if (!same(saidEvents, events) || !same(saidClocks, clocks)) fail(`open names ${saidEvents} and ${saidClocks}`, g.c);
}

/** What is said where there is no window at all. */
function checkMissing(g: Ground, got: Explained, reference: string, event: string) {
  const { c, analysis } = g;
  if (got.status === 'bounded') {
    if (got.missing.length > 0) fail(`something is missing from a window that is there: ${got.missing}`, c);
    return;
  }
  if (got.status === 'conflicted') {
    if (got.conflicts.length === 0) fail('no contradiction is named', c);
    for (const ids of got.conflicts) {
      tally.conflicts++;
      for (const id of ids) if (!g.byId.get(id)?.enabled) fail(`a contradiction cites ${id}, which is not there`, c);
      if (clean(analyse(only(c, ids)).answer) && clean(analyse(only(untied(c), ids)).answer)) fail(`${ids} can all be true`, c);
    }
    return;
  }
  if (got.status === 'unlinked') {
    if (got.missing.join() !== `No statement in use connects ${event} with ${reference}.`) fail(`unlinked: ${got.missing}`, c);
    return;
  }
  const linked = c.events.filter((other) => other === event || analysis.answer.gaps[`${event}>${other}`]!.status === 'related');
  if (!same(got.group, linked)) fail(`${event} is linked with ${linked}, not ${got.group}`, c);
  const [first, ...rest] = got.missing;
  if (first !== `Nothing in use ties ${event}, or anything linked with it, to a clock time.`) fail(`unanchored: ${first}`, c);
  for (const word of rest) {
    let m;
    if ((m = /^Linked with it: (.+)\.$/.exec(word))) {
      if (!same(listOf(m[1]!), linked.filter((other) => other !== event))) fail(`unanchored: ${word}`, c);
      continue;
    }
    if ((m = /^What is said of (\w+) cannot all be true, so none of that dates anything\.$/.exec(word))) {
      if (!analysis.answer.clashing.includes(key(m[1]!))) fail(`unanchored: ${word}`, c);
    } else if ((m = /^Nothing in use says how far out (\w+) was\.$/.exec(word))) {
      const correction = analysis.answer.corrections[key(m[1]!)];
      if (!correction || correction.status === 'absolute') fail(`unanchored: ${word}`, c);
    } else if ((m = /^Nothing in use ties (\w+) to true time\.$/.exec(word))) {
      // None of the events it read may have a clock time.
      const read = c.statements.filter(
        ({ id, relation: r }) => r.kind === 'reading' && inUse(g, id) && (r.epoch ? `${r.clock}@${r.epoch}` : r.clock) === key(m![1]!),
      );
      const dated = read.some((s) => s.relation.kind === 'reading' && analysis.answer.windows[s.relation.event]!.status === 'absolute');
      if (dated) fail(`unanchored: ${word}`, c);
    } else fail(`unanchored: ${word}`, c);
  }
}

function checkClocks(g: Ground, got: Explained, reference: string, event: string) {
  const { c, analysis } = g;
  const epochs = new Map(allEpochs(c).map((e) => [e.key, e]));
  for (const use of got.clocks) {
    tally.clocks++;
    const epoch = epochs.get(use.key);
    if (!epoch || !sameRate(use.rate, epoch.rate)) fail(`clock ${use.key} is given the wrong drift`, c);
    const token = use.key.replace('@', '__');
    const [first, second, third] = use.words;
    const contradicted = analysis.answer.clashing.includes(use.key);
    if (contradicted && first !== `What is said of ${token} cannot all be true, so it is set aside.`) fail(`clock: ${first}`, c);
    if (epoch.rate && contradicted) {
      if (use.words.length !== 1 || use.ahead !== null || use.narrowedBy.length > 0) fail(`a drifting clock is given one error`, c);
      continue;
    }
    if (epoch.rate) {
      const m = /^(\w+) can drift (up to .+?)\. That is the most it is allowed to, not a measured rate\.$/.exec(first!);
      if (!m || m[1] !== token || !sameRate(rateSaid(m[2]!), epoch.rate) || use.words.length !== 1) fail(`clock: ${first}`, c);
      if (use.ahead !== null || use.narrowedBy.length > 0) fail(`a drifting clock is given one error`, c);
      continue;
    }
    const window = analysis.answer.corrections[use.key]!;
    const want = window.status === 'absolute' ? { min: window.max === null ? null : 0 - window.max + 0, max: window.min === null ? null : 0 - window.min + 0 } : null;
    if (JSON.stringify(use.ahead) !== JSON.stringify(want)) fail(`${use.key} was ${JSON.stringify(want)} ahead, not ${JSON.stringify(use.ahead)}`, c);
    if (!contradicted && first !== `${token} keeps steady time, so it is wrong by the same amount throughout.`) fail(`clock: ${first}`, c);
    if (contradicted) {
      // Only a reading of the moment of a reset is left of a part that contradicts itself.
      const known = want !== null && (want.min !== null || want.max !== null);
      const m = /^What it showed at a reset is still used, and by that it was (.+)\.$/.exec(second ?? '');
      const said = m ? ahead(m[1]!) : null;
      if (known ? !said || said[0] !== want.min || said[1] !== want.max : second !== undefined) fail(`clock: ${second}`, c);
      for (const id of use.narrowedBy.flatMap((n) => cited(n.chain))) {
        const s = g.byId.get(id)!;
        if ('clock' in s.relation && `${s.relation.clock}${epochIn(s.relation) ? `@${epochIn(s.relation)}` : ''}` === use.key && !displayOf(c, s)) {
          fail(`${id} of a part that contradicts itself is relied on`, c);
        }
      }
    } else if (want === null) {
      if (second !== 'Nothing in use says how far out it was.' || third !== undefined) fail(`clock: ${second}`, c);
    } else {
      const m = /^It was (.+)\.$/.exec(second!);
      const said = m ? ahead(m[1]!) : null;
      if (!said || said[0] !== want.min || said[1] !== want.max) fail(`clock: ${second}`, c);
      if (third !== undefined) {
        const names = /^Narrowed by (.+)\.$/.exec(third);
        if (!names || !same(listOf(names[1]!), [...new Set(use.narrowedBy.flatMap((n) => cited(n.chain)))])) fail(`clock: ${third}`, c);
      }
    }
    const sides = window.status === 'absolute' ? ENDS.filter((end) => (end === 'earliest' ? window.min : window.max) !== null) : [];
    if (!same(use.narrowedBy.map((n) => n.side), sides)) fail(`the limits on ${use.key} are not all explained`, c);
    for (const { side, chain } of use.narrowedBy) {
      checkChain(g, chain, ORIGIN, clockNode(use.key), side);
      if (chain.value !== (side === 'earliest' ? window.min : window.max)) fail(`the error of ${use.key} is explained wrongly`, c);
    }
  }
  // Every clock the answer passes through, or was read on, has its assumption shown.
  const passed = [got.earliest.chain, got.latest.chain].flatMap((chain) =>
    (chain?.steps ?? []).flatMap((step) => [
      ...[step.from, step.to].filter((n) => n.startsWith('@clock:')).map((n) => n.slice('@clock:'.length)),
      ...(step.drift ? [step.drift.key] : []),
    ]),
  );
  const own = [event, ...(reference === ORIGIN ? [] : [reference])];
  const readOn = c.statements.flatMap(({ id, relation: r }) =>
    r.kind === 'reading' && own.includes(r.event) && inUse(g, id) ? [r.epoch ? `${r.clock}@${r.epoch}` : r.clock] : [],
  );
  for (const needed of [...passed, ...readOn]) if (!got.clocks.some((use) => use.key === needed)) fail(`nothing is said of clock ${needed}`, c);
}

function whenSaid(text: string): [number | null, number | null] | string {
  let m;
  if (text === 'When that was is not known.') return [null, null];
  if (text === 'When that was cannot be worked out, because what is said of it cannot all be true.') return 'conflicted';
  if ((m = /^That was at (.+)\.$/.exec(text))) return [moment(m[1]!), moment(m[1]!)];
  if ((m = /^That was between (.+) and (.+)\.$/.exec(text))) return [moment(m[1]!), moment(m[2]!)];
  if ((m = /^That was no earlier than (.+)\.$/.exec(text))) return [moment(m[1]!), null];
  if ((m = /^That was no later than (.+)\.$/.exec(text))) return [null, moment(m[1]!)];
  throw new Error(`Unreadable time: ${text}`);
}

function checkResets(g: Ground, got: Explained) {
  const { c, analysis } = g;
  for (const use of got.resets) {
    tally.resets++;
    const { clock, event } = resetNamed(g, use.resetId);
    const window = analysis.answer.windows[event]!;
    if (use.event !== event || JSON.stringify(use.time) !== JSON.stringify(window)) fail(`reset ${use.resetId} is timed wrongly`, c);
    const shown = (side: 'before' | 'after') =>
      c.statements
        .filter((s) => {
          const display = inUse(g, s.id) ? displayOf(c, s) : null;
          return display?.reset.id === use.resetId && display.side === side;
        })
        .map((s) => s.id);
    if (!same(use.shownBefore, shown('before')) || !same(use.shownAfter, shown('after'))) fail(`displays at ${use.resetId} are wrong`, c);
    const aside = (['before', 'after', 'order'] as const).filter((side) => analysis.left.ties.has(`${use.resetId} ${side}`));
    if (!same(use.setAside, aside)) fail(`${aside} of ${use.resetId} is set aside, not ${use.setAside}`, c);

    const [first, second, third, ...rest] = use.words;
    const lead = `${clock} was reset at ${event}. `;
    if (!first!.startsWith(lead)) fail(`reset: ${first}`, c);
    const said = whenSaid(first!.slice(lead.length));
    const want = window.status === 'conflicted' ? 'conflicted' : window.status === 'absolute' ? [window.min, window.max] : [null, null];
    if (JSON.stringify(said) !== JSON.stringify(want)) fail(`reset: ${first}`, c);
    if (second !== 'The reset itself gives no time. It only puts what the clock showed before it earlier than what it showed after.') {
      fail(`reset: ${second}`, c);
    }
    const linked = shown('before').length > 0 && shown('after').length > 0;
    if (third!.includes('links its error') !== linked || third!.includes('not carried over') === linked) fail(`reset: ${third}`, c);
    if (rest.length !== aside.length) fail(`sides set aside are not all said: ${rest}`, c);
  }
  for (const chain of [got.earliest.chain, got.latest.chain]) {
    for (const step of chain?.steps ?? []) {
      if (step.tie && !got.resets.some((r) => r.resetId === step.tie!.resetId)) fail(`nothing is said of reset ${step.tie.resetId}`, c);
    }
  }
}

function checkUnused(g: Ground, got: Explained, reference: string, event: string) {
  const { c, analysis } = g;
  for (const { statementId, why } of got.unused) {
    const s = g.byId.get(statementId)!;
    if (inUse(g, statementId)) fail(`${statementId} is said to be unused but is in use`, c);
    const epoch = 'clock' in s.relation ? (epochIn(s.relation) ? `${s.relation.clock}@${epochIn(s.relation)}` : s.relation.clock) : '';
    const want = !s.enabled
      ? 'off'
      : unassigned(s)
        ? 'unplaced'
        : // What a clock showed at a reset is no part of its own clash.
          analysis.answer.clashing.includes(epoch) && !displayOf(c, s)
          ? 'clash'
          : analysis.answer.withheld.includes(statementId)
            ? 'reset'
            : 'conflict';
    if (why !== want) fail(`${statementId} is unused because of ${want}, not ${why}`, c);
  }
  const own = [event, ...(reference === ORIGIN ? [] : [reference])];
  for (const s of c.statements) {
    const about = Object.values(s.relation).some((v) => typeof v === 'string' && own.includes(v));
    if (s.enabled && about && !inUse(g, s.id) && !got.unused.some((u) => u.statementId === s.id)) fail(`${s.id} is left unsaid`, c);
  }
}

function checkWindow(g: Ground, got: Explained, reference: string, event: string) {
  tally.windows++;
  const { c, analysis } = g;
  const window = reference === ORIGIN ? analysis.answer.windows[event]! : analysis.answer.gaps[`${reference}>${event}`]!;
  const status = { absolute: 'bounded', related: 'bounded', unanchored: 'unanchored', independent: 'unlinked', conflicted: 'conflicted' }[window.status];
  if (got.status !== status) fail(`${event} from ${reference} is ${status}, not ${got.status}`, c);
  if (got.min !== window.min || got.max !== window.max) fail(`${event} from ${reference} is ${window.min} to ${window.max}`, c);
  for (const end of ENDS) {
    const side = got[end];
    const value = end === 'earliest' ? window.min : window.max;
    if ((side.chain !== null) !== (value !== null)) fail(`the ${end} limit of ${event} ${value === null ? 'has a chain' : 'has none'}`, c);
    if (side.chain) {
      checkChain(g, side.chain, reference, event, end);
      if (side.chain.value !== value) fail(`the ${end} chain of ${event} gives ${side.chain.value}, not ${value}`, c);
    }
    const open = status === 'bounded' && value === null;
    if ((side.open !== null) !== open) fail(`the ${end} side of ${event} is ${open ? 'open' : 'not open'}`, c);
    if (open) checkOpen(g, side, reference, event, end);
  }
  checkMissing(g, got, reference, event);
  checkClocks(g, got, reference, event);
  checkResets(g, got);
  checkUnused(g, got, reference, event);
}

/** What is said to differ between the case and a what-if, for one event's clock time. */
function checkChanges(base: Ground, then: Ground, subject: Explainer, c: ResetCase, left: string, event: string) {
  const [now, after] = [null, left].map((id) => subject.explain(c, id, ORIGIN, event));
  const windows = [base, then].map((g) => g.analysis.answer.windows[event]!);
  for (const got of subject.changes(c, left, event)) {
    tally.changes++;
    const end = got.side;
    const [a, b] = windows.map((w) => (w.status === 'absolute' ? (end === 'earliest' ? w.min : w.max) : null));
    const tighter = a !== null && b !== null && (end === 'earliest' ? b! > a! : b! < a!);
    const kind = a === null ? (b === null ? 'none' : 'gained') : b === null ? 'lost' : a === b ? 'same' : tighter ? 'tighter' : 'looser';
    if (got.change !== kind) fail(`without ${left}, the ${end} time of ${event} is ${kind}, not ${got.change}`, then.c);
    const [was, is] = [now![end].chain, after![end].chain];
    const restored = cited(is).filter((id) => !inUse(base, id));
    const dropped = cited(was).filter((id) => !inUse(then, id));
    // An order is not gone by where its side is set aside, or its reset's time is contradicted.
    const unrelied = (g: Ground) => (t: string) => g.analysis.left.ties.has(t) || g.analysis.left.resets.has(t.split(' ')[0]!);
    const restoredTies = tiesIn(is).filter(unrelied(base));
    const droppedTies = tiesIn(was).filter(unrelied(then));
    if (!same(got.restored, restored) || !same(got.dropped, dropped)) fail(`evidence that changed for ${event} is wrong`, then.c);
    if (!same(got.restoredTies, restoredTies) || !same(got.droppedTies, droppedTies)) fail(`order that changed for ${event} is wrong`, then.c);
    // A better limit has to come from something the other case did not have, and a worse one the reverse.
    if (windows.every((w) => w.status !== 'conflicted')) {
      if ((kind === 'gained' || kind === 'tighter') && restored.length + restoredTies.length === 0) fail(`nothing new gives ${event} its limit`, then.c);
      if ((kind === 'lost' || kind === 'looser') && dropped.length + droppedTies.length === 0) fail(`nothing gone explains ${event}`, then.c);
    }
    if (got.rerouted !== (kind === 'same' && !same(cited(was), cited(is)))) fail(`whether ${event} is reached another way`, then.c);

    const [first, ...rest] = got.words;
    const want =
      kind === 'gained'
        ? `It now has ${end === 'earliest' ? 'an' : 'a'} ${end} time.`
        : kind === 'lost'
          ? `It no longer has ${end === 'earliest' ? 'an' : 'a'} ${end} time.`
          : kind === 'tighter' || kind === 'looser'
            ? `The ${end} time is ${b! > a! ? 'later' : 'earlier'} than in your case.`
            : kind === 'none'
              ? `There is no ${end} time either way.`
              : `The ${end} time is the same, ${got.rerouted ? 'reached through other statements' : 'for the same reasons'}.`;
    if (first !== want) fail(`change: ${first}`, then.c);
    const names = (pattern: RegExp) => rest.flatMap((s) => pattern.exec(s)?.[1] ?? []).flatMap(listOf);
    if (!same(names(/^It rests on (.+), not in use in your case now\.$/), restored)) fail(`change: ${rest}`, then.c);
    if (!same(names(/^Your case rests on (.+), not in use in the what-if\.$/), dropped)) fail(`change: ${rest}`, then.c);
    const lines = (restored.length > 0 ? 1 : 0) + (dropped.length > 0 ? 1 : 0) + (restoredTies.length > 0 ? 1 : 0) + (droppedTies.length > 0 ? 1 : 0);
    if (rest.length !== lines) fail(`change: ${rest}`, then.c);
  }
}

/** Words that a reason of each kind has to say. */
const SAYS: Record<string, RegExp> = {
  loop: /cannot all be true together|this is one of them/,
  contested: /disagrees with another statement about the same clock/,
  filed: /as filed, it cannot be on that side/,
  display: /what the clock showed at the reset, on a side that does not fit/,
  part: /cannot be true beside what is said of this part/,
  time: /when the reset happened/,
  error: /how far out the clock was/,
  alone: /without it/,
  beside: /beside the reset, so it is set aside with the rest of that part/,
  misdated: /when a reset happened/,
};

/** Each mark beside a suspect is the one the second solver reaches by the same rules. */
function checkReasons(g: Ground, subject: Explainer) {
  const { c, analysis } = g;
  const reasons = subject.reasons(c);
  const said = new Map<string, Set<string>>();
  for (const { statementId, ground, text } of reasons) {
    tally.reasons++;
    if (!SAYS[ground]?.test(text)) fail(`${statementId} is ${ground}, but it is said: ${text}`, c);
    if (ground !== 'loop') said.set(statementId, (said.get(statementId) ?? new Set()).add(ground));
    // No reason may claim that nothing narrower would do: the search for a single cause can miss one.
    if (/no one statement|only statement/.test(text)) fail(`${statementId} is said to have no narrower cause: ${text}`, c);
  }
  for (const id of new Set([...said.keys(), ...analysis.doubts.keys()])) {
    const got = said.get(id) ?? new Set<string>();
    const want = analysis.doubts.get(id) ?? new Set<string>();
    const marks = (of: ReadonlySet<string>) => [...of].sort().join();
    if (marks(got) !== marks(want)) fail(`${id} is marked "${[...got]}", and should be "${[...want]}"`, c);
  }
}

/** One case: as it stands, without each suspect, and without one other statement. */
export function judge(c: ResetCase, subject: Explainer, pick = 0) {
  tally.cases++;
  const given = JSON.stringify(c);
  const base = ground(c);
  const offered = subject.suspects(c);
  if (!clean(base.analysis.answer)) checkReasons(base, subject);
  const others = c.statements.filter((s) => s.enabled && !offered.includes(s.id));
  const scenarios = [null, ...offered, ...(others.length > 0 ? [others[pick % others.length]!.id] : [])];
  for (const left of scenarios) {
    tally.scenarios++;
    const g = left === null ? base : ground(without(c, left));
    c.events.forEach((event, i) => {
      const from = c.events[(i + 1 + pick) % c.events.length]!;
      for (const reference of [ORIGIN, ...(from === event ? [] : [from])]) {
        checkWindow(g, subject.explain(c, left, reference, event), reference, event);
      }
      if (left !== null) checkChanges(base, g, subject, c, left, event);
    });
  }
  if (JSON.stringify(c) !== given) fail('the case was changed', c);
}
