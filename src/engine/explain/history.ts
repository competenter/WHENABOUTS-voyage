// How one clock's error may have changed, worked out from the solved times.
// Everything here is a range of possible errors, never a measured one.
import { driftAllowed, longestGap, slopeOf } from '../domain/drift';
import { allEpochs, epochOf } from '../domain/epochs';
import { ORIGIN, type Bounds, type ClockId, type DriftRate, type EventId, type Network, type StatementId } from '../domain/types';
import type { Solution } from '../solve/solve';
import { absoluteWindow } from '../solve/windows';

/** One moment at which the clock was seen: a reading of an event, or a check. */
export interface ClockMoment {
  statementId: StatementId;
  eventId: EventId | null;
  /** The display was somewhere in this range. */
  shown: Bounds;
  /** The true time, by every statement. Open where nothing limits it. */
  time: Bounds;
  /** Minutes ahead at that moment, not rounded. */
  error: Bounds;
}

/** What the clock says of the true time from one moment to the next. */
export interface ClockStep {
  from: StatementId;
  to: StatementId;
  shown: Bounds;
  passed: Bounds;
  /** The most the error can have changed between them, in seconds. Null if any time may have passed. */
  drift: number | null;
}

/** A line through these points, level or at the drift rate between and beyond them. */
type Line = readonly (readonly [time: number, error: number])[];

export interface ClockHistory {
  clockId: ClockId;
  /** The epoch this is the history of. For a clock never reset, the clock's id. */
  key: string;
  rate: DriftRate | null;
  /** In the order the clock showed them. */
  moments: ClockMoment[];
  steps: ClockStep[];
  /** Null when nothing limits the error on that side. */
  least: Line | null;
  most: Line | null;
  standing: Bounds;
}

/**
 * The highest of several peaks that all fall away on both sides at the same slope,
 * as the corner points of the line along their tops.
 */
function along(peaks: readonly (readonly [number, number])[], slope: number): Line | null {
  if (peaks.length === 0) return null;
  const kept: [number, number][] = [];
  for (const [time, height] of [...peaks].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const covers = (a: readonly [number, number], b: readonly [number, number]) => a[1] - slope * Math.abs(a[0] - b[0]) >= b[1];
    if (kept.length > 0 && covers(kept.at(-1)!, [time, height])) continue;
    while (kept.length > 0 && covers([time, height], kept.at(-1)!)) kept.pop();
    kept.push([time, height]);
  }
  return kept.flatMap((peak, i) => {
    const next = kept[i + 1];
    if (!next) return [peak];
    // Where the way down from one meets the way up to the next.
    const time = (peak[1] - next[1] + slope * (peak[0] + next[0])) / (2 * slope);
    return [peak, [time, peak[1] - slope * (time - peak[0])] as const];
  });
}

