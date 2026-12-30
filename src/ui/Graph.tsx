import { useMemo } from 'react';
import {
  clockNode,
  epochOf,
  formatOffset,
  formatTime,
  relationEvents,
  unusedStatements,
  type Bounds,
  type EventId,
  type Network,
  type Solution,
  type StatementId,
} from '../engine';
import { boundsFor, handleValue, type Figure, type FigureRow } from '../interaction/timelineModel';
import { namesIn } from '../interaction/wording';
import { scale, textWidth, type Frame } from './axis';
import { clockBounds, handleText, offsetBounds } from './format';
import { Axis, Bar, Grid } from './marks';
import { Lanes, laneSpace } from './ReadingMarks';
import { Said, useSeen } from './Said';
import type { Dragging, useDrag } from './useDrag';
import { selectEvent, useView } from './viewStore';

/** Something explained under the graph, joined to one of its rows. */
export interface Joined {
  eventId: EventId;
  /** Where lines run down from the row to what explains it. */
  guides: { at: number; side: 'earliest' | 'latest' | 'clash' }[];
  /** The gap that no time can bridge. */
  short?: [number, number];
}

interface Props {
  network: Network;
  solution: Solution;
  figures: Figure[];
  rest: FigureRow[];
  frame: Frame;
  selected: EventId | null;
  joined: Joined | null;
  explains: ReadonlySet<StatementId>;
  dragging: Dragging | null;
  handlers: ReturnType<typeof useDrag>['handlers'];
}

const isReset = (network: Network, id: EventId) => network.clocks.some((c) => c.resets?.some((r) => r.event === id));

/** Why an event has no bar. */
function reasonOf(network: Network, solution: Solution, id: EventId): { text: string; clash?: boolean } {
  const component = solution.components[solution.componentOf[solution.graph.index.get(id)!]!]!;
  if (!component.consistent) return { text: 'No time fits', clash: true };
  const name = namesIn(network);
  const skipped = unusedStatements(solution);
  const about = network.statements.filter((s) => relationEvents(s.relation).includes(id));
  const readings = about.filter((s) => s.enabled && s.relation.kind === 'reading');
  const showed = readings.flatMap(({ id: statement, relation: r }) =>
    r.kind === 'reading' && !skipped.has(statement) ? [`${name(clockNode(epochOf(r)!))} showed ${formatTime(r.shown)}`] : [],
  );
  if (showed.length > 0) return { text: `${showed.join('; ')}, but its error is not known` };
  if (readings.length > 0) return { text: `No clock time: ${readings.length === 1 ? 'its only reading is' : 'its readings are'} not in use` };
  return { text: about.length === 0 ? 'Nothing said about it yet' : 'Nothing in use gives it a time' };
}

export function Graph(props: Props) {
  const { network, figures, rest, frame } = props;
  const name = useMemo(() => namesIn(network), [network]);
  const seen = useSeen();
  const clocked = figures[0]?.mode.kind === 'absolute';
  return (
    <>
      {figures.map((figure, i) => {
        const free = figure.mode.kind === 'relative';
        const first = free && (i === 0 || figures[i - 1]!.mode.kind === 'absolute');
        return (
          <figure key={figure.key} aria-label={free ? `Not tied to the clock: from ${name(figure.key)}` : 'Tied to the clock'}>
            {free && (
              <figcaption>
                {first && <strong>Not tied to the clock</strong>}
                <MeasuredFrom figure={figure} name={name} />
              </figcaption>
            )}
            <Rows {...props} figure={figure} name={name} />
          </figure>
        );
      })}
      {rest.length > 0 && (
        <div role="group" aria-label="No times yet">
          {rest.map((row) => {
            const words = place(frame, name(row.id), [seen(reasonOf(network, props.solution, row.id).text)], isReset(network, row.id), false);
            return (
              <RowName key={row.id} {...props} id={row.id} name={name} height={frame.narrow ? words.base - 24 : words.base} words={words}>
                <Reason {...props} id={row.id} words={words} />
              </RowName>
            );
          })}
        </div>
      )}
      {!clocked && figures.length > 0 && (
        <p className="hint under">No clock time is known here, so these are gaps between events, not times of day.</p>
      )}
    </>
  );
}

