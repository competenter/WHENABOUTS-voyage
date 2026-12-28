// Validation for anything read from storage or imported from a file.
import {
  epochError,
  rateError,
  relationClock,
  relationError,
  relationEvents,
  type Clock,
  type DriftRate,
  type Network,
  type Relation,
  type Reset,
  type ResetId,
  type Statement,
  type TimelineEvent,
} from '../engine';

export const LIMITS = { events: 200, clocks: 20, statements: 2000, name: 80, description: 300, bytes: 2_000_000, resets: 100, resetChecks: 100 };

/**
 * Why a case has too much about reset clocks to solve promptly, or null. Each
 * reset and each check of a reset clock adds to what every solve has to do.
 */
export function resetSizeProblem({ clocks, statements }: Network): string | null {
  const reset = new Set(clocks.filter((c) => c.resets?.length).map((c) => c.id));
  const resets = clocks.reduce((n, c) => n + (c.resets?.length ?? 0), 0);
  if (resets > LIMITS.resets) return `Reset limit of ${LIMITS.resets} reached.`;
  const checks = statements.filter((s) => s.relation.kind === 'calibration' && reset.has(s.relation.clock)).length;
  return checks > LIMITS.resetChecks ? `A case can hold ${LIMITS.resetChecks} checks of clocks that were reset.` : null;
}

export type ParseResult = { ok: true; network: Network } | { ok: false; error: string };

const ID = /^[A-Za-z0-9_-]{1,40}$/;

class Invalid extends Error {}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Invalid(message);
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const id = (x: unknown): string => {
  check(typeof x === 'string' && ID.test(x), 'Invalid id.');
  return x;
};
const num = (x: unknown): number => {
  check(typeof x === 'number', 'Expected a number.');
  return x;
};
const numOrNull = (x: unknown): number | null => (x === null ? null : num(x));
const text = (x: unknown, max: number, what: string): string => {
  check(typeof x === 'string' && x.length <= max, `${what} must be text of at most ${max} characters.`);
  return x;
};

/** How much a clock drifts, and when its error was known, exist only from version 3. */
const NEEDS_3 = 'Only a version 3 file can hold clocks that drift or errors at a given time.';

function drift(x: unknown, version: number): DriftRate {
  check(version >= 3, NEEDS_3);
  check(isObject(x) && typeof x.seconds === 'number' && typeof x.per === 'string', 'Invalid drift rate.');
  const rate = { seconds: x.seconds, per: x.per as DriftRate['per'] };
  const problem = rateError(rate);
  check(!problem, `Drift: ${problem}`);
  return rate;
}

/**
 * Resets exist only from version 4, with everything that speaks of them. A build
 * that knows nothing of them reads a version 3 file by dropping what it does not
 * recognise, which would leave the two sides of a reset as one clock.
 */
const NEEDS_4 = 'Only a version 4 file can hold clock resets or a time an event falls within.';

function reset(x: unknown, version: number): Reset {
  check(isObject(x), 'Invalid reset.');
  return {
    id: id(x.id),
    event: id(x.event),
    ...(x.drift !== undefined && { drift: drift(x.drift, version) }),
    ...(x.reason !== undefined && { reason: text(x.reason, LIMITS.description, 'A reason') }),
  };
}

/** Which part of a clock's history a statement is about. */
function part(x: Record<string, unknown>, version: number): { epoch?: ResetId | null } {
  if (x.epoch === undefined) return {};
  check(version >= 4, NEEDS_4);
  return { epoch: x.epoch === null ? null : id(x.epoch) };
}

function offsetTime(at: unknown, version: number): { at?: number | 'start' | 'end' } {
  if (at === undefined) return {};
  if (at === 'start' || at === 'end') {
    check(version >= 4, NEEDS_4);
    return { at };
  }
  check(version >= 3, NEEDS_3);
  return { at: num(at) };
}

/** Statements about clocks exist only from version 2. */
function clockRelation(x: Record<string, unknown>, version: number): Relation | null {
  switch (x.kind) {
    case 'reading':
      return {
        kind: 'reading',
        event: id(x.event),
        clock: id(x.clock),
        shown: num(x.shown),
        early: num(x.early),
        late: num(x.late),
        ...part(x, version),
      };
    case 'offset':
      return {
        kind: 'offset',
        clock: id(x.clock),
        min: numOrNull(x.min),
        max: numOrNull(x.max),
        ...offsetTime(x.at, version),
        ...part(x, version),
      };
    case 'calibration':
      return {
        kind: 'calibration',
        clock: id(x.clock),
        shown: num(x.shown),
        early: num(x.early),
        late: num(x.late),
        min: num(x.min),
        max: num(x.max),
        ...part(x, version),
      };
    default:
      return null;
  }
}

function relation(x: unknown, version: number): Relation {
  check(isObject(x), 'Statement is missing its relation.');
  const aboutClock = version >= 2 ? clockRelation(x, version) : null;
  if (aboutClock) return aboutClock;
  switch (x.kind) {
    case 'before':
      return { kind: 'before', first: id(x.first), second: id(x.second) };
    case 'after':
      return { kind: 'after', subject: id(x.subject), reference: id(x.reference) };
    case 'exactly':
      return { kind: 'exactly', reference: id(x.reference), target: id(x.target), minutes: num(x.minutes) };
    case 'between':
      return { kind: 'between', reference: id(x.reference), target: id(x.target), min: num(x.min), max: num(x.max) };
    case 'difference':
      return { kind: 'difference', reference: id(x.reference), target: id(x.target), min: numOrNull(x.min), max: numOrNull(x.max) };
    case 'at':
      return { kind: 'at', event: id(x.event), time: num(x.time) };
    case 'within':
      check(version >= 4, NEEDS_4);
      return { kind: 'within', event: id(x.event), min: numOrNull(x.min), max: numOrNull(x.max) };
    default:
      throw new Invalid('Unknown statement type.');
  }
}

