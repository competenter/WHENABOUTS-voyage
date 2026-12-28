// Wording the application writes for a statement, and keeping it current.
import {
  describeRelation,
  formatOffset,
  formatTime,
  nodeNames,
  relationClock,
  relationEvents,
  type ClockId,
  type EventId,
  type Network,
  type Relation,
  type Statement,
} from '../engine';
import { LIMITS } from '../persistence/schema';

type Name = (id: string) => string;

/** Names of events by id, and of clocks by their graph node. */
export const namesIn = (network: Network): Name => {
  const names = nodeNames(network);
  return (id) => names.get(id) ?? id;
};

/** The description given to an assumption made by dragging, which is always one value. */
export function dragWording(relation: Relation, name: Name): string | null {
  if (relation.kind === 'at') return `Set by dragging: ${name(relation.event)} at ${formatTime(relation.time)}`;
  if (relation.kind !== 'difference' || relation.min === null || relation.min !== relation.max) return null;
  return `Set by dragging: ${name(relation.target)} ${formatOffset(relation.min)} from ${name(relation.reference)}`;
}

const reading = (relation: Relation, name: Name) => describeRelation(relation, name).slice(0, LIMITS.description);

/**
 * The same kind of generated wording under other names, or null if the user
 * wrote the description. Files saved before `typed` existed are recognised by
 * the text alone.
 */
function regenerated(statement: Statement, from: Name, to: Name): string | null {
  const { relation, description, origin, typed } = statement;
  if (typed) return null;
  if (description === reading(relation, from)) return reading(relation, to);
  if (origin === 'drag' && description === dragWording(relation, from)) return dragWording(relation, to);
  return null;
}

export const isGenerated = (statement: Statement, name: Name) => regenerated(statement, name, name) !== null;

/** Whether the text uses the name as words of their own, so "Tea" is not found in "steam". */
export function mentions(text: string, name: string): boolean {
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

/** Rewrites generated wording for the statements a rename touches. */
function reworded(before: Network, after: Network, touches: (relation: Relation) => boolean): Network {
  const from = namesIn(before);
  const to = namesIn(after);
  const statements = before.statements.map((s) => {
    if (!touches(s.relation)) return s;
    const description = regenerated(s, from, to);
    return description === null || description === s.description ? s : { ...s, description };
  });
  return { ...after, statements };
}

/** A new network in which one event has another name. Nothing else about it changes. */
export function renameIn(network: Network, id: EventId, name: string): Network {
  const events = network.events.map((e) => (e.id === id ? { ...e, name } : e));
  // The parts of a reset clock are named after the events of its resets.
  const named = new Set(network.clocks.filter((c) => c.resets?.some((r) => r.event === id)).map((c) => c.id));
  return reworded(
    network,
    { ...network, events },
    (relation) => relationEvents(relation).includes(id) || named.has(relationClock(relation) ?? ''),
  );
}

/**
 * After a reset is added or removed, the parts of the clock's history go by
 * other names and statements may have moved between them.
 */
export function rewordClockIn(before: Network, after: Network, id: ClockId): Network {
  const from = namesIn(before);
  const to = namesIn(after);
  const old = new Map(before.statements.map((s) => [s.id, s]));
  const statements = after.statements.map((s) => {
    const was = old.get(s.id);
    if (!was || relationClock(s.relation) !== id || !isGenerated(was, from)) return s;
    const description = reading(s.relation, to);
    return description === s.description ? s : { ...s, description };
  });
  return { ...after, statements };
}

export function renameClockIn(network: Network, id: ClockId, name: string): Network {
  const clocks = network.clocks.map((c) => (c.id === id ? { ...c, name } : c));
  return reworded(network, { ...network, clocks }, (relation) => relationClock(relation) === id);
}
