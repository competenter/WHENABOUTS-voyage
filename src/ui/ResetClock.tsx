import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  describeRelation,
  epochName,
  epochsOf,
  formatTime,
  isUnassigned,
  type Bounds,
  type Clock,
  type Reset,
  type ResetId,
  type Statement,
} from '../engine';
import { describeError, errorScale } from '../interaction/clockHistory';
import { about } from '../interaction/clockView';
import { consequences, factStatements, removeReset, type FactName } from '../interaction/resets';
import { chartOf, describeJump, howOften, jumpAt, partView, timeOf, type Chart, type PartView } from '../interaction/resetView';
import { ticks } from '../interaction/timelineModel';
import { namesIn } from '../interaction/wording';
import { useApp } from './appStore';
import { DriftForm } from './DriftForm';
import { focusSoon } from './focus';
import { clockBounds } from './format';
import { Id, Said } from './Said';
import { goToStatement, reveal } from './viewStore';

/** The form for a reset opens beside the evidence, so that the drawing stays in view. */
export const openReset = (clock: string, reset?: ResetId) =>
  reveal({ pane: 'evidence', tab: 'clocks', resetting: { clock, reset } });

export function ResetClock({ clock }: { clock: Clock }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const [removing, setRemoving] = useState<ResetId | null>(null);
  const name = namesIn(network);
  const resets = clock.resets ?? [];
  const parts = useMemo(() => epochsOf(clock).map((epoch) => partView(network, solution, epoch)), [network, solution, clock]);
  const chart = useMemo(() => chartOf(solution, clock, parts), [solution, clock, parts]);
  const title = (index: number) => epochName(clock, index, name);
  const unplaced = about(network, clock.id).filter((s) => isUnassigned(s.relation));
  // Undo may take away the reset that was open.
  if (removing && !resets.some((r) => r.id === removing)) setRemoving(null);

  return (
    <div className="reset-clock">
      <p className="hint">
        Reset {howOften(resets.length)}. Each part of its history has its own error, and
        nothing carries from one to the next except that they happened in this order.
      </p>
      {chart && <PartsChart clock={clock} chart={chart} parts={parts} />}

      <ol className="parts">
        {parts.map((part, index) => (
          <li key={part.epoch.key}>
            <Part clock={clock} part={part} title={title(index)} />
            {part.epoch.end && (
              <ResetMark
                clock={clock}
                reset={part.epoch.end}
                before={part}
                after={parts[index + 1]!}
                removing={removing === part.epoch.end.id}
                onRemove={setRemoving}
              />
            )}
          </li>
        ))}
      </ol>

      {unplaced.length > 0 && <Unplaced clock={clock} statements={unplaced} />}

      <p>
        <button type="button" id={`add-reset-${clock.id}`} onClick={() => openReset(clock.id)}>
          Add another reset
        </button>
      </p>
    </div>
  );
}

