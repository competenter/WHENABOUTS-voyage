import { useMemo } from 'react';
import { readingRanges, type Bounds, type Clock, type Network, type Solution } from '../engine';
import { aheadAt, type PartView, timeOf } from '../interaction/resetView';
import { ticks } from '../interaction/timelineModel';
import { scale, textWidth, type Frame, type Scale } from './axis';

interface Props {
  clock: Clock;
  network: Network;
  solution: Solution;
  parts: PartView[];
  frame: Frame;
  axis: Scale;
}

const TOP = 34;
const GAP = 40;
const LOWER = TOP + GAP;
const HEIGHT = LOWER + 44;

/** The time at which something that only ever rises reaches a value. */
function reach(rising: (t: number) => number, value: number, from: number, to: number): number {
  let [low, high] = [from, to];
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (rising(middle) < value) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

interface Stretch {
  key: string;
  from: number;
  to: number;
  /** The least and most it may be ahead, or null where that has no limit on one side. */
  ahead: ((t: number) => { min: number; max: number }) | null;
}

const closed = ({ min, max }: Bounds): { min: number; max: number } | null => (min === null || max === null ? null : { min, max });

function stretches(solution: Solution, parts: PartView[], [low, high]: [number, number]): Stretch[] {
  return parts.map((part) => {
    const { begin, end, key } = part.epoch;
    const from = begin ? (timeOf(solution, begin.event).max ?? high) : low;
    const to = end ? (timeOf(solution, end.event).min ?? low) : high;
    const at = (t: number) => closed(aheadAt(solution, part, { min: t, max: t }));
    return { key, from: Math.max(low, from), to: Math.min(high, to), ahead: at((low + high) / 2) ? (t) => at(t)! : null };
  });
}

export function Rulers({ clock, network, solution, parts, frame, axis }: Props) {
  const { x, domain, target } = axis;
  const [left, right] = [x(domain[0]), x(domain[1])];
  const laid = useMemo(() => stretches(solution, parts, domain).filter((s) => s.to > s.from), [solution, parts, domain]);
  const ranges = useMemo(() => {
    const own = new Set(parts.map((p) => p.epoch.key));
    const mine = new Set(network.statements.flatMap((s) => (s.relation.kind === 'reading' && s.relation.clock === clock.id ? [s.id] : [])));
    return own.size > 0 ? readingRanges(network, solution).filter((r) => mine.has(r.statementId) && !r.setAside && r.bounds?.min != null && r.bounds.max !== null) : [];
  }, [network, solution, parts, clock.id]);

  const taken: [number, number][] = [];
  const free = (at: number, text: string) => {
    const half = textWidth(text, 7) / 2 + 5;
    if (at - half < left || at + half > right || taken.some(([a, b]) => at + half > a && at - half < b)) return false;
    taken.push([at - half, at + half]);
    return true;
  };
  const read = ranges.map((r) => {
    const at = (x(r.bounds!.min!) + x(r.bounds!.max!)) / 2;
    const text = axis.clock(r.shown);
    return { id: r.statementId, from: x(r.bounds!.min!), to: x(r.bounds!.max!), at, text: free(at, text) ? text : null };
  });

  const known = laid.some((s) => s.ahead);
  return (
    <div className="rulers" aria-hidden="true">
      <span className="ruler-name" style={{ top: frame.narrow ? 0 : 8 }}>
        True time
      </span>
      <span className="ruler-name" style={{ top: frame.narrow ? HEIGHT + 28 : LOWER + 12 }}>
        What it showed
      </span>
      <svg width={frame.width} height={HEIGHT}>
        <clipPath id="laid">
          {laid.map((s) => (
            <rect key={s.key} x={x(s.from)} y={LOWER} width={x(s.to) - x(s.from)} height="44" />
          ))}
        </clipPath>
        <rect className="ruler" x={left} y="0" width={right - left} height={TOP} />
        {ticks(domain, target * 4).map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={TOP - 5} y2={TOP} />
        ))}
        {ticks(domain, target).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={TOP - 11} y2={TOP} />
            {x(t) - left > 24 && right - x(t) > 24 && (
              <text x={x(t)} y="17" textAnchor="middle">
                {axis.tick(t)}
              </text>
            )}
          </g>
        ))}
        <rect className="ruler" x={left} y={LOWER} width={right - left} height="44" />
        <rect x={left} y={LOWER} width={right - left} height="44" fill="url(#hatch)" />
        {laid.map((s) => s.ahead && <rect key={s.key} className="laid" x={x(s.from)} y={LOWER} width={x(s.to) - x(s.from)} height="44" />)}
        {read.map((r) => (
          <g key={r.id} className="read-off">
            <rect x={r.from} y={TOP} width={Math.max(3, r.to - r.from)} height={GAP} />
            <path d={`M${r.from} ${TOP + 12}v10M${Math.max(r.to, r.from + 2)} ${TOP + 12}v10M${r.from} ${TOP + 17}H${r.to}`} />
          </g>
        ))}
        <g clipPath="url(#laid)">
          {laid.map((s) => s.ahead && <Marks key={s.key} stretch={s} ahead={s.ahead} frame={frame} axis={axis} free={free} />)}
        </g>
        {laid.slice(1).map((s) => (
          <path key={s.key} className="reset-mark-line" d={`M${x(s.from) - 2} ${LOWER - 6}v56M${x(s.from) + 2} ${LOWER - 6}v56`} />
        ))}
        {read.map(
          (r) =>
            r.text && (
              <text key={r.id} className="strong read-text" x={r.at} y={LOWER + 34} textAnchor="middle">
                {r.text}
              </text>
            ),
        )}
        {!known && (
          <text className="strong on-hatch" x={(left + right) / 2} y={LOWER + 27} textAnchor="middle">
            {right - left < 330 ? 'Its error is not known' : 'Nothing says how far out it was, both ways'}
          </text>
        )}
      </svg>
    </div>
  );
}

