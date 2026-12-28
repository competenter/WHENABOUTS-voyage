// Adding, changing and removing resets, each as a new network. Nothing here saves.
// See docs/design/clock-resets.md.
import {
  absoluteWindow,
  describeRelation,
  displayAt,
  nextId,
  solve,
  type Clock,
  type ClockId,
  type DriftRate,
  type EventId,
  type Network,
  type Relation,
  type Reset,
  type ResetId,
  type Solution,
  type Statement,
  type StatementId,
} from '../engine';
import { LIMITS } from '../persistence/schema';
import { isGenerated, namesIn, rewordClockIn } from './wording';

export type Placement = 'before' | 'after' | 'unsure';

/** What is said about one reset. Null is not known, and stays that way. */
export interface ResetFacts {
  /** The true time it happened, exact if the two are the same. */
  when: { min: number; max: number } | null;
  /** What the clock showed just before, to the minute. */
  showed: number | null;
  /** What it was set to. */
  setTo: number | null;
  /** How far out it could be just after, either way. Only for a clock set from a trusted source. */
  within: number | null;
}

export type FactName = keyof ResetFacts;

export interface ResetPlan extends ResetFacts {
  reason: string;
  drift: DriftRate | null;
  /** How many resets of this clock came before it. */
  position: number;
  placements: Readonly<Record<StatementId, Placement>>;
}

export type ResetChanges = Partial<ResetFacts & { reason: string }>;

/** Everything whose id must not be handed out again. */
export interface Used {
  statements: readonly { id: string }[];
  resets: readonly { id: string }[];
}

type ClockRelation = Extract<Relation, { clock: ClockId }>;
type ClockStatement = Statement & { relation: ClockRelation };

const aboutClock = (s: Statement, clockId: ClockId): s is ClockStatement => 'clock' in s.relation && s.relation.clock === clockId;

const inPart = (relation: ClockRelation, reset: ResetId | undefined) => relation.epoch === reset;

/** The relation moved to the part a reset began, to the first part, or to neither. */
function moved(relation: ClockRelation, to: ResetId | null | undefined): ClockRelation {
  const { epoch: _, ...rest } = relation;
  return (to === undefined ? rest : { ...rest, epoch: to }) as ClockRelation;
}

const clockIn = (network: Network, id: ClockId) => network.clocks.find((c) => c.id === id)!;

const withClock = (network: Network, clock: Clock): Network => ({
  ...network,
  clocks: network.clocks.map((c) => (c.id === clock.id ? clock : c)),
});

/** The clock with these resets, and no empty list left behind. */
function reset(clock: Clock, resets: Reset[]): Clock {
  const { resets: _, ...rest } = clock;
  return resets.length > 0 ? { ...rest, resets } : rest;
}

/**
 * The statements whose side of a new reset only the user can say. The rest of
 * the part being split follows from what they are: a display or an error at the
 * next reset goes with the later half.
 */
export function needingSide(network: Network, clockId: ClockId, position: number): Statement[] {
  const resets = clockIn(network, clockId).resets ?? [];
  const [last, next] = [resets[position - 1], resets[position]];
  return network.statements.filter(
    (s) =>
      aboutClock(s, clockId) &&
      inPart(s.relation, last?.id) &&
      !(s.relation.kind === 'offset' && typeof s.relation.at === 'string') &&
      !(s.relation.kind === 'reading' && (s.relation.event === last?.event || s.relation.event === next?.event)),
  );
}

/**
 * The sides that are in no doubt: what was seen or checked at a time that other
 * evidence, none of it from this clock, puts wholly before or after the reset.
 */
export function suggestedSides(
  network: Network,
  clockId: ClockId,
  position: number,
  when: ResetFacts['when'],
): Record<StatementId, Placement> {
  const pending = needingSide(network, clockId, position);
  const without = when && solve({ ...network, statements: network.statements.filter((s) => !aboutClock(s, clockId)) });
  const side = ({ relation: r }: Statement): Placement => {
    if (!when || !without) return 'unsure';
    let range: { min: number | null; max: number | null } | null = null;
    if (r.kind === 'calibration') range = r;
    if (r.kind === 'offset' && typeof r.at === 'number') range = { min: r.at, max: r.at };
    if (r.kind === 'reading') {
      const window = absoluteWindow(without, r.event);
      if (window.status === 'absolute') range = window.bounds;
    }
    if (range?.max != null && range.max < when.min) return 'before';
    if (range?.min != null && range.min > when.max) return 'after';
    return 'unsure';
  };
  return Object.fromEntries(pending.map((s) => [s.id, side(s)]));
}

