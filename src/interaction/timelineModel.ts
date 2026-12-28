// Layout decisions for the timeline, with no React.
import {
  absoluteWindow,
  ORIGIN,
  readingRanges,
  relativeWindow,
  solve,
  type Bounds,
  type ClockId,
  type EventId,
  type Network,
  type ReadingRange,
  type Solution,
} from '../engine';
import type { DragMode } from './drag';

export interface TimelineGroup {
  /** Stable key: the first event of the group. */
  key: EventId;
  eventIds: EventId[];
  mode: DragMode;
  domain: [number, number];
  /** What clocks showed for these events, in statement order. */
  readings: ReadingRange[];
}

/** Readings of one event drawn before the rest are only counted. */
export const LANES = 5;

export function boundsFor(solution: Solution, mode: DragMode, eventId: EventId): Bounds | null {
  if (mode.kind === 'absolute') {
    const w = absoluteWindow(solution, eventId);
    return w.status === 'absolute' ? w.bounds : null;
  }
  const w = relativeWindow(solution, mode.referenceId, eventId);
  return w.status === 'related' ? w.bounds : null;
}

/** Where to draw the grab handle. It is a grip, not an estimate of the time. */
export function handleValue({ min, max }: Bounds, domain: [number, number]): number {
  if (min !== null && max !== null) return Math.round((min + max) / 2);
  return min ?? max ?? Math.round((domain[0] + domain[1]) / 2);
}

const headroom = (lo: number, hi: number) => Math.max(15, Math.round((hi - lo) * 0.25));

const ends = (bounds: Bounds | null) =>
  [bounds?.min, bounds?.max].filter((v): v is number => typeof v === 'number');

function domainOf(values: number[]): [number, number] {
  if (values.length === 0) return [-30, 30];
  const lo = values.reduce((a, b) => Math.min(a, b));
  const hi = values.reduce((a, b) => Math.max(a, b));
  const pad = headroom(lo, hi);
  return [lo - pad, hi + pad];
}

/** An axis with a little room either side of these. */
export const domainAround = domainOf;

/**
 * One axis per group. Anchored events share a clock axis; each unanchored group
 * gets its own axis of offsets, so no clock time is ever invented for it.
 */
export function timelineGroups(
  network: Network,
  solution: Solution,
  references: Record<EventId, EventId>,
): TimelineGroup[] {
  // Scale the axis to what is possible without drag pins, so that pinning an
  // event does not shrink the axis around it.
  const firm = network.statements.filter((s) => s.origin !== 'drag');
  const loose = firm.length === network.statements.length ? solution : solve({ ...network, statements: firm });

  // Groups with clock times are solved separately but drawn on the one clock.
  const sound = solution.components.filter((c) => c.consistent);
  const clocked = new Set(sound.filter((c) => c.anchored).flatMap((c) => c.eventIds));
  const clock = { anchored: true, eventIds: network.events.map((e) => e.id).filter((id) => clocked.has(id)) };
  const loners = sound.filter((c) => !c.anchored && c.eventIds.length > 1);
  const position = (id: EventId) => solution.graph.index.get(id)!;
  const axes = [...(clock.eventIds.length > 0 ? [clock] : []), ...loners].sort(
    (a, b) => position(a.eventIds[0]!) - position(b.eventIds[0]!),
  );

  return axes.map(({ eventIds, anchored }) => {
    const key = eventIds[0]!;
    const chosen = references[key];
    const mode: DragMode = anchored
      ? { kind: 'absolute' }
      : { kind: 'relative', referenceId: chosen && eventIds.includes(chosen) ? chosen : key };

    const values = eventIds.flatMap((id) => [boundsFor(solution, mode, id), boundsFor(loose, mode, id)].flatMap(ends));
    const here = new Set(eventIds);
    const readings =
      network.clocks.length === 0
        ? []
        : readingRanges(network, solution, mode.kind === 'absolute' ? ORIGIN : mode.referenceId).filter((r) => here.has(r.eventId));
    return { key, eventIds, mode, domain: domainOf([...values, ...readings.flatMap((r) => ends(r.bounds))]), readings };
  });
}

/** Clocks whose readings meet in a contradiction, each with what it says by itself. */
export interface Dispute extends TimelineGroup {
  clockIds: ClockId[];
  /** An event that two of the clocks put at times with nothing in common. */
  apart: EventId | null;
}

const disjoint = (a: Bounds, b: Bounds) =>
  (a.max !== null && b.min !== null && a.max < b.min) || (b.max !== null && a.min !== null && b.max < a.min);

