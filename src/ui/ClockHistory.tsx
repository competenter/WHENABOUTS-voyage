import { useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  clockHistory,
  describeAhead,
  describeRate,
  errorBetween,
  formatSeconds,
  formatTime,
  shortfall,
  type Clock,
  type ClockHistory as History,
  type ClockMoment,
  type ClockStep,
} from '../engine';
import { bandOf, describeError, describeSpan, errorScale, historySpan, setBy } from '../interaction/clockHistory';
import { correctionWindow } from '../interaction/clockView';
import { ticks } from '../interaction/timelineModel';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { clockBounds } from './format';
import { Said } from './Said';

/** Rows of the table shown before the rest are asked for. */
const ROWS = 12;

/** How the error of a drifting clock may have changed, drawn and then in words. */
export function ClockHistory({ clock }: { clock: Clock }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const [all, setAll] = useState(false);
  const history = useMemo(() => clockHistory(network, solution, clock.id), [network, solution, clock.id]);
  if (!history) return null;
  const { standing } = history;
  const always = (standing.min !== null || standing.max !== null) && (
    <p data-testid="always">Stated for the whole time: {describeAhead(standing)}.</p>
  );
  if (history.moments.length === 0) return always;

  const name = namesIn(network);
  const seen = (m: ClockMoment) => (m.eventId === null ? 'Check' : name(m.eventId));
  const span = historySpan(history);
  const miss = shortfall(history);
  const conflicted = correctionWindow(solution, clock.id).status === 'conflicted';
  const rows = all ? history.moments : history.moments.slice(0, ROWS);
  const steps = new Map(history.steps.map((s) => [s.to, s]));

  return (
    <section className="clock-history" aria-label={`History of ${clock.name}`}>
      <h3>How far out it may have been</h3>
      {always}
      {conflicted ? (
        <p>No answer: its group has a contradiction.</p>
      ) : miss > 0 ? (
        <p className="warning" data-testid="misses">
          These do not quite fit a clock that drifts {describeRate(history.rate!)}. They miss by{' '}
          {formatSeconds(Math.ceil(miss * 60))}, which is too little to call a contradiction when times are kept to the
          minute. The rate may be set too low.
        </p>
      ) : span && (history.least || history.most) ? (
        <Chart history={history} clock={clock} span={span} seen={seen} />
      ) : (
        <p>
          Nothing ties {clock.name} to the true time, so its error is not known at any moment. What it showed still limits
          how much time passed between one reading and the next.
        </p>
      )}
      <div className="scroll">
        <table>
          <caption className="sr-only">Every reading and check of {clock.name}, in the order it showed them</caption>
          <thead>
            <tr>
              <th>Seen</th>
              <th>It showed</th>
              <th>Possible true time</th>
              <th>Possible error then</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m, i) => (
              <Row key={m.statementId} moment={m} step={i === 0 ? undefined : steps.get(m.statementId)} seen={seen(m)} />
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < history.moments.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {history.moments.length}
        </button>
      )}
    </section>
  );
}

function Row({ moment: m, step, seen }: { moment: ClockMoment; step?: ClockStep; seen: string }) {
  return (
    <>
      {step && (
        <tr className="gap">
          <td colSpan={4}>
            {step.from} to {step.to}: it moved on {describeSpan(step.shown)}, so {describeSpan(step.passed)} truly passed.{' '}
            {step.drift === null
              ? 'Its error can have changed by any amount.'
              : `Its error can have changed by up to ${formatSeconds(step.drift)}.`}
          </td>
        </tr>
      )}
      <tr>
        <th scope="row">
          {seen} <span className="hint">({m.statementId})</span>
        </th>
        <td>
          <Said>{clockBounds(m.shown)}</Said>
        </td>
        <td>
          <Said>{m.time.min === null && m.time.max === null ? 'not known' : clockBounds(m.time)}</Said>
        </td>
        <td>
          {m.error.min === null && m.error.max === null
            ? 'not known'
            : m.error.min !== null && m.error.max !== null && m.error.min - m.error.max > 1e-9
              ? 'none quite fits'
              : describeError(m.error)}
        </td>
      </tr>
    </>
  );
}

const HEIGHT = 210;
const TOP = 10;
const BOTTOM = 26;
const LEFT = 92;
const RIGHT = 12;

const axisText = (ahead: number) => (ahead === 0 ? 'right' : `${formatSeconds(Math.abs(ahead) * 60)} ${ahead > 0 ? 'fast' : 'slow'}`);

interface ChartProps {
  history: History;
  clock: Clock;
  span: [number, number];
  seen: (moment: ClockMoment) => string;
}