/** The relation that says one fact about a reset. */
function relationFor(network: Network, clockId: ClockId, resetId: ResetId, fact: FactName, facts: ResetFacts): Relation | null {
  const resets = clockIn(network, clockId).resets!;
  const index = resets.findIndex((r) => r.id === resetId);
  const { event } = resets[index]!;
  const last = resets[index - 1]?.id;
  switch (fact) {
    case 'when': {
      const { when } = facts;
      if (!when) return null;
      return when.min === when.max ? { kind: 'at', event, time: when.min } : { kind: 'within', event, min: when.min, max: when.max };
    }
    case 'showed':
      return facts.showed === null
        ? null
        : { kind: 'reading', event, clock: clockId, shown: facts.showed, early: 0, late: 1, ...(last && { epoch: last }) };
    case 'setTo':
      return facts.setTo === null ? null : { kind: 'reading', event, clock: clockId, shown: facts.setTo, early: 0, late: 0, epoch: resetId };
    case 'within':
      return facts.within === null
        ? null
        : { kind: 'offset', clock: clockId, min: -facts.within, max: facts.within, at: 'start', epoch: resetId };
  }
}

/** The statements that give one fact about a reset. Usually one or none. */
export function factStatements(network: Network, clockId: ClockId, resetId: ResetId, fact: FactName): Statement[] {
  const clock = clockIn(network, clockId);
  const { event } = clock.resets!.find((r) => r.id === resetId)!;
  return network.statements.filter(({ relation: r }) => {
    if (fact === 'when') return (r.kind === 'at' || r.kind === 'within') && r.event === event;
    if (fact === 'within') return r.kind === 'offset' && r.clock === clockId && r.epoch === resetId && r.at === 'start';
    const display = displayAt(clock, r);
    return display?.reset.id === resetId && display.side === (fact === 'showed' ? 'before' : 'after');
  });
}

const FACTS: FactName[] = ['when', 'showed', 'setTo', 'within'];

/** Adds a statement for one fact. */
function say(network: Network, relation: Relation, used: Used): Network {
  const id = nextId('s', [...used.statements, ...network.statements]);
  const description = describeRelation(relation, namesIn(network)).slice(0, LIMITS.description);
  return { ...network, statements: [...network.statements, { id, description, relation, enabled: true, origin: 'user' }] };
}

/**
 * The network with one more reset. Statements of the part it splits stay before
 * it, move after it, or are left unplaced, as the plan says.
 */
export function addReset(network: Network, clockId: ClockId, event: EventId, plan: ResetPlan, used: Used): Network {
  const clock = clockIn(network, clockId);
  const resets = clock.resets ?? [];
  const { position } = plan;
  const id = nextId('r', used.resets);
  const [last, next] = [resets[position - 1], resets[position]];
  const added: Reset = {
    id,
    event,
    ...(plan.drift && { drift: { seconds: plan.drift.seconds, per: plan.drift.per } }),
    ...(plan.reason.trim() && { reason: plan.reason.trim() }),
  };
  const pending = new Set(needingSide(network, clockId, position).map((s) => s.id));
  const statements = network.statements.map((s) => {
    if (!aboutClock(s, clockId) || !inPart(s.relation, last?.id)) return s;
    const r = s.relation;
    if (pending.has(s.id)) {
      const side = plan.placements[s.id] ?? 'unsure';
      return side === 'before' ? s : { ...s, relation: moved(r, side === 'after' ? id : null) };
    }
    // What is left belongs to one end of the part or the other.
    const later = (r.kind === 'offset' && r.at === 'end') || (r.kind === 'reading' && r.event === next?.event);
    return later ? { ...s, relation: moved(r, id) } : s;
  });
  const split = withClock(network, reset(clock, [...resets.slice(0, position), added, ...resets.slice(position)]));
  let result = rewordClockIn(network, { ...split, statements }, clockId);
  for (const fact of FACTS) {
    const relation = relationFor(result, clockId, id, fact, plan);
    const same = JSON.stringify(relation);
    if (relation && !result.statements.some((s) => JSON.stringify(s.relation) === same)) result = say(result, relation, used);
  }
  return result;
}

