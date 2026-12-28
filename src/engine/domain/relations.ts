import { clockNode, describeAhead, describePrecision, flip, isClockNode } from './clocks';
import { epochKey, unplacedKey } from './epochs';
import { formatDuration, formatTime } from './time';
import { MAX_MINUTES, ORIGIN, type ClockId, type EventId, type NormalForm, type OfClock, type Relation } from './types';


/** The node holding the correction a statement is about. One not placed in any part is named by the clock alone. */
const nodeFor = ({ clock, epoch }: OfClock) => clockNode(epoch === null ? unplacedKey(clock) : epochKey(clock, epoch));

export function normalForm(relation: Relation): NormalForm {
  switch (relation.kind) {
    case 'before':
      return { reference: relation.first, target: relation.second, min: 1, max: null };
    case 'after':
      return { reference: relation.reference, target: relation.subject, min: 1, max: null };
    case 'exactly':
      return { reference: relation.reference, target: relation.target, min: relation.minutes, max: relation.minutes };
    case 'between':
    case 'difference':
      return { reference: relation.reference, target: relation.target, min: relation.min, max: relation.max };
    case 'at':
      return { reference: ORIGIN, target: relation.event, min: relation.time, max: relation.time };
    case 'within':
      return { reference: ORIGIN, target: relation.event, min: relation.min, max: relation.max };
    // shown - early <= t(event) - correction <= shown + late
    case 'reading':
      return {
        reference: nodeFor(relation),
        target: relation.event,
        min: relation.shown - relation.early,
        max: relation.shown + relation.late,
      };
    // The one place where "minutes ahead" becomes a correction.
    case 'offset':
      return { reference: ORIGIN, target: nodeFor(relation), ...flip(relation) };
    case 'calibration':
      return {
        reference: ORIGIN,
        target: nodeFor(relation),
        min: relation.min - relation.shown - relation.late,
        max: relation.max - relation.shown + relation.early,
      };
  }
}

export function relationEvents(relation: Relation): EventId[] {
  const { reference, target } = normalForm(relation);
  return [reference, target].filter((node) => node !== ORIGIN && !isClockNode(node));
}

export const relationClock = (relation: Relation): ClockId | null => ('clock' in relation ? relation.clock : null);

const isMinutes = (x: unknown): x is number =>
  typeof x === 'number' && Number.isInteger(x) && Math.abs(x) <= MAX_MINUTES;

/** Checks on what a clock statement says, before it is turned into a correction. */
function clockError(relation: Relation): string | null {
  if (relation.kind === 'offset' && relation.at !== undefined && relation.at !== 'start' && relation.at !== 'end' && !isMinutes(relation.at)) {
    return 'Times must be whole minutes within range.';
  }
  if (relation.kind !== 'reading' && relation.kind !== 'calibration') return null;
  const { shown, early, late } = relation;
  if (![shown, early, late].every(isMinutes)) return 'Times must be whole minutes within range.';
  if (early < 0 || late < 0) return 'The doubt about a reading cannot be negative.';
  if (relation.kind === 'calibration') {
    if (![relation.min, relation.max].every(isMinutes)) return 'Times must be whole minutes within range.';
    if (relation.min > relation.max) return 'The true time cannot end before it starts.';
  }
  return null;
}

/** Returns a reason the relation is not acceptable input, or null if it is. */
export function relationError(relation: Relation): string | null {
  const problem = clockError(relation);
  if (problem) return problem;
  const { reference, target, min, max } = normalForm(relation);
  if (reference === target) return 'A statement must relate two different events.';
  if (min === null && max === null) return 'Give at least one of a minimum or a maximum.';
  for (const value of [min, max]) {
    if (value !== null && !isMinutes(value)) return 'Times must be whole minutes within range.';
  }
  if (min !== null && max !== null && min > max) return 'The minimum cannot be larger than the maximum.';
  if (relation.kind === 'exactly' && relation.minutes < 0) return '"Exactly N after" needs N of 0 or more.';
  if (relation.kind === 'between' && relation.min < 0) return '"Between X and Y after" needs X of 0 or more.';
  return null;
}

const unplaced = ({ epoch }: OfClock) => (epoch === null ? ' (before or after a reset is not known)' : '');

/**
 * The formal reading of a relation, shown next to the user's own wording.
 * `name` is asked for event ids and for clock nodes.
 */
export function describeRelation(relation: Relation, name: (id: string) => string): string {
  switch (relation.kind) {
    case 'reading': {
      const said = `${name(nodeFor(relation))} showed ${formatTime(relation.shown)} for ${name(relation.event)}${describePrecision(relation.early, relation.late)}`;
      return `${said}${unplaced(relation)}`;
    }
    case 'offset': {
      const clock = name(nodeFor(relation));
      const { at } = relation;
      const said =
        at === undefined
          ? `${clock} is ${describeAhead(relation)}`
          : at === 'start'
            ? `${clock} was ${describeAhead(relation)} when it began`
            : at === 'end'
              ? `${clock} was ${describeAhead(relation)} when it ended`
              : `${clock} was ${describeAhead(relation)} at ${formatTime(at)}`;
      return `${said}${unplaced(relation)}`;
    }
    case 'within': {
      const { min, max } = relation;
      const event = name(relation.event);
      if (min !== null && max !== null) {
        return min === max ? `${event} is at ${formatTime(min)}` : `${event} is between ${formatTime(min)} and ${formatTime(max)}`;
      }
      return min !== null ? `${event} is no earlier than ${formatTime(min)}` : `${event} is no later than ${formatTime(max!)}`;
    }
    case 'calibration': {
      const when = relation.min === relation.max ? formatTime(relation.min) : `${formatTime(relation.min)} to ${formatTime(relation.max)}`;
      const precision = describePrecision(relation.early, relation.late);
      const shown = `${formatTime(relation.shown)}${precision}${precision && ','}`;
      return `${name(nodeFor(relation))} showed ${shown} when the true time was ${when}${unplaced(relation)}`;
    }
    case 'before':
      return `${name(relation.first)} is before ${name(relation.second)}`;
    case 'after':
      return `${name(relation.subject)} is after ${name(relation.reference)}`;
    case 'exactly':
      return `${name(relation.target)} is exactly ${formatDuration(relation.minutes)} after ${name(relation.reference)}`;
    case 'between':
      return `${name(relation.target)} is ${formatDuration(relation.min)} to ${formatDuration(relation.max)} after ${name(relation.reference)}`;
    case 'difference': {
      const { min, max } = relation;
      const target = name(relation.target);
      const reference = name(relation.reference);
      const from = (n: number) => (n < 0 ? `${formatDuration(-n)} before` : `${formatDuration(n)} after`);
      if (min !== null && max !== null) {
        return min === max
          ? `${target} is exactly ${from(min)} ${reference}`
          : `${target} is between ${from(min)} and ${from(max)} ${reference}`;
      }
      if (min !== null) return `${target} is ${min < 0 ? 'no more than' : 'at least'} ${from(min)} ${reference}`;
      return `${target} is ${max! < 0 ? 'at least' : 'no more than'} ${from(max!)} ${reference}`;
    }
    case 'at':
      return `${name(relation.event)} is at ${formatTime(relation.time)}`;
  }
}
