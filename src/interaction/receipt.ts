// What the last change did to the possible times, for the line that says so.
import { absoluteWindow, type AbsoluteWindow, type Bounds, type EventId, type Network, type Solution } from '../engine';

export interface TimeChange {
  eventId: EventId;
  was: AbsoluteWindow;
  now: AbsoluteWindow;
}

const same = (a: AbsoluteWindow, b: AbsoluteWindow) =>
  a.status === b.status &&
  (a.status !== 'absolute' || b.status !== 'absolute' || (a.bounds.min === b.bounds.min && a.bounds.max === b.bounds.max));

/** Events that were there before and whose possible times are now different. */
export function changedTimes(network: Network, before: Solution | null, after: Solution): TimeChange[] {
  if (!before) return [];
  return network.events.flatMap(({ id }) => {
    if (!before.graph.index.has(id)) return [];
    const [was, now] = [absoluteWindow(before, id), absoluteWindow(after, id)];
    return same(was, now) ? [] : [{ eventId: id, was, now }];
  });
}

/** "Fireworks now ends at 18:40, was 19:30." `say` puts a range into words. */
export function changeText({ was, now }: TimeChange, name: string, say: (bounds: Bounds) => string, at: (time: number) => string): string {
  if (now.status === 'conflicted') return `No time fits ${name} now.`;
  if (now.status !== 'absolute') return `${name} has no possible times now${was.status === 'absolute' ? `, was ${say(was.bounds)}` : ''}.`;
  if (was.status !== 'absolute') return `${name} is now ${say(now.bounds)}.`;
  const [a, b] = [was.bounds, now.bounds];
  if (a.min === b.min && a.max !== null && b.max !== null && b.min !== b.max) return `${name} now ends at ${at(b.max)}, was ${at(a.max)}.`;
  if (a.max === b.max && a.min !== null && b.min !== null && b.min !== b.max) return `${name} now starts at ${at(b.min)}, was ${at(a.min)}.`;
  return `${name} is now ${say(b)}, was ${say(a)}.`;
}