/**
 * Changes what is said about a reset. A fact said by one statement is changed in
 * that statement, which keeps its id, and one said by several is left to them.
 */
export function changeReset(network: Network, clockId: ClockId, resetId: ResetId, changes: ResetChanges, used: Used): Network {
  let result = network;
  if (changes.reason !== undefined) {
    const clock = clockIn(result, clockId);
    const reason = changes.reason.trim();
    const resets = clock.resets!.map((r) => {
      if (r.id !== resetId) return r;
      // The reason is written last, so taking it off and putting it back keeps the order.
      const { reason: _, ...rest } = r;
      return reason ? { ...rest, reason } : rest;
    });
    result = withClock(result, reset(clock, resets));
  }
  for (const fact of FACTS) {
    if (changes[fact] === undefined) continue;
    const current = factStatements(result, clockId, resetId, fact);
    if (current.length > 1) continue;
    const old = current[0];
    const facts = { when: null, showed: null, setTo: null, within: null, [fact]: changes[fact] } as ResetFacts;
    let relation = relationFor(result, clockId, resetId, fact, facts);
    if (!old) {
      if (relation) result = say(result, relation, used);
      continue;
    }
    if (!relation) {
      result = { ...result, statements: result.statements.filter((s) => s !== old) };
      continue;
    }
    // A reading keeps however precise it was said to be.
    if (old.relation.kind === 'reading' && relation.kind === 'reading') relation = { ...old.relation, shown: relation.shown };
    if (JSON.stringify(relation) === JSON.stringify(old.relation)) continue;
    const names = namesIn(result);
    const description = isGenerated(old, names) ? describeRelation(relation, names).slice(0, LIMITS.description) : old.description;
    const next: Statement = { ...old, relation, description, origin: 'user' };
    result = { ...result, statements: result.statements.map((s) => (s === old ? next : s)) };
  }
  return result;
}

export interface Removal {
  network: Network;
  /** Statements that now belong to the part before. */
  moved: Statement[];
  /** Statements that described the reset itself, which go with it. */
  removed: Statement[];
}

/** The network with one reset fewer and the parts either side of it joined. */
export function removeReset(network: Network, clockId: ClockId, resetId: ResetId): Removal {
  const clock = clockIn(network, clockId);
  const resets = clock.resets!;
  const index = resets.findIndex((r) => r.id === resetId);
  const { event } = resets[index]!;
  const last = resets[index - 1]?.id;
  const left = resets.filter((r) => r.id !== resetId);
  const joined: Statement[] = [];
  const removed: Statement[] = [];
  const statements = network.statements.flatMap((s) => {
    if (!aboutClock(s, clockId)) return [s];
    const r = s.relation;
    const ofThis = inPart(r, resetId);
    const ofLast = inPart(r, last);
    const itself =
      (r.kind === 'reading' && r.event === event && (ofThis || ofLast)) ||
      (r.kind === 'offset' && ((ofThis && r.at === 'start') || (ofLast && r.at === 'end')));
    if (itself) {
      removed.push(s);
      return [];
    }
    // With no reset left there is only one part to be in.
    if (r.epoch === null) return left.length === 0 ? [{ ...s, relation: moved(r, undefined) }] : [s];
    if (!ofThis) return [s];
    const next = { ...s, relation: moved(r, last) };
    joined.push(next);
    return [next];
  });
  const result = rewordClockIn(network, { ...withClock(network, reset(clock, left)), statements }, clockId);
  return { network: result, moved: joined, removed };
}

const trouble = ({ clashes, components, graph }: Solution) =>
  clashes.length + components.filter((c) => !c.consistent).length + graph.breaks.length;

/** What would be different after a change: events whose window moves, and whether something stops fitting. */
export function consequences(before: Network, after: Network): { events: EventId[]; contradicts: boolean } {
  const [a, b] = [solve(before), solve(after)];
  const window = (solution: Solution, id: EventId) => JSON.stringify(absoluteWindow(solution, id));
  return {
    events: before.events.map((e) => e.id).filter((id) => window(a, id) !== window(b, id)),
    contradicts: trouble(b) > trouble(a),
  };
}
