import { clockNode, describePrecision, formatOffset, formatTime, unplacedKey, type AbsoluteWindow, type Bounds, type ReadingRange, type RelativeWindow } from '../engine';
import type { DragMode } from '../interaction/drag';

/** The node that names the part of a clock's history a reading was taken in. */
export const readingNode = ({ clockId, epoch }: Pick<ReadingRange, 'clockId' | 'epoch'>) => clockNode(epoch ?? unplacedKey(clockId));

export function describeBounds({ min, max }: Bounds, format: (n: number) => string): string {
  if (min === null && max === null) return 'linked, but no limit either way';
  if (min === null) return `${format(max!)} or earlier`;
  if (max === null) return `${format(min)} or later`;
  return min === max ? `exactly ${format(min)}` : `${format(min)} to ${format(max)}`;
}

export const clockBounds = (bounds: Bounds) => describeBounds(bounds, formatTime);
export const offsetBounds = (bounds: Bounds) => describeBounds(bounds, formatOffset);

/** Possible times on the clock, or why there are none. */
export const timeText = (w: AbsoluteWindow) =>
  w.status === 'absolute' ? clockBounds(w.bounds) : w.status === 'unanchored' ? 'no known clock time' : 'no time fits';

export const gapText = (w: RelativeWindow) =>
  w.status === 'related' ? offsetBounds(w.bounds) : w.status === 'independent' ? 'not connected' : 'no time fits';

/** A reading in full: what was seen, then what it says by itself. */
export function readingText(r: ReadingRange, mode: DragMode, name: (id: string) => string): string {
  const clock = name(readingNode(r));
  const seen = `${clock} showed ${formatTime(r.shown)}${describePrecision(r.early, r.late)}.`;
  if (r.aside === 'unplaced') return `${seen} Not in use, because it is not known whether this was before or after a reset.`;
  if (r.aside === 'reset') return `${seen} Not in use, because it cannot be squared with what is said of a reset.`;
  if (r.setAside) return `${seen} Not in use, because the statements about ${clock} disagree.`;
  if (!r.bounds) {
    return mode.kind === 'relative' && mode.referenceId === r.eventId
      ? `${seen} Other events are measured from this one.`
      : `${seen} Nothing else says how wrong ${clock} was, so this gives no time by itself.`;
  }
  const range = (mode.kind === 'absolute' ? clockBounds : offsetBounds)(r.bounds);
  return r.basis === 'own'
    ? `${seen} By that clock alone: ${range}.`
    : `${seen} With the clock’s error worked out from the other statements: ${range}.`;
}

/** What a timeline handle says aloud. Its position is a grip, so it is never read as a time. */
export function handleText({ min, max }: Bounds, format: (n: number) => string): string {
  if (min === null && max === null) return 'No limit either way.';
  if (min === max) return `Exactly ${format(min!)}.`;
  const earliest = min === null ? 'no earliest limit' : `earliest ${format(min)}`;
  const latest = max === null ? 'no latest limit' : `latest ${format(max)}`;
  return `A range, not one time: ${earliest}, ${latest}.`;
}
