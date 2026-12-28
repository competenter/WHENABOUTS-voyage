import { epochError, MAX_MINUTES, toMinutes, type Clock, type Relation, type RelationKind, type TimelineEvent } from '../engine';

/** Types that relate one event to another, and so have a reading order for A and B. */
type Paired = 'before' | 'after' | 'exactly' | 'between' | 'difference';
/** How exactly a clock's display was read. 'custom' only arrives from an imported file. */
export type Precision = 'minute' | 'exact' | 'about' | 'custom';
export type Range = 'between' | 'atLeast' | 'atMost';
export type Way = 'fast' | 'slow';

export interface Draft {
  kind: RelationKind;
  a: string;
  b: string;
  x: string;
  y: string;
  /** The time for "at", and what a clock showed. */
  day: string;
  clock: string;
  /** The last two-event type, which says what order A and B are in while the type is another. */
  paired: Paired;
  clockId: string;
  precision: Precision;
  slack: string;
  under: string;
  over: string;
  range: Range;
  lo: string;
  loWay: Way;
  hi: string;
  hiWay: Way;
  /** Whether an offset held throughout, at the time in `day` and `clock`, or at a reset. */
  when: 'always' | 'moment' | 'start' | 'end';
  /**
   * The part of a reset clock's history: 'first', the id of the reset it followed,
   * or 'unknown'. Empty until chosen.
   */
  epoch: string;
  fromDay: string;
  fromClock: string;
  toDay: string;
  toClock: string;
}

export type Field =
  | 'a'
  | 'b'
  | 'x'
  | 'y'
  | 'day'
  | 'clock'
  | 'clockId'
  | 'epoch'
  | 'when'
  | 'slack'
  | 'under'
  | 'over'
  | 'lo'
  | 'hi'
  | 'fromDay'
  | 'fromClock'
  | 'toDay'
  | 'toClock';
export type DraftErrors = Partial<Record<Field, string>>;

export const emptyDraft: Draft = {
  kind: 'between',
  a: '',
  b: '',
  x: '',
  y: '',
  day: '1',
  clock: '12:00',
  paired: 'between',
  clockId: '',
  precision: 'minute',
  slack: '2',
  under: '0',
  over: '1',
  range: 'between',
  lo: '',
  loWay: 'fast',
  hi: '',
  hiWay: 'fast',
  when: 'always',
  epoch: '',
  fromDay: '1',
  fromClock: '12:00',
  toDay: '1',
  toClock: '12:01',
};

/** What a statement can tell of, and the ways of saying it, in the words that join the blanks. */
export const GROUPS: { name: string; kinds: [RelationKind, string][] }[] = [
  {
    name: 'Two events',
    kinds: [
      ['before', 'before'],
      ['after', 'after'],
      ['exactly', 'exactly'],
      ['between', 'between'],
      ['difference', 'at least, at most or a range'],
    ],
  },
  {
    name: 'One event',
    kinds: [
      ['at', 'at a known time'],
      ['within', 'between two times'],
    ],
  },
  {
    name: 'A clock',
    kinds: [
      ['reading', 'showed a time for an event'],
      ['offset', 'was fast or slow'],
      ['calibration', 'was checked against the true time'],
    ],
  },
];

export const groupOf = (kind: RelationKind) => GROUPS.findIndex((g) => g.kinds.some(([k]) => k === kind));

/** The sort of statement to start from in a group: for two events, the last one chosen. */
export const kindIn = (group: number, { paired }: Draft): RelationKind => (group === 0 ? paired : group === 1 ? 'at' : 'reading');

/** Whether the sentence names event B first, as in "B was 10 min after A". */
export const targetFirst = (kind: RelationKind) => kind === 'exactly' || kind === 'between' || kind === 'difference';

export const isClockKind = (kind: RelationKind) => kind === 'reading' || kind === 'offset' || kind === 'calibration';
const isPaired = (kind: RelationKind): kind is Paired => kind !== 'at' && kind !== 'within' && !isClockKind(kind);