export function parseNetwork(input: unknown): ParseResult {
  try {
    check(isObject(input) && input.format === 'whenabouts', 'This is not a Whenabouts file.');
    const { version } = input;
    check(version === 1 || version === 2 || version === 3 || version === 4, 'Unsupported file version.');
    check(Array.isArray(input.events) && Array.isArray(input.statements), 'Events or statements are missing.');
    const listed: unknown = input.clocks ?? [];
    check(Array.isArray(listed), 'Clocks must be a list.');
    check(version >= 2 || listed.length === 0, 'A version 1 file cannot hold clocks.');
    check(listed.length <= LIMITS.clocks, `Too many clocks (limit ${LIMITS.clocks}).`);
    check(input.events.length <= LIMITS.events, `Too many events (limit ${LIMITS.events}).`);
    check(input.statements.length <= LIMITS.statements, `Too many statements (limit ${LIMITS.statements}).`);

    const events = input.events.map((e: unknown): TimelineEvent => {
      check(isObject(e), 'Invalid event.');
      const name = text(e.name, LIMITS.name, 'An event name');
      check(name.trim() !== '', 'An event name is empty.');
      return { id: id(e.id), name };
    });
    const eventIds = new Set(events.map((e) => e.id));
    check(eventIds.size === events.length, 'Event ids are not unique.');

    const clocks = listed.map((c: unknown): Clock => {
      check(isObject(c), 'Invalid clock.');
      const name = text(c.name, LIMITS.name, 'A clock name');
      check(name.trim() !== '', 'A clock name is empty.');
      const steady = { id: id(c.id), name, ...(c.drift !== undefined && { drift: drift(c.drift, version) }) };
      if (c.resets === undefined) return steady;
      check(version >= 4, NEEDS_4);
      check(Array.isArray(c.resets), 'Resets must be a list.');
      const resets = c.resets.map((r: unknown) => reset(r, version));
      check(resets.every((r) => eventIds.has(r.event)), `Clock ${steady.id} has a reset at a missing event.`);
      check(new Set(resets.map((r) => r.event)).size === resets.length, `Clock ${steady.id} is reset twice at the same event.`);
      return resets.length === 0 ? steady : { ...steady, resets };
    });
    const clockById = new Map(clocks.map((c) => [c.id, c]));
    check(clockById.size === clocks.length, 'Clock ids are not unique.');
    const resetIds = clocks.flatMap((c) => c.resets ?? []).map((r) => r.id);
    check(new Set(resetIds).size === resetIds.length, 'Reset ids are not unique.');

    const statements = input.statements.map((s: unknown): Statement => {
      check(isObject(s), 'Invalid statement.');
      check(typeof s.enabled === 'boolean', 'Statement "enabled" must be true or false.');
      check(s.origin === 'user' || s.origin === 'drag', 'Invalid statement origin.');
      check(s.typed === undefined || typeof s.typed === 'boolean', 'Statement "typed" must be true or false.');
      const parsed: Statement = {
        id: id(s.id),
        description: text(s.description, LIMITS.description, 'A description'),
        relation: relation(s.relation, version),
        enabled: s.enabled,
        origin: s.origin,
        ...(s.typed === true && { typed: true }),
      };
      const problem = relationError(parsed.relation);
      check(!problem, `Statement ${parsed.id}: ${problem}`);
      check(relationEvents(parsed.relation).every((e) => eventIds.has(e)), `Statement ${parsed.id} refers to a missing event.`);
      const named = relationClock(parsed.relation);
      if (named !== null) {
        const clock = clockById.get(named);
        check(clock, `Statement ${parsed.id} refers to a missing clock.`);
        const misplaced = epochError(clock, parsed.relation);
        check(!misplaced, `Statement ${parsed.id}: ${misplaced}`);
      }
      return parsed;
    });
    check(new Set(statements.map((s) => s.id)).size === statements.length, 'Statement ids are not unique.');
    const tooLarge = resetSizeProblem({ events, clocks, statements });
    check(!tooLarge, tooLarge!);

    return { ok: true, network: { events, clocks, statements } };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, error: error.message };
    throw error;
  }
}

export function parseJson(json: string): ParseResult {
  if (json.length > LIMITS.bytes) return { ok: false, error: 'File is too large.' };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }
  return parseNetwork(data);
}

const speaksOfResets = ({ relation: r }: Statement) =>
  r.kind === 'within' || ('clock' in r && r.epoch !== undefined) || (r.kind === 'offset' && typeof r.at === 'string');

/**
 * Written in the oldest version that can hold it, exactly as before. A build that
 * knows nothing of drift or resets must refuse such a case, not misread it.
 */
export function serialise({ events, clocks, statements }: Network): string {
  const version = () => {
    if (clocks.some((c) => c.resets) || statements.some(speaksOfResets)) return 4;
    if (clocks.some((c) => c.drift) || statements.some(({ relation: r }) => r.kind === 'offset' && r.at !== undefined)) return 3;
    return clocks.length === 0 ? 1 : 2;
  };
  const written = version();
  const body = written === 1 ? { version: 1, events, statements } : { version: written, events, clocks, statements };
  return JSON.stringify({ format: 'whenabouts', ...body }, null, 2);
}
