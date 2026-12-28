// A clock that drifts gains or loses at most `seconds` in each `per` of true time,
// in proportion. The equations are derived in docs/design/clock-drift.md.
import type { DriftRate } from './types';

const PERIOD = { hour: 3600, day: 86_400, week: 604_800 };

export const DRIFT_PERIODS = ['hour', 'day', 'week'] as const;

/** Beyond an hour a day a clock is broken, not drifting. */
const MOST_PER_DAY = 3600;

const isRate = ({ seconds, per }: DriftRate) =>
  Object.hasOwn(PERIOD, per) && Number.isInteger(seconds) && seconds > 0 && seconds < PERIOD[per];

/** Returns a reason the rate is not acceptable input, or null if it is. */
export function rateError(rate: DriftRate): string | null {
  if (!Object.hasOwn(PERIOD, rate.per)) return 'The rate must be for each hour, day or week.';
  if (!Number.isInteger(rate.seconds) || rate.seconds <= 0) return 'The rate must be a whole number of seconds, 1 or more.';
  if ((rate.seconds * PERIOD.day) / PERIOD[rate.per] > MOST_PER_DAY) return 'The rate cannot be more than an hour a day.';
  return null;
}

/** The rate as minutes for each minute. */
export const slopeOf = (rate: DriftRate | null) => (rate ? rate.seconds / PERIOD[rate.per] : 0);

/**
 * The most whole minutes that can truly have passed while the clock moved on by
 * at most `shown`. Negative when it must have been the other way round.
 */
export function longestGap(shown: number, rate: DriftRate): number {
  if (shown === Infinity) return Infinity;
  if (!isRate(rate)) throw new Error('Not a usable drift rate.');
  const period = PERIOD[rate.per];
  const top = shown * period;
  const bottom = shown < 0 ? period + rate.seconds : period - rate.seconds;
  const over = top % bottom;
  return (top - over) / bottom + (over > 0 ? 1 : 0);
}

/** The most the error can change, in seconds, over this many true minutes. */
export const driftAllowed = (minutes: number, rate: DriftRate) => Math.ceil((Math.abs(minutes) * 60 * rate.seconds) / PERIOD[rate.per]);

export function formatSeconds(seconds: number): string {
  const whole = Math.abs(seconds);
  const parts = [
    [Math.floor(whole / 3600), 'h'],
    [Math.floor((whole % 3600) / 60), 'min'],
    [whole % 60, 'sec'],
  ] as const;
  const said = parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}`);
  return `${seconds < 0 ? '−' : ''}${said.join(' ') || '0 sec'}`;
}

/** "up to 30 sec a day" */
export const describeRate = ({ seconds, per }: DriftRate) => `up to ${formatSeconds(seconds)} ${per === 'hour' ? 'an' : 'a'} ${per}`;