export function disputes(network: Network, solution: Solution): Dispute[] {
  const { nodes } = solution.graph;
  return solution.components.flatMap(({ conflict, clockIds, eventIds: members }): Dispute[] => {
    if (!conflict || clockIds.length < 2) return [];
    const caught = new Set(conflict.cycle.flatMap((edge) => [nodes[edge.from]!, nodes[edge.to]!]));
    const events = members.filter((id) => caught.has(id));
    // By true time if the clocks allow it, or else from an event they both read.
    for (const referenceId of [ORIGIN, ...events]) {
      const readings = readingRanges(network, solution, referenceId).filter(
        (r) => caught.has(r.eventId) && !r.setAside && (r.bounds || r.eventId === referenceId),
      );
      const placed = readings.filter((r) => r.bounds);
      // These are epoch keys, which for a clock never reset are clock ids.
      const clocks = clockIds.filter((id) => placed.some((r) => r.epoch === id));
      if (clocks.length < 2) continue;
      const apart = events.find((id) =>
        placed.some((a) => a.eventId === id && placed.some((b) => b.eventId === id && disjoint(a.bounds!, b.bounds!))),
      );
      const eventIds = events.filter((id) => readings.some((r) => r.eventId === id));
      return [
        {
          key: eventIds[0]!,
          eventIds,
          mode: referenceId === ORIGIN ? { kind: 'absolute' } : { kind: 'relative', referenceId },
          domain: domainOf([...placed.flatMap((r) => ends(r.bounds)), ...(referenceId === ORIGIN ? [] : [0])]),
          readings,
          clockIds: clocks,
          apart: apart ?? null,
        },
      ];
    }
    return [];
  });
}

/**
 * The axis to show after a pointer lets go. A pointer cannot pass the end of the
 * axis, so letting go there, on a side with no limit, makes room for another drag.
 */
export function widen([lo, hi]: [number, number], value: number, { min, max }: Bounds): [number, number] {
  const pad = headroom(lo, hi);
  return [min === null && value <= lo ? value - pad : lo, max === null && value >= hi ? value + pad : hi];
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

export function ticks([lo, hi]: [number, number], target = 8): number[] {
  const span = hi - lo;
  const step = STEPS.find((s) => span / s <= target) ?? Math.ceil(span / target / 1440) * 1440;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
  return out;
}

export interface FigureRow {
  id: EventId;
  now: Bounds | null;
  /** Times while supposing a statement wrong, or undefined when nothing is supposed. */
  then?: Bounds | null;
}

/** One axis on the graph and the events drawn against it. */
export interface Figure extends TimelineGroup {
  rows: FigureRow[];
}

/**
 * What the graph draws: the events tied to the clock on one axis, with those that
 * have no time among them, and then each group that nothing ties to the clock.
 * `rest` holds events with no time when there is no clock axis to put them on.
 */
export function figures(
  network: Network,
  solution: Solution,
  references: Record<EventId, EventId>,
  supposed: { network: Network; solution: Solution } | null = null,
  reach: readonly number[] = [],
): { figures: Figure[]; rest: FigureRow[] } {
  const groups = timelineGroups(network, solution, references);
  const others = supposed ? timelineGroups(supposed.network, supposed.solution, references) : [];
  const clocked = groups.find((g) => g.mode.kind === 'absolute') ?? others.find((g) => g.mode.kind === 'absolute');
  const relative = [
    ...groups.filter((g) => g.mode.kind === 'relative'),
    ...others.filter((g) => g.mode.kind === 'relative' && !groups.some((h) => h.eventIds.some((id) => g.eventIds.includes(id)))),
  ];
  const row = (id: EventId, mode: DragMode): FigureRow => ({
    id,
    now: groups.some((g) => g.eventIds.includes(id)) ? boundsFor(solution, mode, id) : null,
    ...(supposed && { then: boundsFor(supposed.solution, mode, id) }),
  });

  const placed = new Set(relative.flatMap((g) => g.eventIds));
  const loose = network.events.map((e) => e.id).filter((id) => !placed.has(id));
  const drawn = relative.map((g) => ({ ...g, rows: g.eventIds.map((id) => row(id, g.mode)) }));
  if (!clocked) return { figures: drawn, rest: loose.map((id) => ({ id, now: null, ...(supposed && { then: null }) })) };

  const also = others.find((g) => g.mode.kind === 'absolute');
  const span = [...clocked.domain, ...(also?.domain ?? [])];
  const beyond = reach.filter((v) => v < Math.min(...span) || v > Math.max(...span));
  const wide = beyond.length > 0 ? domainOf([...span, ...beyond]) : ([Math.min(...span), Math.max(...span)] as [number, number]);
  const figure = { ...clocked, eventIds: loose, domain: wide, rows: loose.map((id) => row(id, clocked.mode)) };
  return { figures: [figure, ...drawn], rest: [] };
}