const WHOLE = /^\s*[+\-−]?\d+\s*$/;
const blank = (text: string) => text.trim() === '';
/** A whole number, or NaN for anything else, including an empty box. */
const whole = (text: string) => (WHOLE.test(text) ? Number(text.replace('−', '-')) : NaN);
const optional = (text: string) => (blank(text) ? null : whole(text));

const dayNumber = (text: string) => {
  const day = whole(text);
  return day >= 0 ? day : NaN;
};

const moment = (day: string, clock: string) => toMinutes(dayNumber(day), clock) ?? NaN;

/** What the display may have hidden below and above the time it showed. */
function doubt({ precision, slack, under, over }: Draft): { early: number; late: number } {
  if (precision === 'minute') return { early: 0, late: 1 };
  if (precision === 'exact') return { early: 0, late: 0 };
  if (precision === 'custom') return { early: whole(under), late: whole(over) };
  return { early: whole(slack), late: whole(slack) + 1 };
}

/** Minutes ahead: fast is positive. NaN for an empty box. */
const ahead = (text: string, way: Way) => (way === 'fast' ? whole(text) : 0 - whole(text));

function offsetBoundsOf({ range, lo, loWay, hi, hiWay }: Draft): { min: number | null; max: number | null } {
  const first = ahead(lo, loWay);
  if (range === 'between') {
    // Either end may be given first: "2 to 5 slow" reads as naturally as "5 to 2 slow".
    const second = ahead(hi, hiWay);
    return { min: Math.min(first, second), max: Math.max(first, second) };
  }
  // "At least 3 slow" limits the fast side, and "at most 3 slow" the slow side.
  const isLower = (range === 'atLeast') === (loWay === 'fast');
  return isLower ? { min: first, max: null } : { min: null, max: first };
}

/** Which clock, and which part of its history. The first part goes unmarked. */
const ofClock = ({ clockId, epoch }: Draft) => ({
  clock: clockId,
  ...(epoch === 'unknown' ? { epoch: null } : epoch !== '' && epoch !== 'first' && { epoch }),
});

/** One end of a range of true times, open if its time is left blank. */
const end = (day: string, clock: string) => (blank(clock) ? null : moment(day, clock));

export function relationFrom(draft: Draft): Relation {
  const { kind, a, b, x, y, day, clock } = draft;
  switch (kind) {
    case 'before':
      return { kind, first: a, second: b };
    case 'after':
      return { kind, subject: a, reference: b };
    case 'exactly':
      return { kind, reference: a, target: b, minutes: whole(x) };
    case 'between':
      return { kind, reference: a, target: b, min: whole(x), max: whole(y) };
    case 'difference':
      return { kind, reference: a, target: b, min: optional(x), max: optional(y) };
    case 'at':
      return { kind, event: a, time: moment(day, clock) };
    case 'within':
      return { kind, event: a, min: end(draft.fromDay, draft.fromClock), max: end(draft.toDay, draft.toClock) };
    case 'reading':
      return { kind, event: a, ...ofClock(draft), shown: moment(day, clock), ...doubt(draft) };
    case 'offset': {
      const { when } = draft;
      const at = when === 'moment' ? moment(day, clock) : when === 'always' ? undefined : when;
      return { kind, ...ofClock(draft), ...offsetBoundsOf(draft), ...(at !== undefined && { at }) };
    }
    case 'calibration':
      return {
        kind,
        ...ofClock(draft),
        shown: moment(day, clock),
        ...doubt(draft),
        min: moment(draft.fromDay, draft.fromClock),
        max: moment(draft.toDay, draft.toClock),
      };
  }
}

