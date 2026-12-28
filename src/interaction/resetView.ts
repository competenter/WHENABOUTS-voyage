// What the history of a reset clock shows, with no React.
import {
  absoluteWindow,
  clockHistory,
  clockNode,
  describeAhead,
  describeRate,
  errorBetween,
  flip,
  formatSeconds,
  relativeWindow,
  type Bounds,
  type Clock,
  type ClockHistory,
  type Epoch,
  type EventId,
  type Network,
  type Reset,
  type Solution,
} from '../engine';
import { bandOf, historySpan, type BandPoint } from './clockHistory';

export interface PartView {
  epoch: Epoch;
  /** Null where the part contradicts itself, so nothing of it is used. */
  history: ClockHistory | null;
  state: 'sound' | 'inconsistent' | 'conflicted';
  /** Its possible error in words. */
  error: string;
}

export function partView(network: Network, solution: Solution, epoch: Epoch): PartView {
  const clash = solution.clashes.some((c) => c.epoch === epoch.key);
  const window = absoluteWindow(solution, clockNode(epoch.key));
  const state = clash ? 'inconsistent' : window.status === 'conflicted' ? 'conflicted' : 'sound';
  const error =
    state === 'inconsistent'
      ? 'not in use'
      : state === 'conflicted'
        ? 'no answer: its group has a contradiction'
        : epoch.drift
          ? `drifts ${describeRate(epoch.drift)}`
          : window.status === 'absolute'
            ? describeAhead(flip(window.bounds))
            : 'error not known';
  return { epoch, history: clockHistory(network, solution, epoch.key), state, error };
}

export const howOften = (times: number) => (times === 1 ? 'once' : times === 2 ? 'twice' : `${times} times`);

/** The possible true time of an event, open where nothing limits it. */
export function timeOf(solution: Solution, event: EventId): Bounds {
  const window = absoluteWindow(solution, event);
  return window.status === 'absolute' ? window.bounds : { min: null, max: null };
}

const open: Bounds = { min: null, max: null };

/** Minutes ahead in this part, at some moment between the two. */
export function aheadAt(solution: Solution, part: PartView, at: Bounds): Bounds {
  if (part.state !== 'sound') return open;
  if (part.epoch.drift) return part.history ? errorBetween(part.history, at.min ?? -Infinity, at.max ?? Infinity) : open;
  const window = absoluteWindow(solution, clockNode(part.epoch.key));
  return window.status === 'absolute' ? flip(window.bounds) : open;
}

/**
 * How much the display leapt at a reset, in minutes, forward being positive.
 * Null unless both errors are limited at the moment of it.
 */
export function jumpAt(solution: Solution, before: PartView, after: PartView, reset: Reset): Bounds | null {
  if (before.state !== 'sound' || after.state !== 'sound') return null;
  if (!before.epoch.drift && !after.epoch.drift) {
    // Both errors are single numbers, so their difference is solved directly.
    const gap = relativeWindow(solution, clockNode(before.epoch.key), clockNode(after.epoch.key));
    if (gap.status !== 'related' || gap.bounds.min === null || gap.bounds.max === null) return null;
    return flip(gap.bounds);
  }
  const at = timeOf(solution, reset.event);
  const [was, is] = [aheadAt(solution, before, at), aheadAt(solution, after, at)];
  if (was.min === null || was.max === null || is.min === null || is.max === null) return null;
  return { min: is.min - was.max, max: is.max - was.min };
}

export function describeJump({ min, max }: Bounds & { min: number | null; max: number | null }): string {
  // Rounded outwards to whole seconds, past the noise of floating point.
  const settle = (minutes: number) => Math.round(minutes * 60 * 1e6) / 1e6;
  const low = Math.floor(settle(min!));
  const high = Math.ceil(settle(max!));
  const span = (a: number, b: number) => (a === b ? formatSeconds(a) : `${formatSeconds(a)} to ${formatSeconds(b)}`);
  if (low === 0 && high === 0) return 'its display did not leap';
  if (low >= 0) return `its display went forward by ${span(low, high)}`;
  if (high <= 0) return `its display went back by ${span(0 - high, 0 - low)}`;
  return `its display leapt by anything from ${formatSeconds(0 - low)} back to ${formatSeconds(high)} forward`;
}

export interface ChartPart {
  key: string;
  /** Empty where the error of this part is not known anywhere. */
  band: BandPoint[];
}

export interface Chart {
  span: [number, number];
  parts: ChartPart[];
  /** When each reset may have happened, for those with any limit. */
  marks: { id: string; min: number; max: number }[];
}

/** One band for each part, each over the true times it may cover. Null when there is no time to draw against. */
export function chartOf(solution: Solution, clock: Clock, parts: readonly PartView[]): Chart | null {
  const resets = (clock.resets ?? []).map((r) => ({ id: r.id, ...timeOf(solution, r.event) }));
  const times = [
    ...resets.flatMap(({ min, max }) => [min, max]),
    ...parts.flatMap((p) => (p.history && historySpan(p.history)) ?? []),
  ].filter((t): t is number => t !== null);
  if (times.length === 0) return null;
  const low = times.reduce((a, b) => Math.min(a, b));
  const high = times.reduce((a, b) => Math.max(a, b));
  const pad = Math.max(30, Math.ceil((high - low) * 0.05));
  const span: [number, number] = [low - pad, high + pad];

  const drawn = parts.map((part, i): ChartPart => {
    // A part may reach from the earliest its first reset could be to the latest its last could.
    const from = resets[i - 1]?.min ?? span[0];
    const to = resets[i]?.max ?? span[1];
    const none = { key: part.epoch.key, band: [] };
    if (part.state !== 'sound' || from >= to) return none;
    if (part.epoch.drift) {
      const history = part.history;
      return history && (history.least || history.most) ? { key: part.epoch.key, band: bandOf(history, [from, to]) } : none;
    }
    const ahead = aheadAt(solution, part, open);
    if (ahead.min === null && ahead.max === null) return none;
    return { key: part.epoch.key, band: [from, to].map((time) => ({ time, ...ahead })) };
  });
  const marks = resets.flatMap(({ id, min, max }) => (min === null && max === null ? [] : [{ id, min: min ?? span[0], max: max ?? span[1] }]));
  return { span, parts: drawn, marks };
}
