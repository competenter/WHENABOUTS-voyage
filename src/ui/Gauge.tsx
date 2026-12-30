import type { Bounds } from '../engine';

const WIDTH = 172;
const MIDDLE = WIDTH / 2;

/** How far ahead a clock may be, from slow on the left to fast on the right. All share one scale. */
export function Gauge({ ahead, reach }: { ahead: Bounds | null; reach: number }) {
  const x = (n: number) => MIDDLE + (n / reach) * (MIDDLE - 6);
  const from = ahead?.min == null ? 2 : x(ahead.min);
  const to = ahead?.max == null ? WIDTH - 2 : x(ahead.max);
  return (
    <svg viewBox={`0 0 ${WIDTH} 18`} width="100%" height="18" aria-hidden="true">
      {ahead && <line x1="2" x2={WIDTH - 2} y1="9" y2="9" />}
      {ahead ? <rect x={from} y="4" width={Math.max(3, to - from)} height="10" /> : <rect className="void" fill="url(#hatch)" x="2" y="4" width={WIDTH - 4} height="10" />}
      {ahead && <line className="zero" x1={MIDDLE} x2={MIDDLE} y1="1" y2="17" />}
    </svg>
  );
}