function Chart({ history, clock, span, seen }: ChartProps) {
  const [width, setWidth] = useState(480);
  const [picked, setPicked] = useState<number | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const clip = useId();
  useLayoutEffect(() => {
    const element = container.current!;
    const measure = () => setWidth(Math.max(260, Math.round(element.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const [from, to] = span;
  const at = Math.min(to, Math.max(from, picked ?? Math.round((from + to) / 2)));
  const plot = width - LEFT - RIGHT;
  const { band, scale } = useMemo(() => {
    const points = bandOf(history, [from, to]);
    return { band: points, scale: errorScale(points, history) };
  }, [history, from, to]);
  const [low, high] = scale.range;
  const x = (time: number) => LEFT + ((time - from) / (to - from)) * plot;
  const y = (ahead: number) => TOP + ((high - ahead) / (high - low)) * (HEIGHT - TOP - BOTTOM);

  const top = band.map((p) => `${x(p.time)},${y(p.max ?? high)}`);
  const bottom = band.map((p) => `${x(p.time)},${y(p.min ?? low)}`);
  const line = (side: 'min' | 'max') =>
    band[0]![side] === null ? null : <polyline points={(side === 'min' ? bottom : top).join(' ')} />;
  const days = ticks(span, Math.max(2, Math.floor(plot / 90)));
  const wholeDays = days.every((t) => t % 1440 === 0);

  const here = errorBetween(history, at);
  const by = setBy(history, at);
  const why = [by.least && `at least that by ${by.least}`, by.most && `at most that by ${by.most}`].filter(Boolean).join(', ');
  const follow = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setPicked(Math.round(from + ((e.clientX - box.left - LEFT) / plot) * (to - from)));
  };

  return (
    <div ref={container}>
      <svg
        className="drift-chart"
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={`Possible error of ${clock.name} from ${formatTime(from)} to ${formatTime(to)}. The table below gives it at each reading and check.`}
        onPointerDown={follow}
        onPointerMove={(e) => e.pointerType === 'mouse' && follow(e)}
      >
        <clipPath id={clip}>
          <rect x={LEFT} y={TOP} width={plot} height={HEIGHT - TOP - BOTTOM} />
        </clipPath>
        <rect className="catch" x={LEFT} y={TOP} width={plot} height={HEIGHT - TOP - BOTTOM} />
        {scale.ticks.map((ahead) => (
          <g key={ahead} className={ahead === 0 ? 'tick zero' : 'tick'}>
            <line x1={LEFT} x2={width - RIGHT} y1={y(ahead)} y2={y(ahead)} />
            <text x={LEFT - 6} y={y(ahead) + 4} textAnchor="end">
              {axisText(ahead)}
            </text>
          </g>
        ))}
        {days.map((time) => (
          <g key={time} className="tick">
            <line x1={x(time)} x2={x(time)} y1={HEIGHT - BOTTOM} y2={HEIGHT - BOTTOM + 4} />
            <text x={x(time)} y={HEIGHT - 6} textAnchor="middle">
              {wholeDays ? `Day ${time / 1440 + 1}` : formatTime(time)}
            </text>
          </g>
        ))}
        <g clipPath={`url(#${clip})`}>
          <g className="band">
            <polygon points={[...top, ...[...bottom].reverse()].join(' ')} />
            {line('max')}
            {line('min')}
          </g>
          {history.moments.map((m) => {
            if (m.time.min === null && m.time.max === null) return null;
            const left = x(m.time.min ?? from);
            const right = x(m.time.max ?? to);
            const over = y(m.error.max ?? high);
            const under = y(m.error.min ?? low);
            return (
              <rect
                key={m.statementId}
                className={m.eventId === null ? 'seen check' : 'seen'}
                x={(left + right) / 2 - Math.max(right - left, 5) / 2}
                y={over}
                width={Math.max(right - left, 5)}
                height={Math.max(under - over, 3)}
              >
                <title>{`${seen(m)} (${m.statementId}): ${describeError(m.error)}`}</title>
              </rect>
            );
          })}
          <line className="cursor" x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - BOTTOM} />
        </g>
      </svg>
      <p className="legend" aria-hidden="true">
        <span className="key band-key">possible error</span>
        <span className="key seen-key">a reading</span>
        <span className="key check-key">a check</span>
      </p>
      <label className="field">
        <span>Look at one moment (true time)</span>
        <input
          type="range"
          min={from}
          max={to}
          value={at}
          aria-valuetext={`${formatTime(at)}: ${describeError(here)}`}
          onChange={(e) => setPicked(Number(e.target.value))}
        />
      </label>
      <p data-testid="error-at">
        {formatTime(at)}: <strong>{describeError(here)}</strong>
        {why && <small>{why}</small>}
      </p>
    </div>
  );
}
