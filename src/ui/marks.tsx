import type { ReactNode } from 'react';
import type { Bounds } from '../engine';
import { ticks } from '../interaction/timelineModel';
import type { Frame, Scale } from './axis';

export const AXIS = 32;

/** The pattern for "no conclusion is drawn", used by every drawing on the page. */
export const Hatch = () => (
  <svg width="0" height="0" className="defs" aria-hidden="true">
    <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="7" />
    </pattern>
  </svg>
);

export function Axis({ frame, scale }: { frame: Frame; scale: Scale }) {
  const { x, domain, target, tick } = scale;
  return (
    <svg className="axis" width={frame.width} height={AXIS} aria-hidden="true">
      <line x1={x(domain[0])} x2={x(domain[1])} y1={AXIS - 1} y2={AXIS - 1} />
      {ticks(domain, target * 4).map((t) => (
        <line key={t} x1={x(t)} x2={x(t)} y1={AXIS - 5} y2={AXIS} />
      ))}
      {ticks(domain, target).map((t) => (
        <g key={t}>
          <line className="major" x1={x(t)} x2={x(t)} y1={AXIS - 9} y2={AXIS} />
          <text x={x(t)} y={17} textAnchor={x(t) < 24 ? 'start' : x(t) > frame.width - 24 ? 'end' : 'middle'}>
            {tick(t)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export const Grid = ({ scale: { domain, target, x }, height }: { scale: Scale; height: number | string }) =>
  ticks(domain, target).map((t) => <line key={t} className="grid" x1={x(t)} x2={x(t)} y1="0" y2={height} />);

interface BarProps {
  bounds: Bounds;
  scale: Scale;
  y: number;
  height?: number;
  className?: string;
}

/** Possible times: a post at each end that has a limit, a fading arrow at one that has none. */
export function Bar({ bounds: { min, max }, scale: { x, domain }, y, height = 18, className = '' }: BarProps) {
  const from = x(min ?? domain[0]);
  const to = x(max ?? domain[1]);
  const post = height + 6;
  if (min !== null && min === max) {
    return (
      <g className={`bar ${className}`}>
        <rect className="exact" x={from - 3} y={y - post / 2} width="6" height={post} />
      </g>
    );
  }
  return (
    <g className={`bar ${className}`}>
      <rect className="fill" x={from} y={y - height / 2} width={Math.max(to - from, 3)} height={height} />
      {min === null ? (
        <path d={`M${from + 9} ${y - 7}L${from + 1} ${y}l8 7`} />
      ) : (
        <rect className="early" x={from - 2} y={y - post / 2} width="4" height={post} />
      )}
      {max === null ? (
        <path d={`M${to - 9} ${y - 7}L${to - 1} ${y}l-8 7`} />
      ) : (
        <rect className="late" x={to - 2} y={y - post / 2} width="4" height={post} />
      )}
    </g>
  );
}

/** A key to the marks, each with what it means. */
export const Key = ({ children }: { children: ReactNode }) => <ul className="key">{children}</ul>;

const small = { x: (t: number) => t, domain: [0, 34] as [number, number] } as Scale;

export const SAMPLES_OF = {
  possible: <Bar bounds={{ min: 3, max: 31 }} scale={small} y={10} height={12} />,
  open: <Bar bounds={{ min: 3, max: null }} scale={small} y={10} height={12} />,
  exact: <Bar bounds={{ min: 17, max: 17 }} scale={small} y={10} height={12} />,
  supposed: <Bar bounds={{ min: 3, max: 31 }} scale={small} y={10} height={12} className="supposed" />,
  reading: <path className="span" d="M3 10H31M3 5V15M31 5V15" />,
  linked: (
    <g className="linked">
      <path className="span" d="M6 10H28" />
      <circle cx="4" cy="10" r="3" />
      <circle cx="30" cy="10" r="3" />
    </g>
  ),
  unknown: <rect x="1" y="4" width="32" height="12" fill="url(#hatch)" />,
  step: <path className="step-mark" d="M4 10H24M24 5l8 5l-8 5z" />,
  short: <path className="short-mark" d="M4 4V16M30 4V16M4 10H30" />,
  grip: <path className="grip-mark" d="M12 5V15M17 5V15M22 5V15" />,
  smear: <path className="smear-mark" d="M10 4V16M13 4V16M16 4V16M19 4V16M22 4V16" />,
  reset: <path className="reset-mark-line" d="M15 2V18M19 2V18" />,
};

export const Sample = ({ of }: { of: keyof typeof SAMPLES_OF }) => (
  <svg width="34" height="20" aria-hidden="true">
    {SAMPLES_OF[of]}
  </svg>
);
