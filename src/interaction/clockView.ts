// What the interface says about clocks, with no React.
import {
  absoluteWindow,
  clockNode,
  flip,
  ownCorrection,
  relationClock,
  relativeWindow,
  solve,
  type AbsoluteWindow,
  type Bounds,
  type ClockId,
  type EventId,
  type Network,
  type Solution,
  type Statement,
} from '../engine';
import { namesIn } from './wording';

export const about = (network: Network, clockId: ClockId): Statement[] =>
  network.statements.filter((s) => relationClock(s.relation) === clockId);

/**
 * How far ahead the clock is according to its own offsets and checks alone, in
 * minutes. Null when nothing is stated or the statements disagree.
 */
export function statedError(network: Network, clockId: ClockId): { ahead: Bounds; ids: string[] } | null {
  const correction = ownCorrection(network, clockId);
  if (!correction) return null;
  const stated = about(network, clockId).filter((s) => s.enabled && s.relation.kind !== 'reading');
  return { ahead: flip(correction), ids: stated.map((s) => s.id) };
}

/** What to add to the clock's readings, using every statement in use. */
export const correctionWindow = (solution: Solution, clockId: ClockId): AbsoluteWindow =>
  absoluteWindow(solution, clockNode(clockId));

export const clashOf = (solution: Solution, clockId: ClockId) => solution.clashes.find((c) => c.clockId === clockId);

/**
 * Inconsistent clocks, or parts of a reset clock's history, that read this event,
 * so whose readings of it are not used.
 */
export function setAside(network: Network, solution: Solution, eventId: EventId): { id: ClockId; name: string }[] {
  const name = namesIn(network);
  const readings = network.statements.filter((s) => s.enabled && s.relation.kind === 'reading' && s.relation.event === eventId);
  return solution.clashes
    .filter((clash) => readings.some((s) => clash.unused.includes(s.id)))
    .map((clash) => ({ id: clash.clockId, name: name(clockNode(clash.epoch)) }));
}

export const eventsRead = (network: Network, clockId: ClockId): EventId[] => {
  const read = new Set(
    about(network, clockId).flatMap((s) => (s.enabled && s.relation.kind === 'reading' ? [s.relation.event] : [])),
  );
  return network.events.map((e) => e.id).filter((id) => read.has(id));
};

const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Events whose possible time would change without this clock's statements, and
 * others that would only change in their gaps from some other event.
 */
export function dependsOn(network: Network, solution: Solution, clockId: ClockId): { times: EventId[]; gaps: EventId[] } {
  const without = solve({ ...network, statements: network.statements.filter((s) => relationClock(s.relation) !== clockId) });
  const ids = network.events.map((e) => e.id);
  const times = ids.filter((id) => !same(absoluteWindow(solution, id), absoluteWindow(without, id)));
  const moved = new Set(times);
  const gaps = ids.filter(
    (id) =>
      !moved.has(id) &&
      ids.some((other) => !moved.has(other) && !same(relativeWindow(solution, other, id), relativeWindow(without, other, id))),
  );
  return { times, gaps };
}
