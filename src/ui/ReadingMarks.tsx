import { clockNode, formatTime, type Network, type ReadingRange, type Solution } from '../engine';
import { LANES, type Dispute, type TimelineGroup } from '../interaction/timelineModel';
import { namesIn } from '../interaction/wording';
import { cut, scale, textWidth, type Frame, type Scale } from './axis';
import { describeBounds, readingNode, readingText } from './format';
import { Axis, Grid } from './marks';
import { Id, Said } from './Said';
import { goToContradiction } from './viewStore';

export const laneHeight = (narrow: boolean) => (narrow ? 36 : 22);

/** How much taller a row is for the readings drawn in it. */
export const laneSpace = (count: number, narrow: boolean) =>
  count === 0 ? 0 : Math.min(count, LANES) * laneHeight(narrow) + (count > LANES ? 20 : 0) + 6;

interface LanesProps {
  readings: ReadingRange[];
  mode: TimelineGroup['mode'];
  domain: [number, number];
  /** Where the first lane starts. */
  top: number;
  frame: Frame;
  scale: Scale;
  name: (id: string) => string;
  /** Statements that explain the selected event. */
  explains?: ReadonlySet<string>;
}

export function Lanes({ readings, mode, domain, top, frame, scale, name, explains }: LanesProps) {
  const { narrow, left, width } = frame;
  const { x, clock, label } = scale;
  const height = laneHeight(narrow);

  return (
    <>
      {readings.slice(0, LANES).map((r, i) => {
        const y = top + i * height;
        const textY = y + 14;
        const markY = y + (narrow ? 26 : 10);
        const said = r.bounds && describeBounds(r.bounds, label).replace(/(Day -?\d+ )(\d\d:\d\d to )\1/, '$1$2');
        const shown = ` showed ${clock(r.shown)}`;
        const zero = !r.setAside && !said && mode.kind === 'relative' && mode.referenceId === r.eventId;
        const unplaced = r.setAside
          ? { clash: 'not in use: its clock’s statements disagree', reset: 'not in use: a reset disagrees', unplaced: 'not in use: which side of a reset?' }[r.aside!]
          : said
            ? null
            : zero
              ? 'the zero point here'
              : 'error not known, so no time by itself';
        const after = narrow
          ? r.setAside
            ? ' · not in use'
            : said
              ? ` → ${said}`
              : zero
                ? ' · the zero point'
                : ' · no time by itself'
          : '';
        const beside = zero && x(0) + 8 + textWidth(unplaced!, 6.6) <= width;
        const room = Math.floor((narrow ? width - 40 : left - 44) / 6.6) - shown.length - after.length;
        const words = cut(name(readingNode(r)), Math.max(6, room)) + shown;
        const aside = Math.max(left, 48 + textWidth(words, 7));
        const from = r.bounds && x(r.bounds.min ?? domain[0]);
        const to = r.bounds && x(r.bounds.max ?? domain[1]);
        const wide = textWidth(said ?? '', 6.8);
        const kind = r.setAside ? 'aside' : (r.basis ?? 'unplaced');
        const end = (at: number, open: boolean, inwards: number) =>
          open ? `M${at + inwards * 5} ${markY - 4}L${at} ${markY}l${inwards * 5} 4` : kind === 'linked' ? '' : `M${at} ${markY - 5}v10`;
        return (
          <g
            key={r.statementId}
            role="img"
            aria-label={`${r.statementId}: ${readingText(r, mode, name)}`}
            className={`lane ${kind} ${explains?.has(r.statementId) ? 'explains' : ''}`}
            data-testid={`reading-${r.statementId}`}
          >
            <title>{`${r.statementId}: ${readingText(r, mode, name)}`}</title>
            <circle className="face" cx={26} cy={textY - 4} r={5} />
            <path className="hands" d={`M26 ${textY - 7}V${textY - 4}H28.5`} />
            <text x={36} y={textY}>
              <tspan className="shown">
                {words}
              </tspan>
              {after}
            </text>
            {from !== null && to !== null && r.bounds && (
              <>
                {r.bounds.min === r.bounds.max ? (
                  <path className="instant" d={`M${from} ${markY - 6}v12`} />
                ) : (
                  <path
                    className="span"
                    d={`M${from} ${markY}H${to}${end(from, r.bounds.min === null, 1)}${end(to, r.bounds.max === null, -1)}`}
                    data-from={r.bounds.min ?? ''}
                    data-to={r.bounds.max ?? ''}
                  />
                )}
                {kind === 'linked' && r.bounds.min !== r.bounds.max && (
                  <>
                    {r.bounds.min !== null && <circle className="round" cx={from} cy={markY} r="3.5" />}
                    {r.bounds.max !== null && <circle className="round" cx={to} cy={markY} r="3.5" />}
                  </>
                )}
                {!narrow &&
                  (to + 9 + wide <= width ? (
                    <text x={to + 9} y={textY}>{said}</text>
                  ) : from - 9 - wide >= left ? (
                    <text x={from - 9} y={textY} textAnchor="end">{said}</text>
                  ) : null)}
              </>
            )}
            {unplaced && !narrow && (
              <text x={zero ? x(0) + (beside ? 9 : -9) : aside} y={textY} textAnchor={zero && !beside ? 'end' : undefined}>
                {cut(unplaced, Math.floor((width - aside) / 6.6))}
              </text>
            )}
          </g>
        );
      })}
      {readings.length > LANES && (
        <text className="more" x={36} y={top + LANES * height + 13}>
          and {readings.length - LANES} more, listed when you choose this event
        </text>
      )}
    </>
  );
}

