import { formatOffset, formatTime } from '../engine';
import type { TimelineGroup } from '../interaction/timelineModel';

export interface Frame {
  width: number;
  left: number;
  right: number;
  narrow: boolean;
}

export function frameFor(width: number, oneDay: boolean): Frame {
  const narrow = width < 620;
  const roomy = width >= 760;
  return {
    width,
    narrow,
    left: narrow ? 20 : roomy ? Math.round(Math.min(300, Math.max(200, width * 0.28))) : 190,
    right: narrow ? 20 : roomy ? (oneDay ? 120 : 170) : 60,
  };
}

/** Minutes laid over the plot, with labels that name the day only when they must. */
export function scale({ width, left, right }: Frame, { mode, domain }: Pick<TimelineGroup, 'mode' | 'domain'>) {
  const plot = width - left - right;
  const day = Math.floor(domain[0] / 1440);
  const multiDay = day !== Math.floor(domain[1] / 1440);
  const clock = (t: number) =>
    multiDay || mode.kind === 'relative' || Math.floor(t / 1440) !== day ? formatTime(t) : formatTime(t).split(' ')[2]!;
  const tick = (t: number) => (multiDay && t % 1440 !== 0 ? formatTime(t).split(' ')[2]! : multiDay ? formatTime(t).split(' ').slice(0, 2).join(' ') : clock(t));
  return {
    plot,
    domain,
    x: (t: number) => left + ((t - domain[0]) / (domain[1] - domain[0])) * plot,
    clock,
    label: mode.kind === 'relative' ? formatOffset : clock,
    tick: mode.kind === 'relative' ? formatOffset : tick,
    target: Math.max(2, Math.floor(plot / 75)),
  };
}

export type Scale = ReturnType<typeof scale>;

/** A rough width for text in a graph, enough to choose a side for it. */
export const textWidth = (text: string, size = 7.4) => text.length * size;
export const cut = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit - 1)}…` : text);
