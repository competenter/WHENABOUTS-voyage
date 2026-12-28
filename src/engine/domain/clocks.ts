// A clock's graph node holds its correction: true time = displayed time + correction.
// People say how far a clock is ahead, which is the correction with its sign turned.
import { formatDuration, formatTime } from './time';
import { ORIGIN, type Bounds, type ClockId } from './types';

/** Event ids cannot contain '@', so no event can take a clock's node. */
const PREFIX = '@clock:';

/** `id` is a clock's, or an epoch's key for a later part of its history. */
export const clockNode = (id: ClockId) => `${PREFIX}${id}`;
export const isClockNode = (node: string) => node.startsWith(PREFIX);
export const clockKeyOf = (node: string) => node.slice(PREFIX.length);

/** A check on a clock that was reset needs a node for its moment, to be ordered against the resets. */
const MOMENT = '@moment:';
export const momentNode = (statementId: string) => `${MOMENT}${statementId}`;
export const isMomentNode = (node: string) => node.startsWith(MOMENT);
export const momentStatement = (node: string) => node.slice(MOMENT.length);

/** Turns bounds on a correction into bounds on minutes ahead, and back. */
export const flip = ({ min, max }: Bounds): Bounds => ({
  min: max === null ? null : 0 - max,
  max: min === null ? null : 0 - min,
});

const atLeast = (ahead: number, format = formatDuration) =>
  ahead > 0 ? `at least ${format(ahead)} fast` : ahead < 0 ? `no more than ${format(-ahead)} slow` : 'not slow';

const atMost = (ahead: number, format = formatDuration) =>
  ahead > 0 ? `no more than ${format(ahead)} fast` : ahead < 0 ? `at least ${format(-ahead)} slow` : 'not fast';

/** "8 min to 12 min fast", from bounds on how far ahead, in minutes unless `format` says otherwise. */
export function describeAhead({ min, max }: Bounds, format = formatDuration): string {
  if (min === null) return max === null ? 'out by an unknown amount' : atMost(max, format);
  if (max === null) return atLeast(min, format);
  if (min === max) return min === 0 ? 'exactly right' : `exactly ${format(Math.abs(min))} ${min > 0 ? 'fast' : 'slow'}`;
  if (min >= 0) return `${format(min)} to ${format(max)} fast`;
  if (max <= 0) return `${format(0 - max)} to ${format(0 - min)} slow`;
  return `between ${format(0 - min)} slow and ${format(max)} fast`;
}

/** Said after a shown time. Nothing for the usual display of hours and minutes. */
export function describePrecision(early: number, late: number): string {
  if (early === 0 && late === 1) return '';
  if (early === 0 && late === 0) return ', read exactly';
  if (late === early + 1) return `, give or take ${formatDuration(early)}`;
  return `, up to ${formatDuration(early)} under and ${formatDuration(late)} over`;
}

/** One step of a chain that involves a clock: t(to) - t(from) <= weight. */
export function clockStepSentence(from: string, to: string, weight: number, name: (node: string) => string): string {
  if (from === ORIGIN) return `${name(to)} is ${atLeast(0 - weight)}`;
  if (to === ORIGIN) return `${name(from)} is ${atMost(weight)}`;
  if (isClockNode(from)) return `${name(from)} showed no later than ${formatTime(weight)} for ${name(to)}`;
  return `${name(to)} showed no earlier than ${formatTime(0 - weight)} for ${name(from)}`;
}