const listed = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** What each clock says by itself, where together they cannot be right. Nothing here is a possible time. */
export function DisputeFigure({ dispute, network, frame }: { dispute: Dispute; network: Network; frame: Frame }) {
  const { eventIds, readings, mode, domain, clockIds, apart } = dispute;
  const name = namesIn(network);
  const { narrow, width } = frame;
  const axis = scale(frame, dispute);
  const lanes = eventIds.map((id) => readings.filter((r) => r.eventId === id));
  const heights = lanes.map((own) => 28 + laneSpace(own.length, narrow));
  const clocks = clockIds.map((id) => name(clockNode(id)));
  const title = apart && clocks.length === 2 ? `${listed(clocks)} disagree about ${name(apart)}` : `Readings of ${listed(clocks)} are in a contradiction`;

  return (
    <figure className="dispute" aria-label={title} data-testid="dispute">
      <figcaption>
        <strong>{title}.</strong> Each bracket is what one clock says by itself
        {mode.kind === 'relative' && `, measured from ${name(mode.referenceId)}`}. They cannot all be right, so none is
        shown as a possible time.{' '}
        <button type="button" className="link" onClick={() => goToContradiction()}>
          Go to the contradiction
        </button>
      </figcaption>
      <Axis frame={frame} scale={axis} />
      <div role="group" aria-label={`Clock readings: ${title}`}>
        {eventIds.map((id, i) => (
          <svg key={id} width={width} height={heights[i]!}>
            <Grid scale={axis} height={heights[i]!} />
            <text x={20} y={19} className="name">
              {cut(name(id), Math.floor((narrow ? width - 40 : frame.left - 30) / 8))}
            </text>
            <Lanes readings={lanes[i]!} mode={mode} domain={domain} top={26} frame={frame} scale={axis} name={name} />
          </svg>
        ))}
      </div>
    </figure>
  );
}

/** Clocks that contradict themselves, kept off the axis with what they showed. */
export function ClocksSetAside({ network, solution }: { network: Network; solution: Solution }) {
  const name = namesIn(network);
  return solution.clashes.map((clash, index) => {
    const clock = name(clockNode(clash.epoch));
    const readings = network.statements.flatMap(({ id, relation }) =>
      clash.unused.includes(id) && relation.kind === 'reading' ? [{ id, ...relation }] : [],
    );
    if (readings.length === 0) return null;
    const events = network.events.filter((e) => readings.some((r) => r.event === e.id)).map((e) => e.name);
    return (
      <div key={clash.epoch} className="set-aside" role="group" aria-label={`${clock} is not in use`}>
        <p>
          <strong>The statements about {clock} disagree</strong>, so nothing drawn for {events.join(', ')} comes from it.{' '}
          <button type="button" className="link" onClick={() => goToContradiction(index)}>
            See why
          </button>
        </p>
        <ul>
          {readings.map((r) => (
            <li key={r.id}>
              <Id id={r.id} look="clash" /> {name(r.event)}: <s><Said>{formatTime(r.shown)}</Said></s>, not in use
            </li>
          ))}
        </ul>
      </div>
    );
  });
}
