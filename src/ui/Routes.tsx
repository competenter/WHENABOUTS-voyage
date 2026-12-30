import { formatDuration, formatOffset, formatTime, isClockNode, ORIGIN, type Network } from '../engine';
import { hopText, isExact, type Hop, type Route } from '../interaction/routes';
import { textWidth, type Frame } from './axis';
import { Id, Said, useSeen } from './Said';
import { goToStatement } from './viewStore';

interface Props {
  route: Route;
  network: Network;
  name: (id: string) => string;
  frame: Frame;
  /** Where a value of this route falls across the drawing. */
  x: (value: number) => number;
  /** Whether the end of the route carries on up to the graph. */
  joined?: boolean;
  look?: string;
}

export function RouteSteps({ route, network, name, frame, x, joined, look = 'used' }: Props) {
  const { side, startId, hops } = route;
  const { width, left, narrow } = frame;
  const seen = useSeen();
  const clocked = startId === ORIGIN;
  const say = (at: number, node: string) =>
    isClockNode(node) ? '' : clocked ? formatTime(at) : at === 0 ? 'the start' : formatOffset(at);

  const label = (text: string, from: number, to: number, strong: boolean) => {
    const wide = textWidth(seen(text));
    const back = to < from;
    const right = Math.max(from, to) + 9;
    const before = Math.min(from, to) - 9;
    const place = (!back && right + wide <= width) || before - wide < (narrow ? 0 : left) ? { left: Math.min(right, width - wide) } : { right: width - before };
    return (
      <span className={strong ? 'reached strong' : 'reached'} style={place}>
        <Said>{text}</Said>
      </span>
    );
  };

  const row = (key: string, hop: Hop | null, last: boolean, next: Hop | undefined, index: number) => {
    const to = hop ? x(hop.to.at) : x(0);
    const from = hop?.from ? x(hop.from.at) : to;
    const moved = hop?.from ? hop.to.at - hop.from.at : null;
    const node = hop?.to.nodeId ?? startId;
    const end = last ? ` at the ${side}` : '';
    const reached = hop ? say(hop.to.at, node) : 'the start';
    return (
      <li key={key} style={{ animationDelay: `${Math.min(index * 60, 300)}ms` }}>
        <div className="step-words">
          {hop?.ids.map((id) => (
            <button key={id} type="button" className="id-button" aria-label={`${id}, go to it`} onClick={() => goToStatement(id)}>
              <Id id={id} look={look} />
            </button>
          ))}
          <span>
            <Said>{hop ? hopText(hop, side, name, isExact(network, hop)) : `${name(startId)}, measured from here`}</Said>
          </span>
        </div>
        <svg className={`step ${side}`} width={width} height="100%" aria-hidden="true">
          <svg className="anchor" y={narrow ? '100%' : '50%'}>
            <g transform={narrow ? 'translate(0 -13)' : undefined}>
              {hop?.from && <line className="guide" x1={from} x2={from} y1="-400" y2="0" />}
              {next && <line className="guide" x1={to} x2={to} y1="0" y2="400" />}
              {moved === null || moved === 0 ? (
                <circle className="start" cx={to} cy="0" r="5" />
              ) : (
                <>
                  <line className="move" x1={from} x2={to - Math.sign(to - from) * Math.min(7, Math.abs(to - from))} y1="0" y2="0" />
                  <circle cx={from} cy="0" r="3.5" />
                  <path d={`M${to} 0l${to > from ? -9 : 9} -5v10z`} />
                </>
              )}
            </g>
          </svg>
        </svg>
        {last && joined && <span className={`riser ${side}`} style={{ left: to }} />}
        <span className="step-values">
          {moved !== null && moved !== 0 && !narrow && Math.abs(to - from) >= textWidth(over(moved)) + 4 && (
            <span className="moved" aria-hidden="true" style={{ left: (from + to) / 2 }}>
              {over(moved)}
            </span>
          )}
          {reached && label(`${reached}${end}`, from, to, last)}
        </span>
      </li>
    );
  };

  return (
    <ol className={`route ${side}`}>
      {!clocked && row('start', null, false, hops[0], 0)}
      {hops.map((hop, i) => row(`${i}`, hop, i === hops.length - 1, hops[i + 1], i + (clocked ? 0 : 1)))}
    </ol>
  );
}

/** The minutes above a step. Its words say the unit. */
const over = (minutes: number) => formatOffset(minutes).replace(/^([+−-]\d+) min$/, '$1');

/** The red bracket between the ends of two routes that ought to meet. */
export function Shortfall({ from, to, by, frame }: { from: number; to: number; by: number; frame: Frame }) {
  const [a, b] = [Math.min(from, to), Math.max(from, to)];
  const text = `They miss by ${by === 1 ? '1 minute' : by < 60 ? `${by} minutes` : formatDuration(by)}`;
  const wide = textWidth(text, 8);
  const place = b + 12 + wide <= frame.width ? { left: b + 12 } : a - 12 - wide >= 0 ? { right: frame.width - a + 12 } : null;
  return (
    <p className={place ? 'shortfall' : 'shortfall below'}>
      <svg width={frame.width} height="40" aria-hidden="true">
        <path d={`M${a} -30V26M${b} -30V26M${a} 18H${b}`} />
      </svg>
      <strong style={place ?? { left: 20 }}>{text}</strong>
    </p>
  );
}
