// What the clock history shows, with no React.
import {
  describeAhead,
  errorBetween,
  formatSeconds,
  formatSpan,
  slopeOf,
  type Bounds,
  type ClockHistory,
  type StatementId,
} from '../engine';

/** Rounded outwards to whole seconds, past the noise of floating point. */
const settle = (minutes: number) => Math.round(minutes * 60 * 1e6) / 1e6;

/** "3 min 30 sec to 5 min fast", from minutes ahead that need not be whole. */
export const describeError = ({ min, max }: Bounds) =>
  describeAhead(
    { min: min === null ? null : 0 + Math.floor(settle(min)), max: max === null ? null : 0 + Math.ceil(settle(max)) },
    formatSeconds,
  );

/** "1 d to 1 d 2 min", for a length of time that is only partly known. */
export function describeSpan({ min, max }: Bounds): string {
  if (min === null) return max === null ? 'any length of time' : `at most ${formatSpan(max)}`;
  if (max === null) return `at least ${formatSpan(min)}`;
  return min === max ? formatSpan(min) : `${formatSpan(min)} to ${formatSpan(max)}`;
}

/** The true times worth drawing, or null when no moment has one. */
export function historySpan({ moments }: ClockHistory): [number, number] | null {
  const times = moments.flatMap(({ time }) => [time.min, time.max]).filter((t): t is number => t !== null);
  if (times.length === 0) return null;
  const from = times.reduce((a, b) => Math.min(a, b));
  const to = times.reduce((a, b) => Math.max(a, b));
  const pad = Math.max(30, Math.ceil((to - from) * 0.05));
  return [from - pad, to + pad];
}

export interface BandPoint extends Bounds {
  time: number;
}

/** Every corner of the possible error between two times; straight lines join them. */
export function bandOf(history: ClockHistory, [from, to]: [number, number]): BandPoint[] {
  const { least, most, standing } = history;
  const inside = [...(least ?? []), ...(most ?? [])].map(([time]) => time).filter((time) => time > from && time < to);
  const corners = [...new Set([from, ...inside, to])].sort((a, b) => a - b);
  // A limit said to hold throughout can cut across a sloping one between its corners.
  const free = corners.map((time) => errorBetween({ ...history, standing: { min: null, max: null } }, time));
  const crossings = corners.slice(1).flatMap((time, i) =>
    (['min', 'max'] as const).flatMap((side) => {
      const [a, b, level] = [free[i]![side], free[i + 1]![side], standing[side]];
      if (a === null || b === null || level === null || (a - level) * (b - level) >= 0) return [];
      return [corners[i]! + ((level - a) / (b - a)) * (time - corners[i]!)];
    }),
  );
  return [...corners, ...crossings].sort((a, b) => a - b).map((time) => ({ time, ...errorBetween(history, time) }));
}

/** The statement behind each side of the possible error at one time. Null for a limit that holds throughout, or none. */
export function setBy({ moments, rate, standing }: ClockHistory, at: number): { least: StatementId | null; most: StatementId | null } {
  const slope = slopeOf(rate);
  let [least, most]: (StatementId | null)[] = [null, null];
  let [low, high] = [standing.min ?? -Infinity, standing.max ?? Infinity];
  for (const { statementId, shown, time } of moments) {
    if (shown.min !== null && time.max !== null) {
      const floor = shown.min - time.max - slope * Math.abs(at - time.max);
      if (floor > low) [low, least] = [floor, statementId];
    }
    if (shown.max !== null && time.min !== null) {
      const ceiling = shown.max - time.min + slope * Math.abs(at - time.min);
      if (ceiling < high) [high, most] = [ceiling, statementId];
    }
  }
  return { least: least ?? null, most: most ?? null };
}

const ERROR_STEPS = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 360, 720, 1440];

/** The range of errors to draw, and round values within it. Zero is included unless it is far away. */
export function errorScale(band: readonly BandPoint[], history: Pick<ClockHistory, 'moments'>): { range: [number, number]; ticks: number[] } {
  const values = [...band, ...history.moments.map((m) => m.error)]
    .flatMap(({ min, max }) => [min, max])
    .filter((v): v is number => v !== null);
  let low = values.reduce((a, b) => Math.min(a, b), Infinity);
  let high = values.reduce((a, b) => Math.max(a, b), -Infinity);
  if (values.length === 0) [low, high] = [-1, 1];
  const size = Math.max(high - low, 0.5);
  if (low > 0 && low <= size) low = 0;
  if (high < 0 && -high <= size) high = 0;
  const pad = Math.max((high - low) * 0.08, 0.1);
  const range: [number, number] = [low - pad, high + pad];
  const span = range[1] - range[0];
  const step = ERROR_STEPS.find((s) => span / s <= 6) ?? Math.ceil(span / 6 / 1440) * 1440;
  const ticks: number[] = [];
  for (let t = Math.ceil(range[0] / step) * step; t <= range[1]; t += step) ticks.push(0 + t);
  return { range, ticks };
}