function MeasuredFrom({ figure, name }: { figure: Figure; name: (id: string) => string }) {
  if (figure.mode.kind !== 'relative') return null;
  return (
    <label>
      Measured from{' '}
      <select
        value={figure.mode.referenceId}
        onChange={(e) => useView.setState({ references: { ...useView.getState().references, [figure.key]: e.target.value } })}
      >
        {figure.eventIds.map((id) => (
          <option key={id} value={id}>
            {name(id)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Reason({ network, solution, id, frame, words }: Pick<Props, 'network' | 'solution' | 'frame'> & Pick<RowNameProps, 'id' | 'words'>) {
  const { text, clash } = reasonOf(network, solution, id);
  return (
    <span
      className={clash ? 'range none clash' : 'range none'}
      style={{ top: words.top[0], height: words.height, left: frame.narrow ? undefined : frame.left - 8 }}
      id={`window-${id}`} data-testid={`window-${id}`}>
      <span>
        <Said>{text}</Said>
      </span>
    </span>
  );
}

/** Where the words of a row go. Names are never cut, so a long one makes its row taller. */
function place(frame: Frame, name: string, said: string[], reset: boolean, roomy: boolean) {
  const { narrow, width, left } = frame;
  const across = textWidth(name, 8) * 1.1;
  const tag = reset ? 16 : 0;
  if (!narrow) {
    const height = Math.max(roomy ? 50 : 38, Math.ceil(across / (left - 44)) * 18 + 16 + tag);
    return { base: height, head: height - tag, barY: height / 2, tag: height - 19, top: [0, 0], height };
  }
  const beside = across + Math.max(0, ...said.map((text) => textWidth(text, 7.8))) + 16 <= width - 40;
  const lines = Math.ceil(across / (width - 40));
  const head = lines * 20 + 6;
  const under = Math.max(head + tag + (beside ? 0 : said.length * 19), beside ? said.length * 19 + 6 : 0);
  const top = beside ? [4, 23] : [head + tag, head + tag + 19];
  return { base: under + 32, head, barY: under + 13, tag: head - 2, top, height: 20 };
}

interface RowNameProps extends Props {
  id: EventId;
  name: (id: string) => string;
  height: number;
  words: ReturnType<typeof place>;
  children: React.ReactNode;
}

/** The part every row has: its name, which opens the reasons for it. */
function RowName({ id, name, height, words, children, network, frame, selected }: RowNameProps) {
  const reset = network.clocks.filter((c) => c.resets?.some((r) => r.event === id)).map((c) => c.name);
  return (
    <div className={selected === id ? 'event-row selected' : 'event-row'} id={`row-${id}`} data-testid={`row-${id}`} style={{ height }}>
      <button
        type="button"
        className="event-name"
        style={{ width: frame.narrow ? undefined : frame.left - 24, height: words.head }}
        aria-pressed={selected === id}
        aria-describedby={`window-${id}${reset.length > 0 ? ` reset-${id}` : ''}`}
        title={name(id)}
        onClick={() => selectEvent(id)}
      >
        <span className="sr-only">Explain </span>
        <span>{name(id)}</span>
      </button>
      {reset.length > 0 && (
        <span className="reset-tag" id={`reset-${id}`} style={{ top: words.tag }}>
          <span className="sr-only">{reset.join(', ')} was </span>reset<span className="sr-only"> at this moment.</span>
        </span>
      )}
      {children}
    </div>
  );
}

function Rows(props: Props & { figure: Figure; name: (id: string) => string }) {
  const { network, solution, figure, name, frame, selected, joined, explains, dragging: anyDrag, handlers } = props;
  const { mode, rows, eventIds, readings } = figure;
  const { width, left, right, narrow } = frame;
  const dragging = anyDrag && eventIds.includes(anyDrag.session.eventId) && rows.some((r) => r.id === anyDrag.session.eventId && r.now) ? anyDrag : null;
  const domain = dragging?.domain ?? figure.domain;
  const axis = scale(frame, { mode, domain });
  const { x } = axis;
  const seen = useSeen();
  const label = mode.kind === 'absolute' ? formatTime : formatOffset;
  const describe = mode.kind === 'absolute' ? clockBounds : offsetBounds;
  // Readings in use come first, so that those are the ones drawn.
  const lanes = rows.map(({ id }) => {
    const own = readings.filter((r) => r.eventId === id);
    return [...own.filter((r) => !r.setAside), ...own.filter((r) => r.setAside)];
  });
  const places = rows.map(({ id, now, then }) => {
    const said = now ? [describe(now)] : then ? [] : [reasonOf(network, solution, id).text];
    if (then && (now === null || now.min !== then.min || now.max !== then.max)) said.push(describe(then));
    if (then === null && now) said.push('no time');
    return place(frame, name(id), said.map(seen), isReset(network, id), rows.length <= 7);
  });
  const heights = lanes.map((own, i) => places[i]!.base + laneSpace(own.length, narrow));
  const at = joined ? rows.findIndex((r) => r.id === joined.eventId) : -1;

  const words = (row: number, text: string, from: number, to: number, className: string, testId: string, line?: 0 | 1) => {
    const wide = textWidth(seen(text));
    const { top, height } = places[row]!;
    const across = narrow
      ? { right: 16 }
      : to + 12 + wide <= width
        ? { left: to + 12 }
        : from - 12 - wide >= left - 10
          ? { right: width - from + 12 }
          : { right: 8 };
    const style = { ...across, height, top: narrow ? top[line ?? 0] : line === undefined ? 0 : line * 18 - 9 };
    return (
      <span className={`range ${className}`} style={style} id={testId} data-testid={testId}>
        <span>
          <Said>{text}</Said>
        </span>
      </span>
    );
  };

  return (
    <div className="rows" role="group" aria-label={`Timeline from ${name(figure.key)}`}>
      <Axis frame={frame} scale={axis} />
      {rows.map(({ id, now, then }, row) => {
        const height = heights[row]!;
        const { barY, base } = places[row]!;
        const isDragged = dragging?.session.eventId === id;
        const tried = dragging?.preview.valid ? boundsFor(dragging.preview.solution, dragging.session.mode, id) : null;
        const stuck = Boolean(dragging && !dragging.preview.valid);
        const isReference = mode.kind === 'relative' && mode.referenceId === id;
        const other = isDragged ? dragging!.session.allowed : dragging ? tried : (then ?? null);
        const differs = other !== null && (now === null || now.min !== other.min || now.max !== other.max);
        const supposed = differs || isDragged;
        const both = supposed && now !== null && !isDragged;
        const ends = (b: Bounds) => [x(b.min ?? domain[0]), x(b.max ?? domain[1])] as const;
        const value = now && (isDragged ? dragging!.value : handleValue(tried ?? now, domain));
        const slim = now !== null && ends(now)[1] - ends(now)[0] < 26;
        const [from, to] = now ? ends(now) : [0, 0];
        const [lo, hi] = other ? ends(other) : [0, 0];
        const gone = then === null && now !== null && !dragging;

        return (
          <RowName key={id} {...props} id={id} height={height} words={places[row]!}>
            <svg width={width} height={height} data-plot-left={left} data-plot-right={right}>
              <Grid scale={axis} height={height} />
              {at >= 0 && row >= at && joined!.guides.map((g) => (
                <line key={g.side} className={`guide ${g.side}`} x1={x(g.at)} x2={x(g.at)} y1={row === at ? barY + 12 : 0} y2={height} />
              ))}
              {!now && !other && !reasonOf(network, solution, id).clash && (
                <rect x={left} y={barY - 7} width={width - left - right} height="14" fill="url(#hatch)" />
              )}
              {now && !isDragged && <Bar bounds={now} scale={axis} y={both ? barY - 6 : barY} height={both ? 7 : 18} />}
              {supposed && other && <Bar bounds={other} scale={axis} y={both ? barY + 7 : barY} height={both ? 7 : 18} className="supposed" />}
              {joined?.short && row === at && (
                <path className="short-mark" d={`M${x(joined.short[0])} ${barY - 9}v18M${x(joined.short[1])} ${barY - 9}v18M${x(joined.short[0])} ${barY}H${x(joined.short[1])}`} />
              )}
              <Lanes readings={lanes[row]!} mode={mode} domain={domain} top={base} frame={frame} scale={axis} name={name} explains={explains} />
              {now && value !== null && !isReference && (
                <>
                  <g
                    id={`handle-${id}`}
                    className={`handle ${isDragged ? (dragging!.preview.valid ? 'held' : 'invalid') : ''} ${slim ? 'slim' : ''}`}
                    tabIndex={0}
                    role="slider"
                    aria-label={`Time of ${name(id)}`}
                    aria-valuemin={domain[0]}
                    aria-valuemax={domain[1]}
                    aria-valuenow={value}
                    aria-valuetext={
                      isDragged
                        ? `Trying ${label(value)}${dragging!.preview.valid ? '' : ', not possible'}. ${handleText(dragging!.session.allowed, label)}`
                        : stuck
                          ? 'On hold while another time is being tried.'
                          : handleText(tried ?? now, label)
                    }
                    {...handlers(figure, id)}
                  >
                    <title>Drag to try a time. It is a grip, not an estimate.</title>
                    <rect className="hit" x={x(value) - (narrow ? 22 : 13)} y={barY - 13} width={narrow ? 44 : 26} height={narrow ? 32 : 26} />
                    {isDragged && <line className="held-at" x1={x(value)} x2={x(value)} y1={barY - 15} y2={barY + 15} />}
                    <rect className="plate" x={x(value) - 9} y={barY - 7} width="18" height="14" rx="3" />
                    <path className="grip-mark" d={`M${x(value) - 4} ${barY - 4}v8M${x(value)} ${barY - 4}v8M${x(value) + 4} ${barY - 4}v8`} />
                  </g>
                  <rect className="ring" x={x(value) - 14} y={barY - 13} width="28" height="26" rx="5" aria-hidden="true" />
                </>
              )}
            </svg>
            {stuck
              ? words(row, isDragged ? 'not possible here' : 'on hold', isDragged ? lo : from, isDragged ? hi : to, isDragged ? 'clash' : 'none', `window-${id}`)
              : dragging && now
                ? words(row, describe(tried ?? now), tried ? Math.min(from, lo) : from, tried ? Math.max(to, hi) : to, differs || isDragged ? 'supposed' : '', `window-${id}`)
                : now
                  ? words(row, describe(now), differs ? Math.min(from, lo) : from, differs ? Math.max(to, hi) : to, '', `window-${id}`, differs || gone ? 0 : undefined)
                  : other === null && <Reason {...props} id={id} words={places[row]!} />}
            {!dragging && other && differs && words(row, describe(other), now ? Math.min(from, lo) : lo, now ? Math.max(to, hi) : hi, 'supposed', `then-${id}`, now ? 1 : undefined)}
            {gone && words(row, 'no time', from, to, 'supposed', `then-${id}`, 1)}
          </RowName>
        );
      })}
    </div>
  );
}