/** Why the form cannot be saved, one message against each field at fault. */
export function draftErrors(draft: Draft, events: readonly TimelineEvent[], clocks: readonly Clock[] = []): DraftErrors {
  const { kind } = draft;
  const errors: DraftErrors = {};
  const known = (id: string) => events.some((e) => e.id === id);

  const needsMoment = (dayField: 'day' | 'fromDay' | 'toDay', clockField: 'clock' | 'fromClock' | 'toClock') => {
    if (Number.isNaN(dayNumber(draft[dayField]))) errors[dayField] = 'Day must be a whole number, 0 or more.';
    if (toMinutes(1, draft[clockField]) === null) errors[clockField] = 'Time must be HH:MM on the 24-hour clock, such as 18:30.';
    const time = toMinutes(dayNumber(draft[dayField]), draft[clockField]);
    if (time !== null && Math.abs(time) > MAX_MINUTES) errors[dayField] = 'That day is too far away to use.';
  };
  const check = (field: 'x' | 'y' | 'lo' | 'hi' | 'slack' | 'under' | 'over', label: string, negative: boolean) => {
    const value = whole(draft[field]);
    if (Number.isNaN(value) || (!negative && value < 0)) {
      errors[field] = `${label} must be a whole number of minutes${negative ? '' : ', 0 or more'}.`;
    } else if (Math.abs(value) > MAX_MINUTES) {
      errors[field] = `${label} is too large.`;
    }
  };

  if (isClockKind(kind)) {
    const chosen = clocks.find((c) => c.id === draft.clockId);
    if (!chosen) errors.clockId = 'Choose the clock.';
    const resets = chosen?.resets ?? [];
    if (resets.length > 0 && !['first', 'unknown', ...resets.map((r) => r.id)].includes(draft.epoch)) {
      errors.epoch = 'Choose the part of its history, or “Not sure”.';
    } else if (kind === 'offset' && chosen && (draft.when === 'start' || draft.when === 'end')) {
      const problem = epochError(chosen, relationFrom(draft));
      if (problem) errors.when = problem;
    }
    if (kind === 'offset') {
      check('lo', 'Minutes', false);
      if (draft.range === 'between') check('hi', 'The second number of minutes', false);
      if (draft.when === 'moment') needsMoment('day', 'clock');
      return errors;
    }
    if (kind === 'reading' && !known(draft.a)) errors.a = 'Choose the event.';
    needsMoment('day', 'clock');
    if (draft.precision === 'about') check('slack', '“Give or take”', false);
    if (draft.precision === 'custom') {
      check('under', '“Under”', false);
      check('over', '“Over”', false);
    }
    if (kind === 'calibration') {
      needsMoment('fromDay', 'fromClock');
      needsMoment('toDay', 'toClock');
      const from = moment(draft.fromDay, draft.fromClock);
      const to = moment(draft.toDay, draft.toClock);
      if (from > to) errors.toClock = 'The true time cannot end before it starts.';
    }
    return errors;
  }

  if (!known(draft.a)) errors.a = kind === 'at' || kind === 'within' ? 'Choose the event.' : `Choose the ${targetFirst(kind) ? 'second' : 'first'} event.`;

  if (kind === 'within') {
    const given = (['from', 'to'] as const).filter((side) => !blank(draft[`${side}Clock`]));
    for (const side of given) needsMoment(`${side}Day`, `${side}Clock`);
    if (given.length === 0) errors.fromClock = 'Give at least one of the two times.';
    else if (moment(draft.fromDay, draft.fromClock) > moment(draft.toDay, draft.toClock)) {
      errors.toClock = 'The range cannot end before it starts.';
    }
    return errors;
  }

  if (kind === 'at') {
    needsMoment('day', 'clock');
    return errors;
  }

  if (!known(draft.b)) errors.b = `Choose the ${targetFirst(kind) ? 'first' : 'second'} event.`;
  else if (draft.a === draft.b) errors.b = 'The two events must be different.';
  if (kind === 'before' || kind === 'after') return errors;

  if (kind === 'exactly') check('x', 'Minutes', false);
  if (kind === 'between') {
    check('x', '“At least”', false);
    check('y', '“At most”', false);
  }
  if (kind === 'difference') {
    if (blank(draft.x) && blank(draft.y)) errors.x = 'Give at least one of “At least” or “At most”.';
    if (!blank(draft.x)) check('x', '“At least”', true);
    if (!blank(draft.y)) check('y', '“At most”', true);
  }
  if (!errors.x && !errors.y && kind !== 'exactly' && whole(draft.x) > whole(draft.y)) {
    errors.y = 'The minimum cannot be larger than the maximum.';
  }
  return errors;
}

const negated = (text: string) => (blank(text) || Number.isNaN(whole(text)) ? text : String(0 - whole(text)));

