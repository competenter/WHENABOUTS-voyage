import { boundChain, ORIGIN, type BoundChain, type EventId, type Solution } from '../engine';

export interface Explained {
  eventId: EventId;
  referenceId: string;
  group: { key: EventId; eventIds: EventId[] } | null;
  earliest: BoundChain | null;
  latest: BoundChain | null;
}

export function explain(solution: Solution, eventId: EventId, references: Record<EventId, EventId>): Explained | null {
  const node = solution.graph.index.get(eventId);
  if (node === undefined) return null;
  const { eventIds, anchored } = solution.components[solution.componentOf[node]!]!;
  const key = eventIds[0]!;
  const linked = anchored || eventIds.length > 1;
  const chosen = references[key];
  const referenceId = anchored ? ORIGIN : chosen && eventIds.includes(chosen) ? chosen : key;
  return {
    eventId,
    referenceId,
    group: linked ? { key, eventIds } : null,
    earliest: boundChain(solution, referenceId, eventId, 'earliest'),
    latest: boundChain(solution, referenceId, eventId, 'latest'),
  };
}