interface MarksProps {
  stretch: Stretch;
  ahead: (t: number) => { min: number; max: number };
  frame: Frame;
  axis: Scale;
  free: (at: number, text: string) => boolean;
}

function Marks({ stretch: { from, to }, ahead, frame, axis, free }: MarksProps) {
  const { x, target } = axis;
  const shown: [number, number] = [from + ahead(from).min, to + ahead(to).max];
  const share = Math.max(1, Math.round((target * (to - from)) / (axis.domain[1] - axis.domain[0])));
  const own = scale(frame, { mode: { kind: 'absolute' }, domain: shown });
  const far = (to - from) * 2 + Math.abs(ahead(from).min) + Math.abs(ahead(to).max) + 60;
  const smear = (value: number): [number, number] => [
    reach((t) => t + ahead(t).max, value, from - far, to + far),
    reach((t) => t + ahead(t).min, value, from - far, to + far),
  ];
  const major = ticks(shown, share);
  const lines = (value: number, length: number) => {
    const [a, b] = smear(value).map(x) as [number, number];
    const count = Math.min(40, Math.max(0, Math.floor((b - a) / 3)));
    const every = count === 0 ? [(a + b) / 2] : Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count);
    return <path key={value} d={every.map((at) => `M${at} ${LOWER}v${length}`).join('')} />;
  };
  return (
    <g className="smear">
      {ticks(shown, share * 3)
        .filter((t) => !major.includes(t))
        .map((t) => lines(t, 7))}
      {major.map((t) => {
        const [a, b] = smear(t).map(x) as [number, number];
        const text = own.tick(t);
        return (
          <g key={t}>
            {lines(t, 14)}
            {free((a + b) / 2, text) && (
              <text x={(a + b) / 2} y={LOWER + 34} textAnchor="middle">
                {text}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