/**
 * Change the type without turning the statement round: A and B swap places
 * when the new type reads them the other way.
 */
export function withKind(draft: Draft, kind: RelationKind): Draft {
  if (kind === draft.kind) return draft;
  const paired = isPaired(draft.kind) ? draft.kind : draft.paired;
  if (!isPaired(kind)) return { ...draft, kind, paired };

  let { a, b, x, y } = draft;
  // First put the earlier event in A.
  if (paired === 'after') [a, b] = [b, a];
  else if (paired === 'difference' && whole(y) < 0) [a, b, x, y] = [b, a, negated(y), negated(x)];
  if (kind === 'after') [a, b] = [b, a];
  return { ...draft, kind, paired: kind, a, b, x, y };
}

const text = (n: number | null) => (n === null ? '' : String(n));

function fields(time: number): [string, string] {
  const day = Math.floor(time / 1440);
  const rest = time - day * 1440;
  return [String(day + 1), `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`];
}

function precisionOf(early: number, late: number): Partial<Draft> {
  if (early === 0 && late === 1) return { precision: 'minute' };
  if (early === 0 && late === 0) return { precision: 'exact' };
  if (late === early + 1) return { precision: 'about', slack: String(early) };
  return { precision: 'custom', under: String(early), over: String(late) };
}

const way = (minutes: number): Way => (minutes < 0 ? 'slow' : 'fast');
const size = (minutes: number) => String(Math.abs(minutes));

function offsetFields(min: number | null, max: number | null): Partial<Draft> {
  if (min !== null && max !== null) {
    return { range: 'between', lo: size(min), loWay: way(min), hi: size(max), hiWay: way(max) };
  }
  const value = (min ?? max)!;
  // A lower limit on a fast clock is "at least"; on a slow one it is "at most".
  const atLeast = min !== null ? value >= 0 : value < 0;
  const direction: Way = value !== 0 ? way(value) : min !== null ? 'slow' : 'fast';
  return { range: value === 0 || !atLeast ? 'atMost' : 'atLeast', lo: size(value), loWay: direction };
}

export function draftFrom(relation: Relation): Draft {
  const paired = isPaired(relation.kind) ? relation.kind : emptyDraft.paired;
  const epoch = 'clock' in relation ? (relation.epoch === undefined ? 'first' : (relation.epoch ?? 'unknown')) : '';
  const base = { ...emptyDraft, kind: relation.kind, paired, epoch };
  switch (relation.kind) {
    case 'before':
      return { ...base, a: relation.first, b: relation.second };
    case 'after':
      return { ...base, a: relation.subject, b: relation.reference };
    case 'exactly':
      return { ...base, a: relation.reference, b: relation.target, x: text(relation.minutes) };
    case 'between':
    case 'difference':
      return { ...base, a: relation.reference, b: relation.target, x: text(relation.min), y: text(relation.max) };
    case 'at': {
      const [day, clock] = fields(relation.time);
      return { ...base, a: relation.event, day, clock };
    }
    case 'within': {
      const [fromDay, fromClock] = relation.min === null ? ['1', ''] : fields(relation.min);
      const [toDay, toClock] = relation.max === null ? ['1', ''] : fields(relation.max);
      return { ...base, a: relation.event, fromDay, fromClock, toDay, toClock };
    }
    case 'reading': {
      const [day, clock] = fields(relation.shown);
      return { ...base, a: relation.event, clockId: relation.clock, day, clock, ...precisionOf(relation.early, relation.late) };
    }
    case 'offset': {
      const known = { ...base, clockId: relation.clock, ...offsetFields(relation.min, relation.max) };
      if (relation.at === undefined) return known;
      if (typeof relation.at === 'string') return { ...known, when: relation.at };
      const [day, clock] = fields(relation.at);
      return { ...known, when: 'moment', day, clock };
    }
    case 'calibration': {
      const [day, clock] = fields(relation.shown);
      const [fromDay, fromClock] = fields(relation.min);
      const [toDay, toClock] = fields(relation.max);
      const precision = precisionOf(relation.early, relation.late);
      return { ...base, clockId: relation.clock, day, clock, fromDay, fromClock, toDay, toClock, ...precision };
    }
  }
}