function heightAt(line: Line, slope: number, time: number): number {
  const after = line.findIndex((p) => p[0] >= time);
  if (after === 0) return line[0]![1] - slope * (line[0]![0] - time);
  if (after === -1) return line.at(-1)![1] - slope * (time - line.at(-1)![0]);
  const [a, b] = [line[after - 1]!, line[after]!];
  return a[1] + ((time - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
}

/** The lowest the line gets between two times. */
function lowest(line: Line, slope: number, from: number, to: number): number {
  const ends = [from, to].map((t) => (Number.isFinite(t) ? heightAt(line, slope, t) : slope > 0 ? -Infinity : line[0]![1]));
  return Math.min(...ends, ...line.filter((p) => p[0] > from && p[0] < to).map((p) => p[1]));
}

const down = (n: number | null) => n ?? -Infinity;
const up = (n: number | null) => n ?? Infinity;
const open = (n: number) => (Math.abs(n) === Infinity ? null : 0 + n);
const turned = (line: Line | null) => line && line.map(([t, x]) => [t, 0 - x] as const);

/** The possible error at one true time, or at any time in a range. */
export function errorBetween({ rate, least, most, standing }: Pick<ClockHistory, 'rate' | 'least' | 'most' | 'standing'>, from: number, to = from): Bounds {
  const slope = slopeOf(rate);
  const min = least ? lowest(least, slope, from, to) : -Infinity;
  const max = most ? 0 - lowest(turned(most)!, slope, from, to) : Infinity;
  return { min: open(Math.max(min, down(standing.min))), max: open(Math.min(max, up(standing.max))) };
}

/**
 * How far apart, in minutes, two limits on the error are where they leave nothing
 * between them. The solver rounds outwards to whole minutes, so it can let through
 * a miss too small to call a contradiction. Zero if some error always fits.
 */
export function shortfall(history: Pick<ClockHistory, 'rate' | 'least' | 'most' | 'standing'>): number {
  let worst = 0;
  // Both limits slope at the one rate, so the gap is worst at a corner.
  for (const [time] of [...(history.least ?? []), ...(history.most ?? [])]) {
    const { min, max } = errorBetween(history, time);
    if (min !== null && max !== null) worst = Math.max(worst, min - max);
  }
  return worst > 1e-9 ? worst : 0;
}

/**
 * The history of one epoch of a clock; the whole history of a clock never reset.
 * Null where its statements are not in use, because it contradicts itself.
 */
export function clockHistory(network: Network, solution: Solution, key: string): ClockHistory | null {
  if (solution.clashes.some((c) => c.epoch === key)) return null;
  const epoch = allEpochs(network.clocks).find((e) => e.key === key);
  const clockId = epoch?.clockId ?? key;
  const rate = epoch?.drift ?? null;
  const skip = new Set(solution.graph.withheld);
  const standing: Bounds = { min: null, max: null };
  const seen: Omit<ClockMoment, 'error'>[] = [];
  /** Errors at a reset of a drifting clock whose time is only known to lie in a range. */
  const loose: { error: Bounds; time: Bounds }[] = [];
  const timeOf = (eventId: EventId): Bounds => {
    const window = absoluteWindow(solution, eventId);
    return window.status === 'absolute' ? window.bounds : { min: null, max: null };
  };
  for (const { id: statementId, enabled, relation: r } of network.statements) {
    if (!enabled || skip.has(statementId) || epochOf(r) !== key) continue;
    if (r.kind === 'reading') {
      seen.push({ statementId, eventId: r.event, shown: { min: r.shown - r.early, max: r.shown + r.late }, time: timeOf(r.event) });
    } else if (r.kind === 'calibration') {
      seen.push({ statementId, eventId: null, shown: { min: r.shown - r.early, max: r.shown + r.late }, time: { min: r.min, max: r.max } });
    } else if (r.kind === 'offset' && typeof r.at === 'string' && rate) {
      const eventId = (r.at === 'start' ? epoch!.begin : epoch!.end)!.event;
      const time = timeOf(eventId);
      if (time.min !== null && time.min === time.max) {
        const shown = { min: r.min === null ? null : time.min + r.min, max: r.max === null ? null : time.min + r.max };
        seen.push({ statementId, eventId: null, shown, time });
      } else if (time.min !== null && time.max !== null) {
        loose.push({ error: { min: r.min, max: r.max }, time });
      }
    } else if (r.kind === 'offset' && typeof r.at === 'number') {
      const shown = { min: r.min === null ? null : r.at + r.min, max: r.max === null ? null : r.at + r.max };
      seen.push({ statementId, eventId: null, shown, time: { min: r.at, max: r.at } });
    } else if (r.kind === 'offset') {
      standing.min = open(Math.max(down(standing.min), down(r.min)));
      standing.max = open(Math.min(up(standing.max), up(r.max)));
    }
  }

  const slope = slopeOf(rate);
  const peaks = seen.flatMap(({ shown, time }) => (shown.min === null || time.max === null ? [] : [[time.max, shown.min - time.max] as const]));
  const dips = seen.flatMap(({ shown, time }) => (shown.max === null || time.min === null ? [] : [[time.min, time.min - shown.max] as const]));
  // The error held at one unknown moment in the range, so from each end of the
  // range it may already have drifted by the whole width of it.
  for (const { error, time } of loose) {
    const spread = slope * (time.max! - time.min!);
    for (const end of [time.min!, time.max!]) {
      if (error.min !== null) peaks.push([end, error.min - spread]);
      if (error.max !== null) dips.push([end, 0 - error.max - spread]);
    }
  }
  const history = { clockId, key, rate, standing, least: along(peaks, slope), most: turned(along(dips, slope)) };
  const moments = seen
    .map((m): ClockMoment => {
      const { min, max } = errorBetween(history, down(m.time.min), up(m.time.max));
      const outer = [down(m.shown.min) - up(m.time.max), up(m.shown.max) - down(m.time.min)] as const;
      return { ...m, error: { min: open(Math.max(down(min), outer[0])), max: open(Math.min(up(max), outer[1])) } };
    })
    .sort((a, b) => (a.shown.min ?? a.shown.max!) - (b.shown.min ?? b.shown.max!));
  return { ...history, moments, steps: moments.slice(1).flatMap((to, i) => stepBetween(moments[i]!, to, rate, solution)) };
}

/** Two moments one after the other on the clock. None between two readings of one event. */
function stepBetween(from: ClockMoment, to: ClockMoment, rate: DriftRate | null, solution: Solution): ClockStep[] {
  if (from.eventId !== null && from.eventId === to.eventId) return [];
  const longest = up(to.shown.max) - down(from.shown.min);
  const shortest = down(to.shown.min) - up(from.shown.max);
  const byClock = rate ? { least: 0 - longestGap(0 - shortest, rate), most: longestGap(longest, rate) } : { least: shortest, most: longest };
  const { distances, graph } = solution;
  const [a, b] = [from, to].map((m) => graph.index.get(m.eventId ?? ORIGIN)!) as [number, number];
  const sound = [a, b].every((node) => node === 0 || solution.components[solution.componentOf[node]!]!.consistent);
  // A check's own moment is not in the graph, so its range is added at that end.
  const outer = (m: ClockMoment) => (m.eventId === null ? { min: down(m.time.min), max: up(m.time.max) } : { min: 0, max: 0 });
  const solved = (x: number, y: number) => (sound && !(x === 0 && y === 0) ? distances[x * graph.nodes.length + y]! : x === y ? 0 : Infinity);
  const most = Math.min(byClock.most, outer(to).max - outer(from).min + solved(a, b));
  const least = Math.max(byClock.least, outer(to).min - outer(from).max - solved(b, a));
  const longestTrue = Math.max(Math.abs(least), Math.abs(most));
  return [
    {
      from: from.statementId,
      to: to.statementId,
      shown: { min: open(shortest), max: open(longest) },
      passed: { min: open(least), max: open(most) },
      drift: !rate ? 0 : longestTrue === Infinity ? null : driftAllowed(longestTrue, rate),
    },
  ];
}

/** Whether the solved times of this clock's events are limited at all. */
export const hasTimes = (history: ClockHistory) => history.least !== null || history.most !== null;
