// A clock that was reset has one epoch before the first reset and one after each.
// An epoch behaves as a clock of its own. See docs/design/clock-resets.md.
import { clockNode, momentNode } from './clocks';
import type { Clock, ClockId, DriftRate, EventId, Network, Relation, Reset, ResetId } from './types';

export interface Epoch {
  /** The clock's id for the first epoch, so that a clock never reset is one epoch of the same name. */
  key: string;
  clockId: ClockId;
  index: number;
  /** The reset that began it and the one that ended it. */
  begin: Reset | null;
  end: Reset | null;
  drift: DriftRate | null;
}

/** Clock ids cannot contain '@'. */
export const epochKey = (clockId: ClockId, reset?: ResetId | null) => (reset ? `${clockId}@${reset}` : clockId);

/** Stands for a clock where the part of its history is not known. No graph node has this key. */
export const unplacedKey = (clockId: ClockId) => `${clockId}@?`;

export function epochsOf({ id, drift, resets = [] }: Clock): Epoch[] {
  return [null, ...resets].map((begin, index) => ({
    key: epochKey(id, begin?.id),
    clockId: id,
    index,
    begin,
    end: resets[index] ?? null,
    drift: (begin ? begin.drift : drift) ?? null,
  }));
}

export const allEpochs = (clocks: readonly Clock[]): Epoch[] => clocks.flatMap(epochsOf);

/** Whether it is not known which part of the clock's history a statement is about. */
export const isUnassigned = (relation: Relation) => 'clock' in relation && relation.epoch === null;

/** The key of the epoch a statement is about. Null if it is about none, or not known which. */
export const epochOf = (relation: Relation): string | null =>
  'clock' in relation && relation.epoch !== null ? epochKey(relation.clock, relation.epoch) : null;

export interface Display {
  reset: Reset;
  side: 'before' | 'after';
}

/** The side of a reset that a reading is from, if it reads the moment of the reset itself. */
export function displayAt(clock: Clock, relation: Relation): Display | null {
  if (relation.kind !== 'reading' || relation.clock !== clock.id || relation.epoch === null) return null;
  const resets = clock.resets ?? [];
  const index = relation.epoch === undefined ? 0 : resets.findIndex((r) => r.id === relation.epoch) + 1;
  const [next, last] = [resets[index], resets[index - 1]];
  if (next?.event === relation.event) return { reset: next, side: 'before' };
  if (last?.event === relation.event) return { reset: last, side: 'after' };
  return null;
}

/** A clock that was never reset goes by its own name. */
export function epochName({ name, resets = [] }: Clock, index: number, eventName: (id: EventId) => string): string {
  const reset = resets[Math.max(0, index - 1)];
  return reset ? `${name} ${index === 0 ? 'before' : 'after'} “${eventName(reset.event)}”` : name;
}

/** What to call each node of the graph other than absolute time. */
export function nodeNames({ events, clocks, statements }: Network): Map<string, string> {
  const names = new Map(events.map((e) => [e.id, e.name]));
  const event = (id: EventId) => names.get(id) ?? id;
  for (const clock of clocks) {
    for (const { key, index } of epochsOf(clock)) names.set(clockNode(key), epochName(clock, index, event));
    names.set(clockNode(unplacedKey(clock.id)), clock.name);
  }
  for (const { id } of statements) names.set(momentNode(id), `check ${id}`);
  return names;
}

/** Why a statement does not fit the history of its clock, or null if it does. */
export function epochError({ resets = [] }: Clock, relation: Relation): string | null {
  if (!('clock' in relation)) return null;
  const { epoch } = relation;
  if (relation.kind === 'offset' && epoch === null && typeof relation.at === 'string') return 'Say which side of the reset it was.';
  if (epoch === null) return resets.length === 0 ? 'A clock that was never reset has one history.' : null;
  const index = epoch === undefined ? 0 : resets.findIndex((r) => r.id === epoch) + 1;
  if (epoch !== undefined && index === 0) return 'That reset is not one of this clock’s.';
  if (relation.kind !== 'offset') return null;
  if (relation.at === 'start' && index === 0) return 'Only a part that began with a reset has a start to speak of.';
  if (relation.at === 'end' && index === resets.length) return 'Only a part that ended with a reset has an end to speak of.';
  return null;
}