function Part({ clock, part, title }: { clock: Clock; part: PartView; title: string }) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const name = namesIn(network);
  const { epoch, history, state } = part;
  const statements = about(network, clock.id).filter((s) => 'clock' in s.relation && s.relation.epoch === (epoch.begin?.id ?? undefined));
  const readings = statements.filter((s) => s.relation.kind === 'reading' || s.relation.kind === 'calibration');
  const errors = new Map(history?.moments.map((m) => [m.statementId, m.error]));
  const unused = new Set(solution.graph.withheld);
  const showed = (s: Statement) => (s.relation.kind === 'reading' || s.relation.kind === 'calibration' ? formatTime(s.relation.shown) : '');

  return (
    <section className={state === 'sound' ? 'part' : 'part bad'} aria-label={title}>
      <h4>{title}</h4>
      <p data-testid="part-error">
        {state === 'inconsistent' ? (
          <span className="warning">
            <strong>Its own statements disagree,</strong> so nothing said of this part is in use. The other
            parts are not affected by that.
          </span>
        ) : epoch.drift ? (
          <>Its error {part.error}.</>
        ) : (
          <>
            Its error: <strong>{part.error}</strong>
          </>
        )}
      </p>

      {readings.length > 0 && (
        <div className="scroll">
          <table>
            <caption className="sr-only">Readings and checks in {title}</caption>
            <thead>
              <tr>
                <th>Seen</th>
                <th>It showed</th>
                <th>Possible true time</th>
                {epoch.drift && <th>Possible error then</th>}
              </tr>
            </thead>
            <tbody>
              {readings.map((s) => {
                const r = s.relation;
                const time =
                  r.kind === 'reading' ? timeOf(solution, r.event) : r.kind === 'calibration' ? { min: r.min, max: r.max } : null;
                const error = errors.get(s.id);
                return (
                  <tr key={s.id} className={unused.has(s.id) || !s.enabled ? 'struck' : undefined}>
                    <th scope="row">
                      {r.kind === 'reading' ? name(r.event) : 'Check'} <span className="hint">({s.id})</span>
                    </th>
                    <td>
                      <Said>{showed(s)}</Said>
                      {!s.enabled ? ' · switched off' : unused.has(s.id) ? ' · not in use' : ''}
                    </td>
                    <td>
                      <Said>{time && (time.min !== null || time.max !== null) ? clockBounds(time) : 'not known'}</Said>
                    </td>
                    {epoch.drift && <td>{error && (error.min !== null || error.max !== null) ? describeError(error) : 'not known'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {statements.length === 0 && <p className="hint">Nothing is said about this part yet.</p>}
      {statements.length > 0 && (
        <details>
          <summary>
            {statements.length} {statements.length === 1 ? 'statement' : 'statements'} about this part
          </summary>
          <ul className="about">
            {statements.map((s) => (
              <li key={s.id}>
                <span className="grow">
                  <Id id={s.id} /> <Said>{describeRelation(s.relation, name)}</Said>
                  {!s.enabled && ' · switched off'}
                </span>
                <button type="button" className="link" onClick={() => goToStatement(s.id)}>
                  Go to {s.id}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <DriftForm clock={clock} reset={epoch.begin ?? undefined} part={title} />
    </section>
  );
}

const FACTS: [FactName, string][] = [
  ['when', 'When, as stated'],
  ['showed', 'Just before, it showed'],
  ['setTo', 'It was set to'],
  ['within', 'Just afterwards'],
];

interface MarkProps {
  clock: Clock;
  reset: Reset;
  before: PartView;
  after: PartView;
  removing: boolean;
  onRemove: (reset: ResetId | null) => void;
}

function ResetMark({ clock, reset, before, after, removing, onRemove }: MarkProps) {
  const network = useApp((s) => s.network);
  const solution = useApp((s) => s.solution);
  const name = namesIn(network);
  const event = name(reset.event);
  const time = timeOf(solution, reset.event);
  const conflicted = solution.components[solution.componentOf[solution.graph.index.get(reset.event)!]!]!.consistent === false;
  const jump = jumpAt(solution, before, after, reset);

  return (
    <section className="reset-mark" aria-label={`Reset at ${event}`}>
      <p>
        <strong>Reset at “{event}”</strong>
        {reset.reason && <span> · {reset.reason}</span>}
      </p>
      <dl>
        <dt>Possible true time</dt>
        <dd data-testid="reset-time">
          <Said>{conflicted ? 'no answer: a contradiction' : time.min === null && time.max === null ? 'not known' : clockBounds(time)}</Said>
        </dd>
        {FACTS.map(([fact, label]) => {
          const said = factStatements(network, clock.id, reset.id, fact);
          return (
            <div key={fact}>
              <dt>{label}</dt>
              <dd>
                {said.length === 0
                  ? 'not said'
                  : said.map((s) => (
                      <span key={s.id}>
                        <Said>{s.relation.kind === 'reading' ? formatTime(s.relation.shown) : describeRelation(s.relation, name)}</Said>{' '}
                        <span className="hint">
                          ({s.id}
                          {!s.enabled && ', switched off'}
                          {solution.graph.withheld.includes(s.id) && ', not in use'})
                        </span>{' '}
                      </span>
                    ))}
              </dd>
            </div>
          );
        })}
        {jump && (
          <>
            <dt>At the reset</dt>
            <dd data-testid="jump">{describeJump(jump)}</dd>
          </>
        )}
      </dl>
      {removing ? (
        <Removal
          clock={clock}
          reset={reset}
          onClose={() => {
            onRemove(null);
            focusSoon(`#remove-reset-${reset.id}`);
          }}
        />
      ) : (
        <p className="row">
          <button type="button" id={`edit-reset-${reset.id}`} onClick={() => openReset(clock.id, reset.id)}>
            Change <span className="sr-only">the reset at {event}</span>
          </button>
          <button type="button" id={`remove-reset-${reset.id}`} onClick={() => onRemove(reset.id)}>
            Remove <span className="sr-only">the reset at {event}</span>
          </button>
        </p>
      )}
    </section>
  );
}

/** What removing a reset would do, shown before it is done. */
function Removal({ clock, reset, onClose }: { clock: Clock; reset: Reset; onClose: () => void }) {
  const network = useApp((s) => s.network);
  const remove = useApp((s) => s.removeReset);
  const [error, setError] = useState<string | null>(null);
  const preview = useMemo(() => {
    const removal = removeReset(network, clock.id, reset.id);
    return { ...removal, ...consequences(network, removal.network) };
  }, [network, clock.id, reset.id]);
  const name = namesIn(network);
  const list = (items: Statement[]) => items.map((s) => s.id).join(', ');
  const heading = useId();

  return (
    <div className="preview" role="group" aria-labelledby={heading}>
      <p id={heading}>
        <strong>Removing this reset would:</strong>
      </p>
      <ul>
        <li>treat the parts either side of it as one clock, with one error</li>
        {preview.moved.length > 0 && <li>move {list(preview.moved)} into the part before</li>}
        {preview.removed.length > 0 && <li>delete what described the reset itself: {list(preview.removed)}</li>}
        <li>
          {preview.events.length > 0
            ? `change the possible time of ${preview.events.map(name).join(', ')}`
            : 'leave every possible time as it is'}
        </li>
        {preview.contradicts && <li className="warning">leave statements that contradict each other</li>}
      </ul>
      <p className="hint">The event stays, and Undo brings the reset back.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="row">
        <button
          type="button"
          autoFocus
          onClick={() => {
            const problem = remove(clock.id, reset.id);
            if (problem) return setError(problem);
            focusSoon(`#add-reset-${clock.id}`, `#rename-clock-${clock.id}`);
          }}
        >
          Remove the reset
        </button>
        <button type="button" onClick={onClose}>
          Keep it
        </button>
      </p>
    </div>
  );
}

function Unplaced({ clock, statements }: { clock: Clock; statements: Statement[] }) {
  const network = useApp((s) => s.network);
  const place = useApp((s) => s.placeStatement);
  const [error, setError] = useState<string | null>(null);
  const name = namesIn(network);
  const parts = epochsOf(clock);
  return (
    <section className="unplaced" aria-label="Not placed, so not in use">
      <h4>Not placed, so not in use</h4>
      <p className="hint">It is not known which side of a reset these were. They are kept until you say.</p>
      <ul className="about">
        {statements.map((s) => (
          <li key={s.id}>
            <span className="grow">
              <Id id={s.id} /> {s.description || describeRelation(s.relation, name)}
            </span>
            <select
              aria-label={`Place ${s.id}`}
              value=""
              onChange={(e) => {
                const chosen = parts[Number(e.target.value)]!;
                setError(place(s.id, chosen.begin?.id));
              }}
            >
              <option value="" disabled>
                Place it…
              </option>
              {parts.map((p) => (
                <option key={p.key} value={p.index}>
                  {epochName(clock, p.index, name)}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

const TOP = 18;
const BOTTOM = 26;
const SIDE = 8;
/** A lane is two lines of words above the space its band is drawn in. */
const WORDS = 34;
const BAND = 36;
const GAP = 10;

const laneTitle = (index: number) => (index === 0 ? 'before reset 1' : `after reset ${index}`);

/** The widest the error gets anywhere in a band. */
function extent(band: Chart['parts'][number]['band']): Bounds {
  const least = band.map((p) => p.min ?? -Infinity).reduce((a, b) => Math.min(a, b));
  const most = band.map((p) => p.max ?? Infinity).reduce((a, b) => Math.max(a, b));
  return { min: Number.isFinite(least) ? least : null, max: Number.isFinite(most) ? most : null };
}

/**
 * One lane for each part, each to its own scale, since one part may be out by
 * seconds and the next by days. Time runs through all of them.
 */
function PartsChart({ clock, chart, parts }: { clock: Clock; chart: Chart; parts: PartView[] }) {
  const [width, setWidth] = useState(480);
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = container.current!;
    const measure = () => setWidth(Math.max(260, Math.round(element.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const drawn = chart.parts.some((p) => p.band.length > 0);
  const [from, to] = chart.span;
  const plot = width - 2 * SIDE;
  const x = (time: number) => SIDE + ((time - from) / (to - from)) * plot;
  const days = ticks(chart.span, Math.max(2, Math.floor(plot / 90)));
  const wholeDays = days.every((t) => t % 1440 === 0);
  const floor = TOP + chart.parts.length * (WORDS + BAND + GAP);
  const height = floor + BOTTOM;

  return (
    <div ref={container}>
      {drawn && (
        <svg
          className="drift-chart"
          width={width}
          height={height}
          role="img"
          aria-label={`Possible error of ${clock.name} in each part of its history, against true time. The lists below say the same in words.`}
        >
          {days.map((time) => (
            <g key={time} className="tick">
              <line x1={x(time)} x2={x(time)} y1={floor} y2={floor + 4} />
              {/* A label near either end turns inwards, or half of it would be cut off. */}
              <text x={x(time)} y={height - 6} textAnchor={x(time) < 40 ? 'start' : x(time) > width - 40 ? 'end' : 'middle'}>
                {wholeDays ? `Day ${time / 1440 + 1}` : formatTime(time)}
              </text>
            </g>
          ))}
          {chart.marks.map((mark) => (
            <g key={mark.id} className="mark" data-testid={`mark-${mark.id}`}>
              {mark.max > mark.min && (
                <rect x={x(mark.min)} y={TOP} width={x(mark.max) - x(mark.min)} height={floor - TOP} fill="url(#hatch)" />
              )}
              <line x1={x(mark.min)} x2={x(mark.min)} y1={TOP} y2={floor} />
              {mark.max > mark.min && <line x1={x(mark.max)} x2={x(mark.max)} y1={TOP} y2={floor} />}
              <text x={x((mark.min + mark.max) / 2)} y={TOP - 5} textAnchor="middle">
                reset {(clock.resets ?? []).findIndex((r) => r.id === mark.id) + 1}
              </text>
            </g>
          ))}
          {chart.parts.map(({ key, band }, index) => {
            const above = TOP + index * (WORDS + BAND + GAP);
            const under = above + WORDS;
            const moments = parts[index]!.epoch.drift ? (parts[index]!.history?.moments ?? []) : [];
            const [low, high] = errorScale(band, { moments: moments.filter(() => band.length > 0) }).range;
            const y = (ahead: number) => under + ((high - ahead) / (high - low)) * BAND;
            const top = band.map((p) => `${x(p.time)},${y(p.max ?? high)}`);
            const bottom = band.map((p) => `${x(p.time)},${y(p.min ?? low)}`);
            return (
              <g key={key} className="lane-part" data-testid={`lane-${key}`}>
                <line className="rule" x1={SIDE} x2={width - SIDE} y1={under + BAND + GAP / 2} y2={under + BAND + GAP / 2} />
                {band.length > 0 && (
                  <g className="band" data-testid={`band-${key}`}>
                    {low < 0 && high > 0 && <line className="right" x1={SIDE} x2={width - SIDE} y1={y(0)} y2={y(0)} />}
                    <polygon points={[...top, ...[...bottom].reverse()].join(' ')} />
                    {band[0]!.max !== null && <polyline points={top.join(' ')} />}
                    {band[0]!.min !== null && <polyline points={bottom.join(' ')} />}
                  </g>
                )}
                <text className="words" x={SIDE} y={above + 13}>
                  {laneTitle(index)}
                </text>
                <text className="words strong" x={SIDE} y={above + 28}>
                  {band.length > 0
                    ? describeError(extent(band))
                    : parts[index]!.state === 'sound'
                      ? 'error not known'
                      : 'not in use'}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {drawn && (
        <p className="legend" aria-hidden="true">
          <span className="key band-key">possible error in one part</span>
          <span className="key strip-key">when a reset may have been</span>
        </p>
      )}
    </div>
  );
}
